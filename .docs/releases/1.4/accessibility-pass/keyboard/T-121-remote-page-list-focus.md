---
id: T-121
status: planned
repo: server
backlog: [B013]
pr:
---
# T-121: Keep focus on a moved page in the remote's page list

## Context

Moving a page up with the keyboard in the remote's page list drops focus to `<body>`, leaves the grab ring stuck and shows Unsaved. Moving down is fine.

### B013

- **B013** · P2 · **Keyboard reorder on the remote's page list loses focus after ArrowUp** (regression issue 19; Jeff, 2026-12-14: every accessibility issue waits for the a11y pass, not 1.3.0). A move up re-inserts the grabbed `<li>`, so focus drops to `<body>`, the grab ring sticks and Unsaved shows. ArrowDown is fine. Fix: in `AstrosRemotePageList.vue` `onHandleMove` (and the Escape undo), `nextTick` → refocus the grabbed page's handle by id. A spec can pin it, because jsdom also drops focus on a detached node. Since 2026-05-31.
  - From 1.3.0-RC.1 release regression (2026-12-14)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
