---
id: T-127
status: planned
repo: server
backlog: [B128]
pr:
---
# T-127: Give useEventBoxes an options object, with the T-023 leftovers

## Context

`useEventBoxes` takes six positional parameters, two of them adjacent numbers: the Vue case of what T-018 fixes in the API. The T-023 review's other small notes came with this item.

### B128

- **B128** · P3 · **Smaller T-023 review notes.** `rebuildEventBox`'s "not on a row" path leaves a detached box in the map (pass the row in from `channelRowContainers`, as `doAddEvent` does). `useEventBoxes` takes six positional parameters, two of them adjacent numbers (an options object). A position range entirely outside 0–100 % clamps to a zero-height band line. `limitLines` isn't span-specific and could move to a text-utility module, so `helpers.ts` doesn't import a span module.
  - From T-022 reviews and QA walk (2026-12-03 to 04)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
