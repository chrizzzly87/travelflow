-- Local-only harness. Use only in an empty throwaway database.
create role anon;
create role authenticated;
create role service_role;
\ir _trip_agent_stub_schema.sql
drop table public.trip_agent_change_sets;
alter table auth.users add column is_anonymous boolean default false;
create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
create function auth.jwt() returns jsonb language sql as $$ select '{}'::jsonb $$;
create table public.app_runtime_settings(singleton boolean primary key default true);
insert into public.app_runtime_settings default values;
create table public.plans(key text primary key, entitlements jsonb default '{}');
create table public.test_entitlements(user_id uuid primary key, entitlements jsonb);
create function public.get_effective_entitlements(p_user_id uuid) returns jsonb language sql as $$
 select coalesce((select entitlements from public.test_entitlements where user_id=p_user_id),
 '{"canUseTripAgent":true,"tripAgentRequestsPerDay":3}'::jsonb)
$$;
\ir ../migrations/20260903110000_trip_agent_poc.sql
\ir ../migrations/20260903114500_trip_agent_service_policies.sql
\ir ../migrations/20260904120000_trip_agent_access_and_stale_fix.sql
\ir ../migrations/20260904130000_trip_agent_drop_legacy_apply_overload.sql
\ir ../migrations/20260904140000_trip_agent_reverted_status.sql
\ir ../migrations/20260905082638_trip_agent_atomic_run_reservations.sql
\ir ../migrations/20260908062958_trip_agent_atomic_reversal.sql
