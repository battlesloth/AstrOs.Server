---
id: T-110
status: planned
repo: server
backlog: [B028]
pr:
---
# T-110: Open the right dialog when a tap lands near overlapping boxes

## Context

A press on one event box released a pixel or two away, on an overlapping box or on the row, opens the Add dialog instead of the box's own. A finger wobbles more than a mouse, so touch will hit this often.

### B028

- **B028** · P3 · **Scripter: a press on one event box released 1–2 px away on an overlapping box opens the Add dialog** (regression issue 34; Jeff, 2026-12-14: Backlog). It opens the Add dialog (no Remove button) at the release time, instead of the pressed box's edit dialog. Repro: Right Pan points at 300 s and 300.5 s at the closest zoom; press 2 px left of the second box's edge, release 1 px inside. It's harmless: nothing is added unless saved. The likely cause: PixiJS v8's `pointertap` goes to the common ancestor (the channel row) when press and release targets differ. The fix: record the box hit on `pointerdown`, and treat a row tap within a few px of it as that box's tap. Manual verification only (Pixi). Likely pre-existing, though more reachable with T-030's layers.
  - From 1.3.0-RC.1 release regression (2026-12-14)
  - Also logged as B089, B126
  - A point box pressed and let go just above its top (the row's top 5 px) or below its bottom, with no sideways move past the drag threshold, also taps the row and opens Add. B089's fix: the row's tap skips presses that began on a box, as `ownsPress` does for the control.
  - A tap released past 600 s opens Add at up to about 622 s (at the farthest zoom); every dialog refuses a time over 600 on Save. B126's fix: return early in `PixiChannelEventRow`'s tap when `localPos.x` is outside 0 to the timeline's width.

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
