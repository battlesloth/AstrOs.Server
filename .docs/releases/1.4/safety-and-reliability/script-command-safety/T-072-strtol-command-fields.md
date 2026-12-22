---
id: T-072
status: planned
repo: esp
backlog: [B360, B361, B381]
pr:
---
# T-072: Stop a non-numeric command field from rebooting a controller

## Context

The firmware parses command fields with unchecked `std::stoi`, and with exceptions off a non-numeric field aborts and reboots the controller: script commands and `SERVO_TEST` alike. A config sync has the same fault (B381). All three share one fix: parse with `strtol`, log, and drop or refuse. B361 is the firmware half of B080 (T-071).

### B360

- **B360** · P2 · **Existing per-type parsers use unchecked `std::stoi`** (`MaestroCommand.cpp`, `GpioCommand.cpp`, `SerialCommand.cpp`, `I2cCommand.cpp`). With exceptions disabled, a non-numeric field aborts and reboots the controller. An older AstrOs.Server reading a newer DB could send `position = undefined` this way; the server's T-006 guard covers future builds only. Harden to `strtol` like T-007's parsers. Found 2026-10-22 (random span events design).
  - From AstrOs.ESP backlog

### B361

- **B361** · P2 · **`SERVO_TEST` with a non-numeric field aborts the master** (`handleServoTest`, `src/main.cpp:2318`: unchecked `std::stoi` on module, channel and position). A `SERVO_TEST` whose `value` was undefined (a bench helper's bug, not the UI) aborted the master twice in a row during the T-015 bench (2026-12-11, confirmed with addr2line). The server forwards `value` unchecked (AstrOs.Server Backlog). Same fix as the item above: `strtol`, log and drop the message.
  - From AstrOs.ESP backlog

### B381

- **B381** · P2 · **A config sync with a non-numeric module type or Maestro index aborts the controller** (`AstOsStorageManager.cpp:172` and `:230`: unchecked `std::stoi` on the message being saved). The save already returns false for a bad config, so refuse it the same way. The file's other `std::stoi` calls are commented out.
  - From the April 2026 code review's item 14, as AstrOs.ESP's notes kept it; checked in the code 2026-12-22

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
