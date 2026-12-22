---
id: T-071
status: planned
repo: server
backlog: [B080]
pr:
---
# T-071: Check servo test values before sending them to the master

## Context

The API copies a servo test's channel and value into the serial command as they come, and a non-numeric value aborts the master. The UI always sends a number, so only a stale or hand-made client reaches it. The firmware half is T-072.

### B080

- **B080** · P2 · **`SERVO_TEST` forwards `value` unchecked.** `servoMoveCommand` (`astros_api/src/api_server.ts:1563`) copies the WebSocket message's `channelNumber` and `value` into the serial `SERVO_TEST` as they come. A non-numeric `value` (a bench helper sent `undefined`) aborts the master: its `handleServoTest` parses with unchecked `std::stoi` (AstrOs.ESP Backlog). The UI's slider always sends a number, so only a hand-made or stale client reaches it. Validate both as integers (channel 0–23, value within the channel's limits or 0) and drop the message with a warning.
  - From ESP T-015 bench (2026-12-11)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
