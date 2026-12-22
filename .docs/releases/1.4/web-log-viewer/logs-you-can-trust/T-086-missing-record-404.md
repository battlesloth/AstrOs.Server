---
id: T-086
status: planned
repo: server
backlog: [B014]
pr:
---
# T-086: Answer a missing record with 404, not a 500 and an error stack

## Context

A record that isn't there reaches the controllers as a 500 with an ERROR stack, so a stale link or a setting never saved looks like a server fault, and every poll from a controller with no location logs two errors, about every 4 s.

### B014

- **B014** · P2 · **`NoResultError` answered as 500 across controllers** (regression issue 2; Jeff, 2026-12-14: Backlog). `GET /api/scripts/?id=<missing>` answers 500 and logs an ERROR stack, because `getScriptAllowingMissing` throws Kysely's `NoResultError` and `getScript` (`scripts_controller.ts`) treats every throw as a fault. A stale `/scripter/<deleted id>` link reaches it. The UI already shows "Failed to load script", so only the status code and the log are wrong. Do it as one sweep with T-039's out-of-scope item: every controller over an `executeTakeFirstOrThrow` maps `NoResultError` to 404 (login already answers 401, T-039). Pre-existing (before T-034).
  - From 1.3.0-RC.1 release regression (2026-12-14)
  - Also logged as B155, B158, B164, B281
  - `GET /api/settings?key=apikey` answers 500 when the setting was never saved; a missing setting should be a handled state (B158).
  - `GET /api/scripts` with no `?id=` answers 500: a missing id should be a 400 and an unknown one a 404. Check the other single-resource GETs (B281; seen again as 1.3.0-RC.2 regression issue 46).
  - The repositories too: `get*ByAddress`/`get*ByController` use `executeTakeFirstOrThrow`, so the `=== null` guards in `handlePollResponse`/`handleConfigSync` are dead, and every poll from a controller with no location logs two errors, about every 4 s. Use the nullable `find*` variants T-001 added, as `handlePollNak` does (B155, B164).

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
