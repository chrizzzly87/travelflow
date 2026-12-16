-- Server-authoritative undo/redo: never restore a browser-owned snapshot.
-- Old proposals deliberately remain non-reversible without captured evidence.
alter table public.trip_agent_change_sets
  add column if not exists before_trip_data jsonb,
  add column if not exists after_trip_data jsonb,
  add column if not exists transition_trip_data jsonb,
  add column if not exists transition_version_id uuid references public.trip_versions(id) on delete set null;

-- Keep the existing approval validator/transaction and wrap it while holding the
-- same locks. The implementation becomes private to its owning database role.
alter function public.apply_trip_agent_change_set(uuid, uuid, text[], jsonb, jsonb, text)
  rename to apply_trip_agent_change_set_without_reversal;
revoke all on function public.apply_trip_agent_change_set_without_reversal(uuid, uuid, text[], jsonb, jsonb, text)
  from public, anon, authenticated, service_role;

create function public.apply_trip_agent_change_set(
  p_actor_id uuid, p_change_set_id uuid, p_selected_operation_ids text[],
  p_trip_data jsonb, p_view_settings jsonb default null, p_share_token text default null
) returns jsonb language plpgsql security definer set search_path = '' set row_security = off as $$
declare
  v_change public.trip_agent_change_sets%rowtype;
  v_before jsonb;
  v_result jsonb;
begin
  select * into v_change from public.trip_agent_change_sets where id = p_change_set_id for update;
  select data into v_before from public.trips where id = v_change.trip_id for update;
  v_result := public.apply_trip_agent_change_set_without_reversal(
    p_actor_id, p_change_set_id, p_selected_operation_ids, p_trip_data, p_view_settings, p_share_token);
  if v_result->>'status' in ('applied', 'applied_partial') then
    update public.trip_agent_change_sets set before_trip_data = v_before,
      after_trip_data = v_result->'trip', transition_trip_data = v_result->'trip',
      transition_version_id = (v_result->>'versionId')::uuid where id = p_change_set_id;
  end if;
  return v_result;
end;
$$;

create function public.transition_trip_agent_change_set(
  p_actor_id uuid, p_trip_id text, p_change_set_id uuid,
  p_expected_trip_updated_at bigint, p_direction text, p_share_token text default null
) returns jsonb language plpgsql security definer set search_path = '' set row_security = off as $$
declare
  v_change public.trip_agent_change_sets%rowtype;
  v_trip public.trips%rowtype;
  v_data jsonb;
  v_version_id uuid;
  v_status text;
  v_timestamp bigint;
begin
  if p_direction not in ('revert', 'redo') or p_direction is null then
    raise exception 'TRIP_AGENT_INVALID_OPERATION_SELECTION';
  end if;
  select * into v_change from public.trip_agent_change_sets
    where id = p_change_set_id and trip_id = p_trip_id for update;
  if not found then raise exception 'TRIP_AGENT_CHANGE_SET_NOT_PENDING'; end if;
  select * into v_trip from public.trips where id = p_trip_id for update;
  if not found or not public.trip_agent_can_edit_with_share(p_trip_id, p_actor_id, p_share_token) then
    raise exception 'TRIP_AGENT_EDIT_ACCESS_REQUIRED';
  end if;
  if (p_direction = 'revert' and v_change.status not in ('applied', 'applied_partial'))
    or (p_direction = 'redo' and v_change.status <> 'reverted') then
    raise exception 'TRIP_AGENT_CHANGE_SET_NOT_PENDING';
  end if;
  -- Compare the full data as well as the caller's revision. A later edit that
  -- reused updatedAt must not be overwritten. View preferences stay current.
  if v_change.before_trip_data is null or v_change.after_trip_data is null
    or v_change.transition_trip_data is distinct from v_trip.data
    or p_expected_trip_updated_at is distinct from (v_trip.data->>'updatedAt')::bigint then
    raise exception 'TRIP_AGENT_STALE_PROPOSAL';
  end if;
  v_data := case when p_direction = 'revert' then v_change.before_trip_data else v_change.after_trip_data end;
  v_timestamp := greatest((extract(epoch from clock_timestamp()) * 1000)::bigint,
    coalesce((v_trip.data->>'updatedAt')::bigint, 0) + 1);
  v_data := jsonb_set(v_data, '{updatedAt}', to_jsonb(v_timestamp));
  v_status := case when p_direction = 'revert' then 'reverted'
    when cardinality(v_change.selected_operation_ids) = jsonb_array_length(v_change.operations) then 'applied'
    else 'applied_partial' end;
  update public.trips set data = v_data, title = v_data->>'title',
    start_date = nullif(v_data->>'startDate', '')::date, updated_at = now() where id = p_trip_id;
  insert into public.trip_versions(trip_id, data, view_settings, label, created_by)
    values(p_trip_id, v_data, v_trip.view_settings, 'Trip Agent ' || p_direction || ': ' || v_change.summary, p_actor_id)
    returning id into v_version_id;
  update public.trip_agent_change_sets set status = v_status,
    reverted_at = case when p_direction = 'revert' then now() else null end,
    transition_trip_data = v_data, transition_version_id = v_version_id where id = p_change_set_id;
  insert into public.trip_user_events(trip_id, owner_id, action, source, metadata)
    values(p_trip_id, v_trip.owner_id, 'agent_change_set_' || p_direction, 'trip_agent',
      jsonb_build_object('actor_id', p_actor_id, 'change_set_id', p_change_set_id, 'version_id', v_version_id));
  return jsonb_build_object('trip', v_data, 'versionId', v_version_id, 'status', v_status);
end;
$$;

-- Re-review is a new pending record based on the current trip. It has no model
-- charge and still goes through ordinary selection, preview and atomic apply.
create function public.reopen_trip_agent_change_set(
  p_actor_id uuid, p_trip_id text, p_change_set_id uuid,
  p_expected_trip_updated_at bigint, p_share_token text default null
) returns jsonb language plpgsql security definer set search_path = '' set row_security = off as $$
declare
  v_old public.trip_agent_change_sets%rowtype;
  v_new public.trip_agent_change_sets%rowtype;
  v_trip public.trips%rowtype;
  v_result jsonb;
begin
  select * into v_old from public.trip_agent_change_sets where id = p_change_set_id and trip_id = p_trip_id for update;
  if not found or v_old.status not in ('applied', 'applied_partial', 'reverted', 'rejected', 'stale') then
    raise exception 'TRIP_AGENT_CHANGE_SET_NOT_PENDING';
  end if;
  select * into v_trip from public.trips where id = p_trip_id for update;
  if not found or not public.trip_agent_can_edit_with_share(p_trip_id, p_actor_id, p_share_token) then
    raise exception 'TRIP_AGENT_EDIT_ACCESS_REQUIRED';
  end if;
  if p_expected_trip_updated_at is distinct from (v_trip.data->>'updatedAt')::bigint then
    raise exception 'TRIP_AGENT_STALE_PROPOSAL';
  end if;
  if exists(select 1 from public.trip_agent_change_sets where thread_id = v_old.thread_id and status = 'pending') then
    raise exception 'TRIP_AGENT_CHANGE_SET_NOT_PENDING';
  end if;
  insert into public.trip_agent_change_sets(run_id, thread_id, trip_id, created_by, base_trip_updated_at, summary, operations, sources)
    values(v_old.run_id, v_old.thread_id, p_trip_id, p_actor_id, p_expected_trip_updated_at, v_old.summary, v_old.operations, v_old.sources)
    returning * into v_new;
  v_result := jsonb_build_object('schemaVersion', v_new.schema_version, 'id', v_new.id, 'tripId', v_new.trip_id,
    'threadId', v_new.thread_id, 'runId', v_new.run_id, 'baseTripUpdatedAt', v_new.base_trip_updated_at,
    'summary', v_new.summary, 'operations', v_new.operations, 'sources', v_new.sources, 'status', v_new.status,
    'selectedOperationIds', v_new.selected_operation_ids, 'appliedVersionId', null, 'createdAt', v_new.created_at, 'appliedAt', null);
  insert into public.trip_agent_messages(id, thread_id, trip_id, author_id, role, parts, metadata)
    values(gen_random_uuid()::text, v_new.thread_id, p_trip_id, p_actor_id, 'assistant',
      jsonb_build_array(jsonb_build_object('type', 'tool-create_trip_proposal', 'toolCallId', v_new.id::text,
        'state', 'output-available', 'input', '{}'::jsonb,
        'output', jsonb_build_object('kind', 'trip-agent-proposal', 'changeSet', v_result))),
      jsonb_build_object('source', 'proposal_review', 'previousChangeSetId', p_change_set_id));
  insert into public.trip_user_events(trip_id, owner_id, action, source, metadata)
    values(p_trip_id, v_trip.owner_id, 'agent_change_set_reopened', 'trip_agent',
      jsonb_build_object('actor_id', p_actor_id, 'change_set_id', v_new.id, 'previous_change_set_id', p_change_set_id));
  return jsonb_build_object('changeSet', v_result);
end;
$$;

revoke all on function public.apply_trip_agent_change_set(uuid, uuid, text[], jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.transition_trip_agent_change_set(uuid, text, uuid, bigint, text, text) from public, anon, authenticated;
revoke all on function public.reopen_trip_agent_change_set(uuid, text, uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.apply_trip_agent_change_set(uuid, uuid, text[], jsonb, jsonb, text) to service_role;
grant execute on function public.transition_trip_agent_change_set(uuid, text, uuid, bigint, text, text) to service_role;
grant execute on function public.reopen_trip_agent_change_set(uuid, text, uuid, bigint, text) to service_role;
