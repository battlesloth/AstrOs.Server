---
id: T-144
status: planned
repo: esp
backlog: []
pr:
---
# T-144: Move the interface message handlers out of main.cpp

## Context

The largest domain in `main.cpp`: the interface response task and its handlers, about 500 lines. It may split at its seam session.

### From AstrOs.ESP PLAN.md

- Interface messages: `interfaceResponseQueueTask` and its handlers (`handleRegistrationSync`, `handleSetConfig`, `handleSaveScript`, `handleRunSctipt`, `handleRunCommand`, `handlePanicStop`, `handleFormatSD`, `handleServoTest`), ~500 lines

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
