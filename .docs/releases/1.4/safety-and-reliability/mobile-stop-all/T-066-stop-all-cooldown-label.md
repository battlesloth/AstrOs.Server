---
id: T-066
status: planned
repo: server
backlog: [B018]
pr:
---
# T-066: Show the right Stop All label during its cooldown

## Context

For 2.2 s after a stop, the mobile remote's Stop All reads as if it were clearing, and after a clear it reads STOPPED: the opposite of what just happened.

### B018

- **B018** · P2 · **The mobile remote's Stop All shows the opposite action during its 2.2 s cooldown** (regression issue 20; Jeff, 2026-12-14: Backlog). Right after a stop it reads "CLEARING / Hold to re-enable control", and after a clear it reads "STOPPED". `stopAllLabel` (`AstrosMobileRemote.vue`) checks `inPanicStop`, which the WS flips within milliseconds, before the gesture state. The fix: latch the armed action (stop or clear) and use it while arming or active; `inPanicStop` decides only when idle. The spec already drives the cooldown timers. Since `8efd850c` (2026-05-31).
  - From 1.3.0-RC.1 release regression (2026-12-14)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
