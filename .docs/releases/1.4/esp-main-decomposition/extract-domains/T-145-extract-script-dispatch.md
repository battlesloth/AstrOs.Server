---
id: T-145
status: planned
repo: esp
backlog: []
pr:
---
# T-145: Move script dispatch out of main.cpp

## Context

The animation dispatch and queue tasks, about 310 lines. They likely join `AnimationController`.

### From AstrOs.ESP PLAN.md

- Script dispatch: `animationDispatchTask` (the per-type switch and the serial `\n` / `\r` unescape) and `animationQueueTask`; likely joins `AnimationController`, ~310 lines

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
