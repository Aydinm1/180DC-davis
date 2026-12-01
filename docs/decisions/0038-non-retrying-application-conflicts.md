# ADR 0038: Non-retrying application conflicts

**Status:** Accepted
**Date:** 2026-12-01

## Context

Using SQLSTATE 40001 for stale-version validation caused PostgREST 14.5 to retry failing
requests indefinitely. Ten occupied API connections blocked unrelated profile checks and
made signed-in GAP unavailable. Clearing those sessions restored access.

## Decision

Use PT409/HTTP 409 for application conflicts. Reserve engine serialization/deadlock codes
for actual PostgreSQL engine conditions. Preserve all version checks, receipts, signatures,
grants and messages. Support both old/new codes in actions during migration-first rollout.
Reject retryable custom error codes in catalog verification, and log safe access-error
codes so future API failures can be diagnosed without logging private payloads.

## Consequences

Save conflicts return promptly and retain local input. No participant data or permissions
change. Existing infinite retry sessions require targeted operational recovery independently
of the migration. Provider infrastructure upgrades remain a separate operational decision.
