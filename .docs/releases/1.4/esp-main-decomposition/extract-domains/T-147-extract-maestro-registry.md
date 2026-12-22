---
id: T-147
status: planned
repo: esp
backlog: []
pr:
---
# T-147: Move the Maestro registry out of main.cpp

## Context

The Maestro modules, their mutex and loading, the servo queue task and the shutdown timer, about 240 lines. Panic and the random effects controller call into it.

### From AstrOs.ESP PLAN.md

- Maestro registry: `maestroModules` and its mutex, `loadMaestroConfigs`, `readMaestroChannel`, `servoQueueTask`, `servoShutdownTimerCallback`; panic step 3 and `RandomEffectsCtrl` call into it, ~240 lines

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
