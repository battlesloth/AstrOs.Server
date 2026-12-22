---
id: T-124
status: planned
repo: server
backlog: [B068, B143]
pr:
---
# T-124: Focus and announce the alert modal and the repair wizard's steps

## Context

The alert modal takes no focus, so screen readers don't announce it. The repair wizard's step counter isn't read with its heading, and focus is lost when the alert or the wizard closes. Every release field on the Modules page also has the same accessible name.

### B068

- **B068** · P3 · **The repair wizard's focus and wording, beyond its Contract** (for the a11y pass). The step counter ("2 of 4") isn't part of what a screen reader reads when focus lands on the step heading. Closing the refused-Apply alert doesn't put focus back in the wizard, and the timeline gets no focus when the wizard closes; the alert takes no focus either (the item "The alert modal isn't announced" below). The heading's ` · ` separator and the times' one-decimal seconds are formatted in code, not `enUS.json`, and the heading's and each target's location show as stored (`body`).
  - From T-036's per-commit review (2026-12-13)

### B143

- **B143** · P3 · **The alert modal isn't announced** (it has `role="alertdialog"`, `aria-modal` and `aria-labelledby` since T-036, but takes no focus), and every release field has the same accessible name across 24 channels × N modules. For the a11y pass.
  - From T-015 pre-commit and pre-push reviews (2026-12-01)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
