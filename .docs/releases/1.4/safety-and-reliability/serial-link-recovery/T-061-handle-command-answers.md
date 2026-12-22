---
id: T-061
status: planned
repo: both
backlog: [B015, B163]
pr:
---
# T-061: Handle the acks and NAKs the API ignores

## Context

Direct commands, config deploys and Format SD get answers the API doesn't act on. Every scripter Test logs a false timeout ERROR 5 s later, a real NAK or a lost command is reported to nobody, and Format SD answers success before the controller has. The firmware doesn't ack a direct command yet, so part of this needs AstrOs.ESP, and the result message for the page is a new WebSocket contract.

### B015

- **B015** · P2 · **Direct commands: false timeout ERROR, and the real result reaches nobody** (regression issue 3; Jeff, 2026-12-14: Backlog).
  - From 1.3.0-RC.1 release regression (2026-12-14)
  - Every scripter Test (`POST /api/directcommand` → `RUN_COMMAND`) logs `ERROR Timeout for message` 5 s later, even when the command worked. `message_helper.ts` arms a 5 s tracker, but `serial_message_service.ts` has no `RUN_COMMAND_ACK`/`_NAK` case, so an ack would fall to the no-op default. The firmware doesn't send one either: `handleRunCommand` only queues the command (T-048 review, 2026-12-18), so fix (a) needs a firmware change first.
  - `generateFailureResponse` has no `RUN_COMMAND` case, so a real NAK or a lost command is never reported to anyone.
  - Two fixes:
    - (a) handle the ACK (clear the tracker) and the NAK (warn);
    - (b) a WS result message plus a scripter toast on NAK or timeout. This one is a new WS contract, so it needs a design task.
  - Pre-existing (1.0.2).

### B163

- **B163** · P2 · `RUN_COMMAND_ACK/NAK` and `DEPLOY_CONFIG_NAK`/`FORMAT_SD_NAK` have no business handling: acks still let the 5s tracker time out (misleading "Timeout for message" error), and `/settings/formatSD` replies success before the controller answers. T-001 raised the NAK default to warn-with-payload; real handling is its own task
  - From T-001 pre-push review (2026-08-16)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
