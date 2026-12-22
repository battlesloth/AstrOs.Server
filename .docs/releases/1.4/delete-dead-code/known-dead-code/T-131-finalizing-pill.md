---
id: T-131
status: planned
repo: server
backlog: [B025]
pr:
---
# T-131: Delete or wire up the Firmware page's Finalizing pill

## Context

The Firmware page's "Finalizing…" pill can't appear: the server sends no frame for that stage, and a tab that joins late sees the lock view. Delete the pill, or add the frame; the seam session decides.

### B025

- **B025** · P3 · **The "Finalizing…" pill can't appear** (regression issue 38, found 2026-12-14; Jeff: Backlog).
  - From 1.3.0-RC.1 release regression (2026-12-14)
  - The server sends no live frame for PENDING → Finalizing (`flash_orchestrator.ts`, deliberately: no intermediate result frame). So the open tab shows "Updating · Reboot" for the whole window: about 4 s on a good flash, 90 s before a `post_reboot_timeout`.
  - A late-joining tab gets the lock-conflict view (flash-UI case 5), even for the same user, so the `FINALIZING` snapshot never renders either.
  - A fix would be a non-terminal progress frame for Finalizing, a change to the server–page messages. Or delete the dead pill. `firmware-ota-phase-c-server.md` now describes today's page.

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
