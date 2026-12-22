---
id: T-133
status: planned
repo: server
backlog: []
pr:
---
# T-133: Keep mockServiceWorker.js out of the production build

## Context

The 1.3.0-RC.1 regression found `mockServiceWorker.js` shipped, unregistered, in the production web root: the dev mock's file sits in `astros_vue/public/`, which the build copies as it is. Design §6 names this one bullet of B029 (below).

### From B029

One bullet of B029, "RC.1 regression notes" (from the 1.3.0-RC.1 release regression, 2026-12-14; under "Firmware page"). The rest of B029 stays in `.docs/BACKLOG.md`.

- `mockServiceWorker.js` ships in the production web root, unregistered (13).
  - From 1.3.0-RC.1 release regression (2026-12-14)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
