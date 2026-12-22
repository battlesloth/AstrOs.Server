---
id: T-146
status: planned
repo: esp
backlog: []
pr:
---
# T-146: Move the ESP-NOW glue out of main.cpp

## Context

The ESP-NOW queue task, the polling timer, the send and receive callbacks and the peer cache, about 290 lines. They likely join `AstrOsEspNow`.

### From AstrOs.ESP PLAN.md

- ESP-NOW glue: `espnowQueueTask`, `pollingTimerCallback`, the send/recv callbacks, `cachePeer`, `updateSeviceConfig`; likely joins `AstrOsEspNow`, ~290 lines

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
