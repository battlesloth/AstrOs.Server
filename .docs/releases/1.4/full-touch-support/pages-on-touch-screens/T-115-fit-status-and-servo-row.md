---
id: T-115
status: planned
repo: server
backlog: [B009, B149]
pr:
---
# T-115: Fit the Status page and the Maestro servo row on a phone

## Context

The Status page is 4 px wider than a 280 px window, and the Maestro servo row's inputs run past the edge at 375 px.

### B009

- **B009** · P3 · **The Status page is 4 px wider than a 280 px window** (regression issue 44; Jeff, 2026-12-16: Backlog; document `scrollWidth` 284). Goes with T-045's Out of scope, fitting desktop pages to a phone.
  - From 1.3.0-RC.2 release regression (2026-12-16)

### B149

- **B149** · P3 · **The Maestro servo row overflows at phone width.** At 375 px the Min/Max/Home inputs run past the edge (seen in the T-015 Storybook check). Pre-existing.
  - From T-015 pre-commit and pre-push reviews (2026-12-01)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
