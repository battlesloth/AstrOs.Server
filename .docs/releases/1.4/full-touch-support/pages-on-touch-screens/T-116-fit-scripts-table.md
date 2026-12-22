---
id: T-116
status: planned
repo: server
backlog: [B272]
pr:
---
# T-116: Fit the Scripts table between 768 and 930 px

## Context

The Scripts table needs about 890 px, so on a tablet in portrait its Actions column needs a sideways scroll.

### B272

- **B272** · P3 · **The Scripts table needs 890 px (T-011 layout review, 2026-11-21).** The name cell's `min-w-[30ch]` and the nowrap `text-2xl` headers set the minimum, so between 768 and about 930 px (about 945 with a long list's vertical scrollbar) the Actions column sits off to the right and needs a sideways scroll, and a Tab to a partly visible action button can leave its focus ring clipped. A design option: a smaller name minimum or header size below `xl`, so the table fits without a horizontal scroller.
  - From T-007 (2026-10-27)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
