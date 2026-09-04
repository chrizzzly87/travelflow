Parent epic: #480

## Scope

- [x] Add an AI SDK 7 `ToolLoopAgent` orchestrator with an eight-step ceiling.
- [x] Reload canonical trip/thread state server-side rather than trusting browser history.
- [x] Restrict model output to strict typed proposal operations.
- [ ] Persist completed, failed, cancelled, and refunded run state without hidden reasoning tokens.
- [ ] Replay only selected typed operations inside one locked transaction and return the committed version.
- [x] Propagate browser cancellation to the provider while keeping a started request charged.

## Follow-ups

- [ ] Add deterministic fake-Gateway integration fixtures for malformed output, timeout, and fallback cases.
- [ ] Enforce approved registry-first Gateway routing and stay within Netlify's synchronous execution limit.
- [ ] Redact provider/credential details from client errors and logs.
