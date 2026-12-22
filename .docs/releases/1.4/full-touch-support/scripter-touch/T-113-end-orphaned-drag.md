---
id: T-113
status: planned
repo: server
backlog: [B099]
pr:
---
# T-113: End a drag when its button or finger is gone

## Context

After an alt-tab mid-drag, a box or bar follows the hovering pointer until the next release, and nothing handles `pointercancel`, which the browser sends when it takes a touch away. T-050 takes `pointercancel` for touch; the seam session decides the split.

### B099

- **B099** · P2 · **A drag can outlive its button (pre-existing, T-024).** Pixi 8 maps only `touchcancel` to `pointercancel`, which nothing handles, and the stage's `pointermove` calls `handleEventBoxDrag` whether or not a button is held. So after an alt-tab mid-drag the box or bar follows the hovering pointer, writing the store, until the next release. The right button can't cause it since T-049. The fix: end a drag on a move with `buttons === 0`, and handle `pointercancel` (T-050 takes `pointercancel`, for touch).
  - From T-028 pre-push review (2026-12-07)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
