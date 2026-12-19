# ADR 0040: Manual weekly assignment summaries in Monday

**Status:** Accepted
**Date:** 2026-12-19

## Decision

Project submission credit and timeliness into one existing Status column per published
week on the members board. Use exactly Not Submitted, Partial, On Time, Late and Overdue.
Keep GAP's review/completion records authoritative and unchanged; this projection treats
submissions as credit because the program lead wants a simple weekly view. Missing overdue
work takes precedence over Partial. Each assignment retains its own deadline. First
submission time governs timeliness, including superseded attempts; explicit manual credit
fulfills an obligation without inventing a late timestamp. Automatic case completion and
shared team/Slide Swap receipts count for the appropriate participants.

Reuse the explicit attendance-sync interaction and private enrollment/account/board/item
mapping, but keep the status adapter independent: statuses may change in either direction,
whereas attendance remains check-only. Use a new service-only read RPC under live Admin
identity checks and no new tables. Resolve the six columns by exact title/type, and labels
by unique normalized text to their existing indexes. Validate recipient board/email and
re-read live source facts before writing. Permit only scoped status-column updates, with
bounded retries, concurrency and runtime, and skip already-matching values. See the
[Monday Status API](https://developer.monday.com/api-reference/reference/status).

## Consequences

No per-assignment columns, student work, private feedback or new completion decisions leave
GAP. Test/withdrawn/Viewers and draft/empty weeks are not exported. Returning cohorts use
their stored enrollment links; missing/ambiguous links require explicit resolution. Sync
updates only the selected cohort/week(s); search and review filters do not define scope.
No background job is introduced: admins must sync after deadlines or changed work. Partial
provider failures preserve successes, and replay converges. Live rechecks narrow but cannot
eliminate races across GAP and Monday; an explicit subsequent sync repairs stale summaries.
Hosted migration/deployment and real-board acceptance are separate from local tests.
