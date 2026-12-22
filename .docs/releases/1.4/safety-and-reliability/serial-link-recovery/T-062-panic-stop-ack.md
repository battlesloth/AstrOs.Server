---
id: T-062
status: planned
repo: both
backlog: [B355]
pr:
---
# T-062: Confirm that Panic Stop reached each controller

## Context

The firmware sends no ACK or NAK for `PANIC_STOP`, so the server can't tell whether a kill reached the hardware. The wire format has to be pinned in both repos before either side is built.

### B355

- **B355** · P2 · **`PANIC_STOP` has no ACK/NAK.** The server never learns whether the kill reached hardware; `Panic()` returns `void` so `handlePanicStop` cannot aggregate either. Needs a wire-format contract pinned in both repos (AstrOs.Server + AstrOs.ESP) before implementing. Found 2026-09-06 (T-004 review).
  - From AstrOs.ESP backlog

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
