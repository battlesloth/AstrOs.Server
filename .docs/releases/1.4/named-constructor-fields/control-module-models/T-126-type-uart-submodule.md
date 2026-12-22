---
id: T-126
status: planned
repo: server
backlog: [B144]
pr:
---
# T-126: Type UartModule's sub-module by its sub-type

## Context

`UartModule.subModule` is typed `unknown`, so every cast of it to a Maestro module is unchecked. A union keyed on the sub-type removes the casts, in the model files T-018 rewrites.

### B144

- **B144** · P3 · **`UartModule.subModule` is `unknown`**, so every `subModule as MaestroModule` is unchecked. A union keyed on `moduleSubType` would remove the casts.
  - From T-015 pre-commit and pre-push reviews (2026-12-01)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
