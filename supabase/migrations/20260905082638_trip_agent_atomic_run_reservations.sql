-- Every model request reserves once, including a single reply to a question.
alter table public.app_runtime_settings
  add column if not exists trip_agent_abuse_requests_per_minute integer not null default 30
    check (trip_agent_abuse_requests_per_minute between 1 and 1000);
alter table public.trip_agent_usage_ledger
  add column if not exists block_reason text,
  add column if not exists product_charged boolean not null default true,
  add column if not exists clarification_message_id text;
create unique index if not exists trip_agent_clarification_claim_idx
  on public.trip_agent_usage_ledger(clarification_message_id)
  where clarification_message_id is not null;

drop function if exists public.reserve_trip_agent_request(uuid, uuid, text);
drop function if exists public.reserve_trip_agent_request(uuid, uuid, text, text);
create or replace function public.reserve_trip_agent_request(
  p_user_id uuid, p_request_id uuid, p_trip_id text,
  p_share_token text default null, p_thread_id uuid default null,
  p_daily_ceiling integer default 120
)
returns jsonb language plpgsql security definer
set search_path = public set row_security = off
as $$
declare
  v_now timestamptz := now();
  v_day date := timezone('utc', now())::date;
  v_reset timestamptz := ((timezone('utc', now())::date + 1)::timestamp at time zone 'utc');
  v_entitlements jsonb;
  v_limit integer;
  v_abuse_limit integer;
  v_used integer;
  v_recent integer;
  v_runs integer;
  v_reason text;
  v_existing public.trip_agent_usage_ledger%rowtype;
  v_message public.trip_agent_messages%rowtype;
  v_question text;
begin
  if not exists(select 1 from auth.users where id = p_user_id and coalesce(is_anonymous, false) = false) then
    raise exception 'TRIP_AGENT_REGISTERED_ACCOUNT_REQUIRED';
  end if;
  if not public.trip_agent_can_edit_with_share(p_trip_id, p_user_id, p_share_token) then
    raise exception 'TRIP_AGENT_EDIT_ACCESS_REQUIRED';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 5192026));
  if p_thread_id is not null then
    perform 1 from public.trip_agent_threads
      where id = p_thread_id and trip_id = p_trip_id and status = 'active' for update;
    if not found then raise exception 'TRIP_AGENT_THREAD_NOT_FOUND'; end if;
  end if;
  select * into v_existing from public.trip_agent_usage_ledger
    where user_id = p_user_id and request_id = p_request_id;
  if found then
    return jsonb_build_object('allowed', false, 'idempotent', true,
      'used', 0, 'limit', v_existing.limit_at_request, 'remaining', 0, 'resetsAt', v_reset);
  end if;
  v_entitlements := public.get_effective_entitlements(p_user_id);
  v_limit := nullif(v_entitlements ->> 'tripAgentRequestsPerDay', '')::integer;
  select least(coalesce(trip_agent_abuse_requests_per_minute, 30),
    coalesce(nullif(v_entitlements ->> 'tripAgentAbuseRequestsPerMinute', '')::integer, 30))
    into v_abuse_limit from public.app_runtime_settings where singleton = true;
  insert into public.trip_agent_usage_daily(user_id, usage_date, used_count)
    values (p_user_id, v_day, 0) on conflict do nothing;
  select used_count into v_used from public.trip_agent_usage_daily
    where user_id = p_user_id and usage_date = v_day for update;
  -- Refunded requests still count toward abuse protection; refunds only restore
  -- the product allowance, so repeatedly provoking a failure cannot bypass it.
  select count(*) filter (where created_at > v_now - interval '1 minute'),
    count(*) filter (where usage_date = v_day)
    into v_recent, v_runs from public.trip_agent_usage_ledger
    where user_id = p_user_id and status <> 'blocked';
  select * into v_message from public.trip_agent_messages
    where thread_id = p_thread_id order by sequence desc limit 1;
  if v_message.role = 'assistant' and v_message.status = 'complete'
    and exists (select 1 from jsonb_array_elements(v_message.parts) part
      where part->>'type' = 'tool-ask_traveler'
        and part->>'state' = 'output-available'
        and part->'output'->>'kind' = 'trip-agent-question')
    and not exists (select 1 from public.trip_agent_usage_ledger
      where clarification_message_id = v_message.id) then
    v_question := v_message.id;
  end if;
  v_reason := case
    when coalesce((v_entitlements->>'canUseTripAgent')::boolean, true) = false then 'disabled'
    when v_recent >= coalesce(v_abuse_limit, 30)
      or v_runs >= greatest(1, least(coalesce(p_daily_ceiling, 120), 10000)) then 'abuse_rate'
    when v_question is null and v_limit is not null and v_used >= v_limit then 'daily_quota'
    else null end;
  if v_reason is null and v_question is null then
    update public.trip_agent_usage_daily set used_count = used_count + 1, updated_at = v_now
      where user_id = p_user_id and usage_date = v_day returning used_count into v_used;
  end if;
  insert into public.trip_agent_usage_ledger(user_id, request_id, usage_date, status,
    limit_at_request, block_reason, product_charged, clarification_message_id)
    values (p_user_id, p_request_id, v_day,
      case when v_reason is null then 'charged' else 'blocked' end,
      v_limit, v_reason, v_reason is null and v_question is null,
      case when v_reason is null then v_question else null end);
  return jsonb_build_object('allowed', v_reason is null, 'idempotent', false,
    'used', v_used, 'limit', v_limit,
    'remaining', case when v_limit is null then null else greatest(v_limit - v_used, 0) end,
    'resetsAt', v_reset, 'blockReason', v_reason, 'freeContinuation', v_question is not null);
end;
$$;

create or replace function public.refund_trip_agent_request(p_user_id uuid, p_request_id uuid)
returns boolean language plpgsql security definer
set search_path = public set row_security = off
as $$
declare v_entry public.trip_agent_usage_ledger%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 5192026));
  update public.trip_agent_usage_ledger set status = 'refunded', refunded_at = now()
    where user_id = p_user_id and request_id = p_request_id and status = 'charged'
    returning * into v_entry;
  if not found then return false; end if;
  if v_entry.product_charged then
    update public.trip_agent_usage_daily set used_count = greatest(used_count - 1, 0), updated_at = now()
      where user_id = p_user_id and usage_date = v_entry.usage_date;
  end if;
  return true;
end;
$$;
revoke all on function public.reserve_trip_agent_request(uuid, uuid, text, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.reserve_trip_agent_request(uuid, uuid, text, text, uuid, integer) to service_role;
revoke all on function public.refund_trip_agent_request(uuid, uuid) from public, anon, authenticated;
grant execute on function public.refund_trip_agent_request(uuid, uuid) to service_role;
