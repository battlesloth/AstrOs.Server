---
id: T-150
status: planned
repo: esp
backlog: []
pr:
---
# T-150: Move the thin consumer loops into their libraries

## Context

The I2C, GPIO and three OTA task loops, about 125 lines, each into its library's task entry.

### From AstrOs.ESP PLAN.md

- Thin consumer loops: `i2cQueueTask`, `gpioQueueTask` and the three OTA task loops move into their libs' `TaskEntry`, ~125 lines

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
