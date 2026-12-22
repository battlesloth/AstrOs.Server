---
id: T-091
status: planned
repo: both
backlog: [B043, B308, B347]
pr:
---
# T-091: Stop servo tests flooding the server and master logs

## Context

Each servo test slider move logs an invalid-message line on the server, and a false ERROR on the master when it relays the test to a padawan: about 750 lines per 30 s of dragging, burying real errors on both. The firmware gate's drop line would add one more per move once debug lines reach the log.

### B043

- **B043** · P2 · **The API logs every `SERVO_TEST_ACK` as an invalid message.** The firmware acks each `SERVO_TEST` (AstrOs.ESP `src/main.cpp`, over serial and ESP-NOW), but the API only declares the type (`serial_message.ts`), so each slider move logs `Invalid message: 22SERVO_TEST_ACK…` and `Invalid message received: {"type":0}`. The master also logs `Unknown/Invalid message type: 0` for each test it forwards to the padawan. Log noise only: the test works.
  - From T-041's bench walk (2026-12-15)

### B308

- **B308** · P3 · **T-040's servo-test drop logs on every slider move.** Since T-041 the UI sends none to a red board, so it fires only in the modal's two gaps (a few seconds after a missed poll; after a page load, before the first status) or from an older client. The `firmware gate: dropping servo test …` debug line is harmless while debug lines don't reach the log ("No debug line reaches the log"); when that's fixed, log it once per controller and version, as `notePollNakOnce` does.
  - From T-040 reviews (2026-12-14)

### B347

- **B347** · P2 · **The master logs a false ERROR for every SERVO_TEST it relays to a padawan** (v1.3.0-RC.1 regression issue 27, in AstrOs.Server's local `.data/regression-1.3.0-RC.1/ISSUES.md`; Jeff, 2026-12-14: Backlog).
  - From AstrOs.ESP backlog
  - Each relayed message logs `E AstrOs-esp32: Unknown/Invalid message type: 0`: 99 of 99 in a 5 s, 20 Hz drag, about 750 lines per 30 s. Servo tests on the master's own channels log none.
  - The padawan moves correctly, so it's noise only, but it buries real errors on the master's console.
  - A type-0 (`UNKNOWN`) item reaches the interface-response switch's `default:` in `main.cpp`. The serial decoder maps the relay to `SEND_SERVO_TEST` correctly, so the stray item comes from elsewhere in the ESP-NOW round trip (not yet pinned).
  - Same in v1.2.2.

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
