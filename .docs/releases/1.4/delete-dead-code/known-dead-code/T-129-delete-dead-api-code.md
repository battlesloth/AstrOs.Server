---
id: T-129
status: planned
repo: server
backlog: [B208]
pr:
---
# T-129: Delete the API's dead PwmChannel class and copyScript's extra call

## Context

`PwmChannel` is never constructed (the PCA9685 servo path is retired) but survives in the `BaseChannel` type union; T-018 left it out of scope, calling its deletion a separate question. `copyScript` also works out the script's duration right before a save that works it out again.

### B208

- **B208** · P3 · `copyScript` calls `updateScriptDuration` right before `upsertScript`, which recalculates unconditionally — dead call
  - From T-004 planning (2026-09-27, script duration units)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
