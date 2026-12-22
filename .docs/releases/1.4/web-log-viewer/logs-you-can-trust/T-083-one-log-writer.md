---
id: T-083
status: planned
repo: server
backlog: [B159]
pr:
---
# T-083: Give the log file a single writer

## Context

The main thread and the serial worker each open their own pino writer on the same log file, which corrupts it: NUL holes, interleaved records and lost crash reasons.

### B159

- **B159** · P1 · Dual pino writers (main thread + serial worker both instantiate `logger.ts`) corrupt the shared log file: NUL holes, interleaved records, lost crash reasons; worker exit also logged as a bare number (`api_server.ts:620`)
  - From 2026-08-06 bench log review (`.tmp/astros.2026-08-06.1.log` analysis)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
