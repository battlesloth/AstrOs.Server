---
id: T-105
status: planned
repo: server
backlog: [B166]
pr:
---
# T-105: Keep the Test modal's Run off after a failed upload

## Context

The Test modal decides an upload is complete by adding up status numbers, and FAILED (3) outranks SUCCESS (2), so a failed upload can enable Run.

### B166

- **B166** · P2 · `AstrosScriptTestModal` completion check is sum-based (`>= SUCCESS * 3`); `TransmissionStatus.FAILED = 3` outranks `SUCCESS = 2`, so a failed upload ack also enables Run
  - From T-002 diagnosis (2026-09-04, scripter Test button)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
