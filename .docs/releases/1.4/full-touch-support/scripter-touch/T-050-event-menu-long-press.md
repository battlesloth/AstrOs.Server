---
id: T-050
status: ready
repo: server
backlog: []
pr:
---
# T-050: Open the timeline event menu with a long press on touch

<!-- File: .docs/tasks/T-050-event-menu-long-press.md. Branch: feature/T-050-event-menu-long-press. PR title: "T-050: Open the timeline event menu with a long press on touch". -->

## Context

- Held for the touch seam session (Jeff, 2026-12-19).
- **On hold** (Jeff, 2026-12-19): waits for 1.4.0's full touch review (`PLAN.md` § 1.4.0, "Full touch support"). Read it again there before starting: the other gestures may change the Contract.
- Jeff, 2026-12-19: the menu that copies an event (T-049) opens with a right-click on a mouse and a long press on touch. This task adds the long press. It needs T-049.
- It is separate from T-049 so the mouse version can merge without waiting for a walk on a touchscreen.
- What a finger does on the timeline today, read from the code and not tried on a touchscreen:
  - A press on a box arrives as a left press, so it arms a drag, and past 2 px sideways the box moves. A finger held still wobbles more than that.
  - Chrome on Android and Windows also sends `contextmenu` on a long press. Safari on iOS doesn't.
  - When the browser takes a touch away it sends a DOM `pointercancel`. Pixi doesn't listen for that where pointer events are supported, and nothing else does, so a drag can outlive the finger (Backlog, "A drag can outlive its button").
- `composables/useHoldGesture.ts` is a tested hold timer, used by the mobile remote's Stop All.
- Full touch support is a target for 1.4 (`PLAN.md` § 1.4.0). This task is only the long press.

## Contract (pinned — do not change)

- T-049's `eventMenu` emit, its menu and its dialog. The long press opens the same menu, with `at` where the finger went down.
- `useHoldGesture`'s interface and its behaviour on the mobile remote.
- Mouse and pen: the 2 px drag threshold, left-button drags and the right-click menu stay as T-049 leaves them.
- A tap on a box opens its editor, and a tap on an empty part of a lane adds an event there.

## Task

**The hold**

- A press on a point box or a bar (its handles included) with `pointerType` `touch` starts a 500 ms hold.
- When the hold fires, the press's drag ends with the event unchanged, and the menu opens.
- These cancel the hold: moving more than 10 px from the press in any direction, lifting the finger, a second finger, and `pointercancel`.

**The drag**

- For touch, a box starts to move past 10 px sideways instead of 2. It then follows the finger as it follows the mouse today.
- A `pointercancel` ends a touch drag where the last move left it.

**One menu for one press**

- For a touch press, only the hold opens the menu. A `contextmenu` event the browser sends for that press is prevented and otherwise ignored.
- Lifting the finger after the menu opens doesn't open the editor, add an event, choose the menu's item or close the menu.
- On iOS, holding doesn't select text or show the system callout on the timeline.

## Acceptance criteria

- [ ] Holding a point, a bar and a bar's handle for 500 ms opens the menu once, and the event's times don't change
- [ ] The hold is cancelled by a move past 10 px (sideways or up and down), an early lift, a second finger and `pointercancel`
- [ ] A wobble of up to 10 px neither moves the box nor cancels the hold
- [ ] With and without a browser `contextmenu` event, before or after the hold fires, the menu opens once
- [ ] Lifting the finger after the menu opens leaves it open and does nothing else
- [ ] A quick tap still opens the editor, and a drag past 10 px still moves or resizes
- [ ] Mouse and pen behave as they did after T-049, the 2 px threshold included
- [ ] `.docs/qa/copy-timeline-event.md` gains the touch cases, and the Backlog's "A drag can outlive its button" item says what is left of it
- [ ] Human-gated: Jeff's walk of those cases on a real touchscreen, naming the device and browser

## Out of scope

- Everything else touch needs: panning and pinch zoom, the ▲▼ control (it shows on hover), bigger drag handles, and pages other than the scripter. These are the 1.4.0 "Full touch support" item.
- A long press on an empty lane, the channel list or the timeline header.
- The alt-tab half of "A drag can outlive its button".

## Verification

- In `astros_vue`: `npm run test:unit -- --run` all green, `npm run build`, format and lint clean.
- Mutations, each failing a spec:
  - the hold started for a mouse press
  - the 10 px threshold applied to a mouse
  - each of the four cancels dropped
  - the release's tap not swallowed
  - the browser's `contextmenu` opening a second menu
- By hand with Playwright's touch emulation: hold, wobble, drag and tap on a point and a bar.
- On a real touchscreen: the QA plan's touch cases. Emulation doesn't send the browser's own long-press events, so it can't stand in for this.
