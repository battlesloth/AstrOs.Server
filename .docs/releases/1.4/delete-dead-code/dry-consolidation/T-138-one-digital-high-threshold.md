---
id: T-138
status: planned
repo: server
backlog: [B230]
pr:
---
# T-138: Use one High threshold for a Maestro digital point

## Context

The converter, the GPIO dialog and the timeline box each decide when a Maestro digital point is High, with three different thresholds, so a point can show Low and be sent High.

### B230

- **B230** · P3 · **Three "High" thresholds for a Maestro digital point (pre-push review of T-025).** The converter reads `position >= 1250`, the GPIO dialog `>= 1500`, the timeline box `> 1500`. A point at 1300 (hand-made or legacy; the dialog writes only 500 / 2500) shows Low and becomes `setHigh: true` on a swap. One shared helper, matching the firmware's threshold.
  - From T-007 (2026-10-27)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
