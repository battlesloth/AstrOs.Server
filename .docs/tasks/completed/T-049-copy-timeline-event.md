# T-049: Copy a timeline event or span to other channels

<!-- File: .docs/tasks/completed/T-049-copy-timeline-event.md. Branch: feature/T-049-copy-timeline-event. PR title: "T-049: Copy a timeline event or span to other channels". -->

## Context

- Jeff, 2026-12-19: copy a point event or a random span from the scripter's timeline to several channels at once. Right-click the event, pick Copy, and tick channels in a list. A channel where the copy wouldn't fit is red and can't be ticked.
- Jeff's decisions, 2026-12-19:
  - Only channels already in the script are listed.
  - A copy may not land at the same time as an event already there.
  - A copy keeps the original's time.
  - Right-click on a mouse, long press on touch. This task is the mouse; T-050 adds the long press.
- Most of the parts exist: `findOverlap` (`utils/spanRules.ts`, T-021) judges whether a point or span fits a lane, and `convertChannelEvents` (`stores/scripter.ts`, T-035) converts events between ESP GPIO and Maestro digital channels.
- Two things on the timeline stand in the way today:
  - A point box drags on a press of any button, and a right-click opens its editor. A right-press can also leave the point following the mouse (Backlog, from T-024's pre-push review). Bars already take the left button only.
  - Nothing suppresses the browser's own menu on the canvas.
- Vue only. On save the API already writes the target's Maestro channel number into every event, and a span's `isServo` from the stored channel (`script_repository.ts`, `saveScriptChannel`).

## Contract (pinned — do not change)

**Must not change**

- `findOverlap`, the drag clamps and the event dialogs. They still allow two points at the same time on a lane; only copies refuse it.
- `convertEventsForChannelType`, which rewrites the event objects it is given.
- The save payload, the API and the firmware.
- The timeline's boxes hold the store's own event objects, so a drag or an edit writes the store.

**New, in `utils/spanRules.ts`**

```ts
// The earliest event a copy at [time, endTime) can't share the lane with: one
// findOverlap reports, or, for a point, a point at the same stored time.
// Null when the copy fits. Times are compared in deciseconds.
export function findCopyConflict(
  events: TimedEvent[],
  time: number,
  endTime: number | null,
): TimedEvent | null;
```

**New, in the scripter store** (`CopyTarget` in `models/scripter/copyTarget.ts`)

```ts
export interface CopyTarget {
  channelId: string; // the script channel's id
  name: string; // as the timeline's channel list shows it
  locationName: string; // '' when it can't be read
  conflict: TimedEvent | null; // null: the copy fits
}

// The lanes the event could go to, in the timeline's order.
function copyTargets(channelId: string, eventId: string): CopyTarget[];

// All or nothing.
function copyEvent(
  channelId: string,
  eventId: string,
  targetChannelIds: readonly string[],
): { success: true; events: ScriptEvent[] } | { success: false; error: string };
```

**New, in the view:** `ModalType.COPY_EVENT = 'copyEventModal'`, and an `AstrosPixiView` emit `(e: 'eventMenu', event: ScriptEvent, at: { x: number; y: number })`, with `at` in client pixels.

## Task

**Which channels are listed**

- Every other lane in the script with the same `channelType` and a `channelState` of `ok`. The event's own lane is left out: a copy there would always land on the original.
- A GPIO lane and a Maestro digital lane are the same type, so each can copy to the other.

**What blocks a channel** (`findCopyConflict`)

- A span blocks, and is blocked by, whatever `findOverlap` reports: a point may sit on a span's end, and spans may touch.
- A point also blocks a point at the same stored time. Points 0.1 s or more apart are fine, even where their boxes overlap on screen.

**`copyEvent`**

- Checks everything before it changes anything: the event exists, at least one target, no target twice, every target is one `copyTargets` lists, and none has a conflict.
- Each copy is a deep copy with a new id, the target's `scriptChannel` and the same `time` and `endTime`, converted from the event's own sub-type. The original is never changed.
- Every copy is built before the first is added, so a converter throw refuses the whole copy with its reason.
- It returns the events read back from the store, so the timeline's boxes hold the store's objects.
- Like any other edit, the copies are unsaved until Save.

**Opening the menu**

- The canvas's DOM `contextmenu` event is always prevented, so the browser's menu never shows on the timeline.
- It is hit-tested against the scene as the ▲▼ control's re-hover does. On a box or bar (the topmost, where they overlap) the view emits `eventMenu`; anywhere else nothing opens.
- It does nothing while a box drag has moved. Otherwise it ends the press first, so a Ctrl-click on a Mac, which presses the left button, can't leave a drag running.
- Point boxes drag and open on the left button only, as bars do. A middle press on a point then pans the timeline.

**The menu** (`components/scripter/scriptEventMenu/AstrosScriptEventMenu.vue`)

- An HTML menu at the pointer, kept inside the window, with one item: "Copy to…".
- It takes focus on opening (`role="menu"`). Escape, a press outside it, the wheel or a window resize closes it.

**The dialog** (`components/modals/scripter/copyEventModal/AstrosCopyEventModal.vue`)

- The heading names the channel and the time, or the start and end of a span.
- One checkbox per channel: its name, then its location.
- A blocked channel is red and disabled, with the reason under its name, so the colour isn't the only sign:
  - "Overlaps a span, 10–15 s"
  - "Overlaps an event at 12.5 s"
  - "There's already an event at 12.5 s" (a point on a point)
- Copy is disabled until a channel is ticked. With no channel to list, the dialog says there's no other channel of this type in the script.
- After a copy, each new event is added to its lane on the timeline, the dialog closes and a toast gives the number of channels. A refusal shows the error modal and changes nothing.
- Every string comes from `enUS.json` (`scripter_view.event_menu.*`, `modals.copy_event.*`).

## Acceptance criteria

- [x] `findCopyConflict`: a point on a span's start, inside it and on its end; a span over a point, over a span and touching one; two points at the same time, and 0.1 s apart; the earliest of several conflicts
- [x] `copyTargets` lists same-type, healthy lanes in lane order, without the event's own lane, each with its conflict
- [x] `copyEvent` copies points and spans of every channel type, and GPIO ↔ Maestro digital both ways, with new ids and the original unchanged
- [x] `copyEvent` changes nothing when any target is blocked, unknown, of another type or listed twice, or when the converter throws
- [x] A copy that is then dragged or edited reaches the store and is still there after Save and a reload
- [x] Right-click opens the menu on a point, a bar, a bar's handle and the top box of an overlap, and never the editor or the browser's menu
- [x] A right-press on a point no longer starts a drag, and the left button still drags and opens points and bars as before
- [x] A blocked channel is red, can't be ticked by mouse or keyboard, and says why
- [x] The menu and dialog work from the keyboard once open, and every control has a name
- [x] New QA plan `.docs/qa/copy-timeline-event.md`, and the Backlog's right-press item struck through as fixed here
- [x] Human-gated: Jeff's QA walk of that plan

## Out of scope

- The long press, and any other touch work: T-050, and the 1.4.0 "Full touch support" item.
- Channels that aren't in the script, a different time for the copy, and a copy on the event's own lane.
- Moving an event to another channel, copying several events at once, select all, and undo.
- Other menu items, such as Edit and Delete.
- Blocking two points at the same time in the dialogs or during a drag.
- The rest of the Backlog's "A drag can outlive its button" item (an alt-tab mid-drag).

## Verification

- In `astros_vue`: `npm run test:unit -- --run` all green, `npm run build`, format and lint clean.
- Mutations, each failing a spec:
  - the point-on-point rule dropped
  - the event's own lane listed
  - the channel-type filter dropped
  - the original converted instead of a copy
  - the copies sharing one id
  - the first copy added before the last is built
  - the raw event returned instead of the store's
  - a point box dragging on the right button
- By hand with Playwright, on a script with servo, GPIO and Maestro digital lanes: right-click a point and a span, copy each to two lanes with one lane blocked, save, reload, and compare the rows in the database. A screenshot shows the red row.
- Bench: upload a script with a copied point and a copied span, and run it. Both channels move at the same time.

## Implementation checklist

- [x] Failing specs, then `findCopyConflict`, `copyTargets` and `copyEvent`
- [x] Failing specs, then left-only point boxes, `scriptEventAt` and `takePressForMenu` in `useEventBoxes.ts`
- [x] Failing specs, then the menu, the dialog, their strings and stories, and the `ScripterView` wiring
- [x] Mutations: the eight listed, plus 41 more, among them one for each behaviour the review fixes added; each fails a spec
- [x] By hand with Playwright on a copy of the dev database: 21 checks on copying, saving and reloading, with the rows compared, 26 on the mouse, 11 on the review's fixes, and 6 on the zoom and Add Channel buttons
- [x] Changed after the first look: the dialog is a native modal (`showModal`), so Tab stays inside and Esc always works; a darker red than `text-error`, which is pale pink in this theme; and the click that closes the menu no longer adds or opens an event
- [x] QA plan, and the span plan's steps that described the old mouse buttons
- [x] Five-agent review of the whole branch, run before the one code commit, so it is the per-commit review too. Fixed: "Copy to…" blanked the page when an I2C, HCR or Kangaroo event had a blank time; a copy the timeline couldn't draw stayed in the script behind a success message (now every copy is taken out again); the click swallowed after the menu closes could be a later one; a Ctrl-click on an empty lane added an event on a Mac; the menu stayed open under an alert; and the test gaps. `AstrosPixiView` has its first spec
- [x] Review of those fixes: nothing critical. Fixed: a right-click or Ctrl-click on Add Channel or a zoom button worked it, now that no browser menu takes the release; an event with an unreadable time was copied, not refused; and the undo's test gaps
- To the Backlog, all older than this task: an edit made while a save runs is marked as saved, a refused add is still drawn, and the three dialogs that store a blank time, and the ⇄, test and delete buttons answering any mouse button
- Accepted: a press that closes the menu can still drag another event; Ctrl-click adds no event on Linux and Windows either; and on a Mac, letting go of Ctrl before the button on an empty lane still opens the new-event dialog
- [x] Jeff's QA walk, 2026-12-19: cases 1 to 8 pass
- [x] PR #182's feedback (Copilot): the window listeners of a press that closed the menu outlived the page when its release never came. Aborted on unmount now, as `PixiLayerControl` does
- [x] Review of that fix and of what followed the review above: a Ctrl-click on ▲ or ▼ changed the order, and an unreadable end time was copied; both fixed
- [ ] The bench run (case 9; open at close-out, 2026-12-19: under Next in `PLAN.md`)
