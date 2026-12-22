---
id: T-123
status: planned
repo: server
backlog: [B039]
pr:
---
# T-123: Show the servo test modal's reasons in full

## Context

In the servo test modal, the write button's tooltips are clipped, the flash-lock notice is too faint to read, and screen readers may not announce it. B029 (still in `.docs/BACKLOG.md`) notes the same clipped read-only tooltip.

### B039

- **B039** · P3 · **The servo test modal's other reasons are clipped or faint** (pre-existing; for the a11y pass).
  - From T-041's per-commit review (2026-12-15)
  - `AstrosWriteButton`'s tooltips sit on Enable in the 300 px modal and clip as T-041's did: the read-only one was rendered with "This a" cut off, and the flash-lock one is in the same spot. Read-only has no visible notice in the modal (its comment says the tooltip is the only place), so that reason is lost.
  - The flash-lock notice (`lock-active-notice`) is `text-warning` on white, about 1.4:1 in the winter theme. T-041's firmware notice uses `alert alert-warning` instead (13.5:1).
  - The flash-lock notice is a `role="status"` region inserted with its text by `v-if`, which many screen readers don't announce. T-041's firmware notice keeps its region always present and only the text conditional; the lock notice should do the same.

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
