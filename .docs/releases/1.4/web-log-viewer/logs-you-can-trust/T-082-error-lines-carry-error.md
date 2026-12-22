---
id: T-082
status: planned
repo: server
backlog: [B058]
pr:
---
# T-082: Make every error log line carry its error

## Context

86 `logger.error('…', err)` calls log the message and drop the error, because pino reads the arguments after a string as format values. So a failed query leaves no error, code or stack in the log. The fix is mechanical.

### B058

- **B058** · P1 · **86 `logger.error('…', err)` calls drop the error.** With a string first, pino treats the rest as format arguments and logs the message alone (checked 2026-12-11). 81 are in `src/dal` (the repositories); the rest are in `serial/`, `api_server.ts`, `job_lock` and `authentication_controller.ts`. Variants: a template literal first, an `error` argument, and `animation_queue.ts`'s `('…', { error, item })`, plus one `logger.warn('…', { item })` there. So a failed query leaves no error, code or stack in the log. The fix is mechanical: `logger.error({ err, …context }, '…')`, as T-033's two new sites now do.
  - From T-033's review (2026-12-11)
  - Also logged as B109, B189, B234, B280
  - Earlier counts: about 85 (B109, 2026-12-05) and 89 (B189, 2026-09-28; B234, 2026-10-27, checked with pino 8.21).
  - B234 counted 7 sites with a template message plus `err`: `playlist_repository.ts` ×6 and `api_server.ts`.
  - Sites the duplicates name: `animation_queue.ts:158` (a failed panic broadcast), `settings_repository.ts:15,33` and `ScriptRepository.loadScript` (B109, B280).

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
