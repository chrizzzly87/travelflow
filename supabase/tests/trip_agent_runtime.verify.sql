-- Run after trip_agent_runtime_fixture.sql in the throwaway database.
begin;
do $$
declare
 u uuid := gen_random_uuid(); editor uuid := gen_random_uuid(); th uuid := gen_random_uuid();
 run uuid := gen_random_uuid(); cs uuid := gen_random_uuid(); req uuid := gen_random_uuid();
 result jsonb; reverted jsonb; original jsonb := '{"id":"test-trip","title":"Before","startDate":"2026-09-08","updatedAt":1,"items":[]}'::jsonb;
 after_data jsonb := '{"id":"test-trip","title":"After","startDate":"2026-09-08","updatedAt":2,"items":[]}'::jsonb;
 n integer; before_count integer; fresh uuid;
begin
 insert into auth.users(id) values(u),(editor);
 insert into public.trips(id,owner_id,data) values('test-trip',u,original);
 insert into public.trip_agent_threads(id,trip_id,created_by) values(th,'test-trip',u);
 result := public.reserve_trip_agent_request(u,req,'test-trip',null,th,120);
 assert (result->>'allowed')::boolean;
 result := public.reserve_trip_agent_request(u,req,'test-trip',null,th,120);
 assert not (result->>'allowed')::boolean and (result->>'idempotent')::boolean;
 for n in 1..2 loop
   result := public.reserve_trip_agent_request(u,gen_random_uuid(),'test-trip',null,th,120);
   assert (result->>'allowed')::boolean;
 end loop;
 result := public.reserve_trip_agent_request(u,gen_random_uuid(),'test-trip',null,th,120);
 assert not (result->>'allowed')::boolean and result->>'blockReason'='daily_quota';
 insert into public.trip_agent_messages(id,thread_id,trip_id,role,parts) values('question',th,'test-trip','assistant',
   '[{"type":"tool-ask_traveler","state":"output-available","output":{"kind":"trip-agent-question"}}]');
 result := public.reserve_trip_agent_request(u,gen_random_uuid(),'test-trip',null,th,120);
 assert (result->>'allowed')::boolean and (result->>'freeContinuation')::boolean and (result->>'used')::int=3;
 result := public.reserve_trip_agent_request(u,gen_random_uuid(),'test-trip',null,th,120);
 assert not (result->>'allowed')::boolean;
 assert public.refund_trip_agent_request(u,req);
 assert not public.refund_trip_agent_request(u,req);
 assert (select used_count=2 from public.trip_agent_usage_daily where user_id=u);
 -- Refunded runs and free answers still count against abuse ceiling.
 result := public.reserve_trip_agent_request(u,gen_random_uuid(),'test-trip',null,th,4);
 assert not (result->>'allowed')::boolean and result->>'blockReason'='abuse_rate';
 insert into public.trip_shares(trip_id,token,mode) values('test-trip','editor-token','edit');
 result := public.reserve_trip_agent_request(editor,gen_random_uuid(),'test-trip','editor-token',th,120);
 assert (result->>'allowed')::boolean;

 insert into public.trip_agent_runs(id,thread_id,trip_id,user_id,request_id,agent_key,model)
 values(run,th,'test-trip',u,gen_random_uuid(),'trip_orchestrator','fixture');
 insert into public.trip_agent_change_sets(id,run_id,thread_id,trip_id,created_by,base_trip_updated_at,summary,operations)
 values(cs,run,th,'test-trip',u,1,'Rename','[{"id":"op","kind":"update_trip","changes":{"title":"After"}}]');
 result := public.apply_trip_agent_change_set(u,cs,array['op'],after_data,null,null);
 assert result->>'status'='applied';
 assert (select before_trip_data=original from public.trip_agent_change_sets where id=cs);
 assert (select count(*)=1 from public.trip_versions where trip_id='test-trip');
 -- A later edit with the SAME timestamp must also be protected.
 update public.trips set data=jsonb_set(data,'{title}','"Later edit"') where id='test-trip';
 begin
   perform public.transition_trip_agent_change_set(u,'test-trip',cs,2,'revert',null);
   raise exception 'expected stale failure';
 exception when others then
   if sqlerrm <> 'TRIP_AGENT_STALE_PROPOSAL' then raise; end if;
 end;
 assert (select data->>'title'='Later edit' from public.trips where id='test-trip');
 assert (select count(*)=1 from public.trip_versions where trip_id='test-trip');
 update public.trips set data=after_data where id='test-trip';
 reverted := public.transition_trip_agent_change_set(u,'test-trip',cs,2,'revert',null);
 assert reverted->>'status'='reverted' and reverted->'trip'->>'title'='Before';
 result := public.transition_trip_agent_change_set(u,'test-trip',cs,(reverted->'trip'->>'updatedAt')::bigint,'redo',null);
 assert result->>'status'='applied' and result->'trip'->>'title'='After';
 assert (select count(*)=3 from public.trip_versions where trip_id='test-trip');
 assert (select count(*)=3 from public.trip_user_events where trip_id='test-trip');
 result := public.reopen_trip_agent_change_set(u,'test-trip',cs,(result->'trip'->>'updatedAt')::bigint,null);
 fresh := (result->'changeSet'->>'id')::uuid;
 assert fresh<>cs;
 assert (select status='pending' from public.trip_agent_change_sets where id=fresh);
 assert (select count(*)=3 from public.trip_versions where trip_id='test-trip');
 assert not has_function_privilege('authenticated','public.transition_trip_agent_change_set(uuid,text,uuid,bigint,text,text)','execute');
 assert not has_function_privilege('service_role','public.apply_trip_agent_change_set_without_reversal(uuid,uuid,text[],jsonb,jsonb,text)','execute');
end;
$$;
rollback;
