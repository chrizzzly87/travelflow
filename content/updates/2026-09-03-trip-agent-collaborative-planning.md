---
id: rel-2026-09-03-trip-agent-collaborative-planning
version: v0.162.0
title: "Plan together with Trip Agent"
date: 2026-09-03
published_at: 2026-09-03T12:00:00Z
status: draft
notify_in_app: true
in_app_hours: 24
summary: "Trip Agent brings shared, context-aware planning into each trip while keeping every edit under your control."
---

## Changes
- [x] [New feature] 💬 Open a shared AI planning chat beside your trip, pick up where you left off after a reload, and switch between past chats.
- [x] [New feature] 📌 Type `@` to attach a city, activity, stay or transfer to your message, and `/` to pick a ready-made request; both filter as you type.
- [x] [New feature] ✅ Review suggested edits grouped per stop, preview them in your own calendar, timeline and map, then apply only what you picked.
- [x] [New feature] 🧭 When a change frees up days, Trip Agent asks what to do with them and you choose an option — or type your own — in the chat.
- [x] [Improved] 🕰️ Approved edits land as one undoable trip version, and an applied set collapses to a single line with a Revert button.
- [x] [Improved] ⌨️ Cmd/Ctrl+Shift+P flips the preview on and off, also while you are typing; leaving the preview restores your plan exactly.
- [x] [Improved] 🌍 A moving orb, the running step and a live timer show that work is happening from the moment you hit send.
- [x] [Improved] 🔍 Each step opens to show what it actually did, and a panel lists what Trip Agent can read, research and propose.
- [x] [Improved] 🛡️ Free accounts get three requests per day, counted on the server, with a clear note when the limit resets.
- [x] [Improved] 🔒 Trip Agent's private thinking is no longer shown or stored — only the plan it writes for you.
- [x] [Improved] 🏷️ Failures name a plain-language reason with a retry, instead of an internal code or a silent stop.
- [x] [Fixed] 🧷 Fixed approved changes disappearing again, previews flickering, and a change that no longer fits breaking the whole review.
- [x] [Fixed] ↩️ Revert and Redo protect edits made since the proposal was applied and keep the chat in sync with saved history.
- [x] [Improved] 🔁 Reverting now confirms with a message and a Redo button, and an applied set can be reopened, adjusted and applied again.
- [x] [Improved] 🎟️ Answering a question Trip Agent asked no longer costs one of your daily requests.
- [x] [Improved] 🏨 Stay and route research is switched on: grounded results arrive as budget-grouped cards and route options.
- [x] [Fixed] 🤝 A new set of proposed changes no longer cancels someone else's open review in another chat.
- [x] [Improved] 📱 On a phone the chat shrinks to a bar while previewing, so you can actually see the plan it is changing.
- [x] [Fixed] 🔗 A reverted set stays reverted after a reload, and can still be redone.
- [x] [Fixed] 🧹 Fixed the recovery banner staying on screen after restoring the server version.
- [x] [Improved] ❓ When a change leaves a real choice open, Trip Agent asks first and proposes only once you have answered.
- [x] [Fixed] 📅 Fixed the calendar showing the previous plan until you switched views and back.

- [ ] [Internal] 🚦 Added a daily run ceiling for plans with an unlimited allowance, a free continuation for answering the agent's own question, and change-set references on locally adopted trip versions.
- [ ] [Internal] 🔐 Persistent shared threads, messages, runs, tool records, proposals, prompt versions and quotas behind an admin-preview flag, with atomic approval through one Supabase version.
- [ ] [Internal] 🔌 Flat wire schema for trip-change operations plus a typed converter and unknown-target validation, because function-calling models cannot emit the internal discriminated union.
- [ ] [Internal] 🎚️ Model resolution follows the approved app-wide default, with OpenRouter reasoning effort, data-collection denial and a run budget under Netlify's 60 second synchronous limit.
- [ ] [Internal] 🪵 Central redaction for logs, run records and client payloads; reasoning parts are stripped before persistence and on read.
- [ ] [Internal] 🔐 Provider transport failures propagate without retrying the original request outside its privacy policy; malformed request bodies fail before network access.
- [ ] [Internal] 🎟️ Atomic single-use clarification grants, duplicate-request rejection and all-tier abuse ceilings; provider setup failures refund product allowance.
- [ ] [Internal] 🗃️ Server transactions capture approval snapshots and commit guarded revert/redo with one version and event; review-again creates a fresh pending record.
- [ ] [Internal] 🧪 Throwaway PostgreSQL assertions cover quota, refunds, share access, stale reversal protection, version counts and service-only grants; Maps fixtures cover evidence and cancellation.
- [ ] [Internal] 🧭 Allowlisted specialist boundaries for grounded stay and route research, with an explicit unavailable state when a server-side Maps grounding key is missing.
- [ ] [Internal] 🧪 Regression coverage for typed operations, wire conversion, redaction, mention parsing, change grouping and the preview-to-apply flow, plus a read-only dry-run script that replays a turn against a real trip.
- [ ] [Internal] 🧱 Netlify build on Node 22 with a 4 GB heap; dropped the math, mermaid and syntax-highlighting markdown packages that the chat never used.
- [ ] [Internal] 📄 Runtime documented in docs/trip-agent/ARCHITECTURE.md; migration 20260904120000 corrects share/expiry permission checks and the stale-proposal write.
