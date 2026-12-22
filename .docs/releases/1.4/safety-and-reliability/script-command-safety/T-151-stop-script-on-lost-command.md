---
id: T-151
status: planned
repo: esp
backlog: [B380]
pr:
---
# T-151: Stop a script when one of its commands can't be queued

## Context

A script whose command can't be queued drops that command and plays the next one. Scripts are all-or-nothing: a partial sequence can damage the droid.

For the seam session: does a lost command stop only the board it happened on, or the whole droid? The firmware notes deferred this item because it needs that answer, and a padawan has no way to stop the other boards by itself today. If the answer needs a new message, pin its contract in both repos first (`repo: both`). T-145 moves the same dispatch code, so settle the order of the two.

### B380

- **B380** · P1 · **A script carries on after one of its commands is lost** (the April 2026 code review's follow-up FF-1, rated P0 there).
  - `animationDispatchTask` (`src/main.cpp`, ~lines 755–837) sends each command with a 2 s `xQueueSend` to the serial channel 1 or 2, servo, I2C or GPIO queue. If the queue is still full, it logs `Send … queue fail, dropped`, and the next command plays on time.
  - FF-1's example: "open the dome panel" is dropped, then "extend through the panel" runs into the closed panel.
  - FF-1's fix: call `AnimationCtrl.panicStop()` on any failed send, and keep the dispatch task alive so a recovery script can still run.
  - Not seen on a bench or a droid. Found 2026-04-12; the five sites re-checked in the code 2026-12-22.
  - The original text, in AstrOs.ESP: `git log --diff-filter=D --oneline -- .docs/code-review/follow-up-findings.md` names the commit that removed it.

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
