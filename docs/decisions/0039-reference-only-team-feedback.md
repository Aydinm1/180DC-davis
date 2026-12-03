# ADR 0039: Reference-only week/team presentation feedback

**Status:** Accepted
**Date:** 2026-12-02

## Context

Judges' final-presentation notes should be available to each team without inventing another
assignment or submission requirement. Existing assignment team briefs are tied to team-mode
work and its completion semantics. Private grading references are admin-only.

## Decision

Store week/team notes separately in a private RLS table with direct access revoked. Expose
only live-admin save/preview and live own-team reads through user-scoped security-definer
RPCs. Require published week and active enrolled membership for member reads; deny Viewers
and isolate Official/Test teams. An admin using the member route follows the same team scope.
Keep editable Markdown under the existing 50,000-character limit and safe renderer.

Expose an independently saved Team feedback tab in week editing, loaded only when opened,
and a reference-only disclosure on the member week page. Keep per-team drafts mounted;
version and lock saves and preserve retry IDs/input. Use non-retrying PT409 conflicts.
A blank save clears a team's card after explicit confirmation. Current team membership
controls access; saving notes never locks teams. Preview selection performs no writes.

## Consequences

No assignment rows, queue entries, deadlines, credits, uploads, review decisions or dashboard
counts are created. Publication remains a week-level visibility gate. Notes are current
reference material, without versioned student attempts or judge identities. No real judges'
feedback is seeded. Hosted migration precedes application deployment as a separate release.
