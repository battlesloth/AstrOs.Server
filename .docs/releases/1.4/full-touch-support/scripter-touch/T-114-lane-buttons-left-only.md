---
id: T-114
status: planned
repo: server
backlog: [B133]
pr:
---
# T-114: Make a lane's buttons answer only a left press or a tap

## Context

A lane's ⇄, test and delete buttons act on any mouse button, so a right press on the test button opens the channel test. The check should treat a tap as a left press.

### B133

- **B133** · P3 · **A lane's ⇄, test and delete buttons answer any mouse button (T-049 review; pre-existing).** `pixiChannelData.ts` acts on `pointerdown` with no button check, so a right press on the test button opens the channel test. Check it with `isLeftClick` (`pixiButtons.ts`), as the zoom and Add Channel buttons do.
  - From T-022 reviews and QA walk (2026-12-03 to 04)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
