# Trip Agent delivery checklist

The GitHub epic [#480](https://github.com/chrizzzly87/travelflow/issues/480) is authoritative. This file mirrors the remaining acceptance work. Checked items describe implemented behavior; they do not imply production rollout.

## Current branch and review

- PR: [#487](https://github.com/chrizzzly87/travelflow/pull/487).
- Named preview: [codex-trip-agent-collaborative-ai](https://codex-trip-agent-collaborative-ai--travelflowapp.netlify.app).
- Reviewed Claude's latest source commit: `a92c60f8`. Its worktree has no additional source changes as of 2026-09-08.
- Global rollout remains disabled; this is an administrator-preview alpha.
- Architecture: [ARCHITECTURE.md](./ARCHITECTURE.md).
- Database procedure: [Supabase runbook](../SUPABASE_RUNBOOK.md). Committing a migration does not apply it.

## Implemented foundation

- [x] AI SDK 7 streaming chat with canonical server-loaded history.
- [x] Shared threads, authors, history, archive endpoint, messages, runs, tools, proposals, prompt definitions, usage counters and ledger.
- [x] Typed trip operations, selective review, planner preview and server apply/version adoption.
- [x] Inline errors/retry, prompt presets, trip mentions and progress presentation.
- [x] Hidden reasoning filtered from stream, message persistence, reads and rendering.
- [x] Authored client errors and bounded, redacted server diagnostics.
- [x] Empty successful PostgREST bodies handled without JSON parse failure.
- [x] Current source includes share/expiry access checks and durable stale status; deployment requires matching database migrations.
- [x] Structured hotel budget groups and route cards.
- [x] Unused heavy markdown plugins/packages removed.
- [x] Provider transport failure no longer retries a request without privacy controls.

## Current correction batch

- [x] Atomically reserve every run, including a single-use clarification continuation; enforce abuse ceiling across every tier (locally verified SQL, migration pending).
- [x] Reject duplicate request IDs before additional model access.
- [x] Pass editable-share proof through quota reservation on the server; browser token plumbing still needs verification.
- [x] Refund failures before model dispatch, including runtime setup failures.
- [x] Revert/redo through a locked database transaction with revision checks, one version and a persisted audit state (locally verified, migration pending).
- [x] Preserve later edits when a user attempts to revert or redo an older proposal.
- [x] Remove local reapply paths that bypass server approval.
- [x] Keep failed-message context on the optimistic message and preserve it on retry; full browser regression gate remains.
- [x] Intersect exact code-approved Maps tools with registry capability grants.
- [x] Require successful grounding before accepting specialist result cards; per-claim source matching remains below.

## Remaining full-plan requirements

### Persistence and runtime — #486 / #481

- [ ] Atomic same-thread pending-proposal replacement.
- [ ] Replay selected typed operations inside the locked apply transaction (current TypeScript replay precedes the SQL lock).
- [ ] Registry-first approved Vercel Gateway routing and provider ZDR verification; current app-default/direct-provider routing differs from the original plan.
- [ ] Configuration/prompt read permissions restricted to intended service/Admin audience.
- [ ] Persist normalized individual specialist tool calls and validated source references.
- [ ] Capture tokens, cost, latency, acceptance, stale-proposal and quota-block telemetry.
- [ ] Verify retention/deletion and editor removal during runs.

### Planner — #484

- [ ] Complete archive and locked-launcher availability UI.
- [ ] Verify removable selection context, immutable sent context and retry in the actual browser.
- [ ] Verify live proposal-status refresh and review-again across reload.
- [ ] Verify focus trap/restoration, Escape, mobile sheet and preview interaction.
- [ ] Verify RTL panel/map/details coordination.
- [ ] Verify exactly one remote version and one local history entry per approved batch.

### Specialists — #485

- [ ] Match each hotel/route claim and source ID to retrieved evidence.
- [ ] Route options carry validated operations and create proposals without another model request.
- [ ] Hotel selection creates a reviewable proposal without another model request.
- [ ] Live Maps smoke test; no live price or availability claims.
- [ ] Fake MCP failure, malformed output and prompt-injection coverage.

### Admin and rollout — #482

- [ ] English-only transcript filters and inspection workspace.
- [ ] Prompt draft/publish/rollback and model/tool/tier/global configuration.
- [ ] Role checks and audit events for every configuration mutation.
- [ ] Usage, tokens, cost, acceptance and failure dashboards.
- [ ] Privacy disclosures match actual active providers and retention behavior.
- [ ] Rollback and authenticated production smoke gates.

### JourneySpec — #483

- [ ] PR #444 must be merged before importing its code.
- [ ] Map only allowlisted JourneySpec operations and test unsupported-operation rejection.

## Verification and release gates

### Local verification snapshot — 2026-09-08

- Production build completed, including core tests, validation and prerendering. The subsequent TripView render-ref cleanup still requires a fresh release build.
- Correction regression suite: 32 tests across five files passed (quota dispatch, Maps evidence/grants, server transitions, service context and proposal UI).
- Throwaway PostgreSQL assertions and eight-client concurrency batches passed; hosted migrations remain pending.
- Scoped React Doctor: 90/100 before and after, four warnings. Full diff scan has incomplete maintainability analysis and flags the existing delegated commit-timer cleanup; do not describe it as clean.
- Repository-wide `tsc --noEmit` fails with numerous diagnostics outside this correction batch, plus an existing TripView generation-state comparison. No errors were reported in the changed Trip Agent modules. This is not a passing typecheck gate.
- No authenticated preview smoke test or deployment of this correction batch has occurred.

- [ ] Deterministic fake Gateway/MCP browser E2E; CI makes no paid calls.
- [ ] Database integration tests: concurrency, idempotency, refunds, UTC rollover, RLS, revoked access and atomic trip/version writes.
- [ ] Core and targeted suites, i18n/storage/edge/release validation, production build and diff checks pass on the final commit.
- [ ] React Doctor recorded before/after substantial UI work.
- [ ] New migrations verified against throwaway Postgres and listed as pending in the runbook.
- [ ] Approved migrations applied and authenticated preview smoke tests completed before claiming deployed functionality.
- [ ] Resolve the supplied ACHVD-only deployment guard for this TravelFlow repository before deployment.
- [ ] PR/issue/changelog claims match actual behavior; merge only after outstanding release blockers are resolved.
- [ ] Enable eligible accounts only after the full rollout gates pass.
