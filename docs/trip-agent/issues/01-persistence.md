Parent epic: #480

## Scope

- [x] Define versioned context, source, agent, proposal, and typed-operation contracts.
- [x] Add Supabase persistence for threads, messages, runs, tools, proposals, prompt versions, definitions, daily counters, and ledger entries.
- [ ] Complete editor/editable-share/expiry-scoped access checks and restrict configuration reads to Admin/service use.
- [x] Add free-tier three-per-UTC-day entitlement and paid-tier unlimited defaults.
- [ ] Complete atomic reservation, idempotency, provider-failure refund, and separate abuse-ceiling enforcement.
- [x] Seed orchestrator, hotel, and route definitions behind a disabled global flag and admin preview.

## Validation

- [x] Live migrations applied to the TravelFlow Supabase project.
- [ ] Add database integration coverage for concurrent quota, UTC reset, RLS, editor removal, and atomic apply.
