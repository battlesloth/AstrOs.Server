# T-024: Drag and resize spans, stopping at the boundary

<!-- File: .docs/tasks/completed/T-024-span-drag-resize.md. Branch: feature/T-024-span-drag-resize. PR title: "T-024: Drag and resize spans". -->

## Context

- **Spec:** `.docs/specs/20261022-0748-random-span-events-design.md` § Scripter / Interaction: dragging, the overlap rule, and every path stopping at the boundary.
- **Project:** PLAN.md § Random span events, Phase B. Needs T-021 (the clamps) and T-023 (the bar).
- **Today's drag:** `useEventBoxes.handleEventBoxDrag` writes the time into the store on every pointer move. Every path here keeps that behaviour: it stops at a boundary and never snaps back.
- **From T-021 (2026-12-03):**
  - Pass the lane's events with the dragged event still in them. `clampSpanEdge` reads the span's place from them and throws without it. `clampPointTime` and `clampSpanMove` throw if the id names the other kind of event.
  - Body drag: pass `length` as stored, the grid-rounded end minus the grid-rounded start, and write the end as the returned start plus that length. Never write `start + (endTime − time)`: for off-grid times that can save the end one step onto the next event.
  - `minLengthS`: pass `[minGapMs, maxGapMs].every(Number.isFinite) ? Math.max(minGapMs, maxGapMs) / 1000 : NaN`. `Math.max` counts a JSON `null` as 0, so a null max gap would otherwise leave only the min gap, often under one step, as the limit. With `NaN`, as for any gap that isn't a number (a hand edit), the edge drag lets the span grow but never shrink.
  - The clamps throw only on caller or data bugs, each message naming the function and the value: a missing span, a wrong-kind id, a `fromTime`, `fromStart` or `length` that isn't a finite number, a `length` that rounds to under one step, two events sharing the dragged id, a stored span that doesn't end after it starts, an `edge` other than `'start'` or `'end'`, a NaN pointer time, or an event they read (not the dragged one, which `clampPointTime` and `clampSpanMove` skip) whose time isn't a number. A ±Infinity pointer time stops at the boundary. Catch at the Pixi handler: end the drag, leave the store alone (so nothing snaps back), and `console.error` with the ids. An exception in a Pixi listener doesn't reach Vue's `errorHandler`, and one thrown before the drag state clears (as `endEventBoxDrag` does) makes every later pointer move throw again.

## Contract (pinned — do not change)

- **Body drag** moves the whole span, keeping its length. The new start is `clampSpanMove(…)` (T-021).
- **Edge drag** moves only that edge. The new time is `clampSpanEdge(…)`, with `minLengthS` set to the larger of the span's two gaps: its max gap, unless a hand edit reversed them (amended 2026-12-03, Jeff: a span's max gap may not be longer than the span, and a drag shows no errors; the larger gap keeps both length rules).
  - The edge hit zones are about 8 px, with an `ew-resize` cursor.
  - A bar drawn widened is body-drag only: its span is shorter than the bar's 40 px minimum on screen, so it shows a greyed-out part past its true end (T-023). A drag anywhere on it, the greyed-out part included, moves the whole span, and it is resized in its dialog or after zooming in. A bar 40 px or wider has both edge zones, with at least 24 px of body between them (amended 2026-12-05, Jeff: the rule read "drawn narrower than about 24 px", which no bar is since T-023's minimum).
- **Point events** dragged toward a span stop by `clampPointTime(…)`. This replaces the free drag for every point on a channel that has spans.
- **Timeline bounds:** every drag stops at 0 and 600 s.
- **Edits reach the store** the way today's drag does: on every pointer move, and once on release.

- **From the T-023 QA walk (Jeff, 2026-12-04, case 25): the drag flag outlives a drag released off its row.** `hasEventBoxDragged` is set by a point box drag and cleared by the next point box press, left tap on a row (all rows share it), or, since T-023, left tap on a bar. Pixi sends the release's tap to the nearest container holding both the press and the release, so a drag released over another lane, the channel list or outside the canvas reaches no handler that clears it, and the next "add event" click on empty lane is swallowed (reproduced headless: the first click does nothing, the second opens Add). Bars aren't affected. Older than T-023; Jeff chose to fix it here, since bar drags will share the flag.
- **From the T-023 QA walk (Jeff, 2026-12-04, case 26): a click on a point box can move it.** `handleEventBoxDrag` writes the new time on every pointer move, while only a move over 2 px sets `hasEventBoxDragged` and swallows the tap. So a click with 1–2 px of jitter opens the dialog and moves the event: reproduced headless on a point at 8 s, unchanged at the closest zoom (2 px), 7.6 s at the farthest with 1 px and 7.2 s with 2 px. The moved time stays in the store whether the dialog is saved or closed (the walk's point went from 25.7 to 25.6 s). Older than T-023; Jeff chose to fix it here.

## Task

- **The drag flag:** clear `hasEventBoxDragged` when a drag ends, in `endEventBoxDrag`, a tick later (`setTimeout`), as `hasDragged` is, so a release on its own row still doesn't add an event while one released elsewhere leaves nothing behind. A test for both, mutation-checked, and a QA step: drag a point and release it over another lane, then click empty lane once; Add opens.
- **Click jitter:** leave the event's time alone until the pointer has moved past the 2 px threshold, so a click never moves it, at any zoom. A test (a 1 and a 2 px press at the farthest zoom leave the time as it was, and a drag past the threshold still moves it), mutation-checked, and a QA step at the farthest zoom.
- **The drag modes** in `useEventBoxes.ts`, `PixiSpanEvent` and the point box: body, start edge, end edge and point. Hit-testing for the edges, and the cursor changes.
- **The bar shows one kind: its lane's** (Jeff, 2026-12-05, from T-023's notes). The summary reads the lane's channel type, as the icon and band already do, not the payload's `isServo`. A test: a span on a servo lane whose payload says digital still reads as a servo. (A Maestro channel switched servo↔digital is the 1.4.0 repair wizard's, treated like a deleted module; until then its script doesn't open.)
- **Pure logic stays in T-021's helpers.** A small `spanDragMode(localX: number, spanWidthPx: number): 'body' | 'start' | 'end'` in `utils/spanRules.ts` gets a unit test for the 8 px zones and the threshold: `'body'` everywhere when the span is under the 40 px minimum (`SPAN_MIN_WIDTH`). It takes the span's own width on screen (`spanBarGeometry`'s `spanWidth`), not the drawn width: `PixiSpanEvent.boxWidth` is the drawn width, so expose the true width for the handles and the drag (amended 2026-12-05, Jeff: was a 24 px threshold on the drawn width).
- **QA:** `.docs/qa/random-span-events.md` gains the drag cases:
  - body drag into a point from either side;
  - each edge into a point and into a span;
  - shrinking to the max gap;
  - the timeline ends;
  - a widened bar (greyed-out part showing) at far zoom-out: no edge handles, and a drag on it, greyed-out part included, moves the whole span.

## Acceptance criteria

- [ ] Every drag stops at the boundary in the spec, by hand at two zoom levels. The values in the store match the T-021 clamps.
- [ ] The `spanDragMode` spec passes, at the zone edges and the threshold.
- [ ] Point-event drag on a channel without spans behaves exactly as before.
- [ ] The QA cases are added.

## Out of scope

- Multi-select or group drag.
- Snapping to other channels' events.
- Undo.

## Verification

- `cd astros_vue && npx vitest run`; `npm run format && npm run lint`; `npm run build`.
- **By hand in the scripter:** the QA drag cases. After each drag, save and reload: the span's times are unchanged, and the API returns no 400.

## Implementation checklist

- [x] `utils/spanRules.ts` (TDD): `spanDragMode(localX, spanWidthPx)` with `SPAN_EDGE_ZONE_PX` (8) and `'body'` everywhere under `SPAN_MIN_WIDTH`; `spanEdgeMinLengthS(minGapMs, maxGapMs)` (the larger gap in seconds, `NaN` unless both are finite numbers); `snapToGrid` and `storedLengthS` exported, and `useRandomSpanForm` uses them instead of its private copies (Backlog, "For T-024")
- [x] `utils/spanSummary.ts` (TDD): `spanSummary(event, channelType, t)`, the kind from the lane's type, not the payload's `isServo`
- [x] `useEventBoxes.ts` (TDD, with the stand-in boxes):
  - the drag flag cleared 50 ms after the release (a timer the next press that starts a drag cancels), so a drag released off its row leaves nothing behind;
  - no time written until the pointer is past 2 px;
  - a bar's left press picks body, start or end from the bar; body through `clampSpanMove` with the stored length; an edge through `clampSpanEdge` from the span's place at the press, with `spanEdgeMinLengthS`;
  - a point on a lane with spans through `clampPointTime`, on any other lane as before;
  - a clamp that throws stops the drag's moves, leaves the store as the last move left it, and logs the ids; the release cleans up as usual;
  - a bar tap that ends the bar's own drag is swallowed, like a point box's
- [x] `pixiSpanEvent.ts` (tests after, in its spec): `onPointerDown`; `dragModeAt(global)` (`spanDragMode` on the span's own width); a `grab` cursor, `ew-resize` over an edge zone on hover (not while a button is held); `summarize` is called with the bar's own lane type (since the pre-push review; before, `useEventBoxes` bound it)
- [x] `AstrosPixiView.vue`: the bar's summary gets the lane's type
- [x] QA: the drag cases in `.docs/qa/random-span-events.md`, and steps for the two walk findings
- [x] Per-commit review fixes (2026-12-05):
  - the release is judged as one last move (`endEventBoxDrag(globalX)`; the stage's `pointerup` and `pointerupoutside` pass the point), Jeff's pick for the Contract's "once on release";
  - `isDraggingEventBox` and `draggedEventBox` removed (nothing read them), and the tests that read them now check what the drag does; a test that a release ends the drag (mutation-checked: without `drag = null` it fails);
  - two QA coverage lines corrected, the spanSummary spec's helper no longer picks the lane from `isServo`, test names, two stale comments, and why the threshold is 2 px, not the pan's 3.
- [x] Pre-push review fixes (`/pr-review-toolkit:review-pr`, 5 agents, 2026-12-05; no Critical or Important code findings):
  - tests: the drag flag after a stopped drag's release and its tap, after a drag whose only move past the threshold is the release, at exactly 50 ms, and on a click while an earlier drag's flag is pending; the release after a stopped drag moving nothing with the data mended; the free path's 0.1 s grid, its ignoring neighbours, and a middle press dragging a point; the stand-in's `dragModeAt` typed `SpanDragMode`. Each new test mutation-checked (12 mutations, all caught);
  - the free path throws on a time or pointer that isn't a number, as the clamps do, so the drag stops and logs instead of storing NaN;
  - the bar passes `summarize` its own lane type, the one its icons use (a test checks it); `SpanGaps` keyed off `RandomGpioEvent`;
  - moves over the channel list *do* reach the drag (the stage is hit there): comments, the QA intro and case 31 corrected, and a QA step releases below the rows and above the canvas (the `pointerupoutside` path, the only one a by-hand step can tell apart); the notes below corrected; smaller comment fixes;
  - from that pass's per-commit review: the flag asserted set before its clearing after a stopped drag, a ±Infinity pointer on the free path stopping at 0 and 600, `summarize` pinned as `summarizeSpan` itself, `SpanGaps` keyed off both span payloads, the free path's error naming the bad value, and QA case 33's new steps kept within 16 s so they fit a 1366 px screen.
- [x] Verification: vitest (85 files, 1626 tests), format + lint, build, 2026-12-05; by hand in the scripter
  - Headless, against the dev server with a stubbed API (2026-12-05): hover cursors, a body drag stopping at 0 s, an end edge following the pointer and stopping at the max gap, a start edge stopping one step after a point, a point stopping on a span's end, no dialog after a drag, Add on the first click after a drop on another lane, a middle-button pan over a bar, 1 and 2 px clicks at the farthest zoom, a widened bar moving whole from its first pixels, a swipe released over the channel list landing at 0 s, a point released below the rows landing there; no console errors.
  - QA walk with Jeff (2026-12-05), on the `/tmp/astros-span-upgrade` dev-DB copy with the built API: case 25 (re-walked whole, since T-024 gave bars their own press handler) and cases 28–34 pass. The steps were rewritten for the lanes actually configured (one ESP GPIO, so a second Maestro servo stood in as the points lane; the QA plan now allows any channel type there) and walked from a temporary local page that read the saved data after every save and checked it against the span rules: no overlaps, no point on a span's start, nothing past 0–600 s, no span under its larger gap. The API answered no 4xx or 5xx.

Notes against the Contract (signed off by Jeff, 2026-12-05, each of the seven in turn; note 4's right-press side effect goes to the Backlog):

- **"Once on release."** Today's drag wrote nothing on release, so "the way today's drag does" and "once on release" disagreed. Jeff (2026-12-05) chose the release: it is judged as one last move, so an event lands where the button is let go, also below the rows or above the canvas, where nothing is under the pointer and moves never reach the drag (over the channel list, and beside the canvas at a row's height, they do).
- **A point on a lane without spans** changes from before in four ways, against the acceptance criterion "behaves exactly as before":
  - the release point above: dropped below the rows or above the canvas, it lands where it was let go (0–600 s), not where the last move left it;
  - the 2 px click threshold (Task, "Click jitter"): a press that moves 2 px or less moves nothing, and past that the point follows the whole distance;
  - the drag flag (Task, "The drag flag"): after a drop off its row, the first click on empty lane adds an event, where before it was swallowed;
  - a stored time that isn't a finite number, or a NaN pointer, now stops the drag and logs, as on a lane with spans, instead of storing NaN.
- **A clamp that throws** stops the drag's moves rather than ending it: the store keeps what the last move wrote, the release moves nothing, and cleans up as usual. It is logged once.
- **Buttons.** A bar drags on a left press only, so a middle-button press still pans the timeline over it. Point boxes still drag on any button, as before.
- **Covered edges: redesigned, shipping in T-028 to T-030** (`.docs/specs/20261205-1419-timeline-event-layers-design.md`, approved by Jeff 2026-12-05; PLAN.md § Timeline event layers). T-024 ships as committed. A point box is 60 px wide and drawn over bars (T-023). One on a span's end covers the bar's end zone, and one just before a span its start zone: a press there grabs the point, which can't enter the span, so nothing moves (seen headless). Jeff (2026-12-05) chose a redesign over a patch here: handles at every bar size that change the span's duration (replacing "a widened bar is move-only"), everything on one layer until events overlap, a cue where one event hides another, and up/down buttons to cycle which is on top. It is mocked up and specced as its own work. Until then such an edge is resized in the span's dialog, or after dragging the point away.
- **Signatures.** `spanSummary(event, channelType, t)`; `useEventBoxes`'s `summarizeSpan(event, channelType)` and `endEventBoxDrag(globalX)`; the bar's options' `summarize(event, channelType)` and `onPointerDown(event, bar)`, and its `dragModeAt(global)`. `AstrosPixiView.vue` is the only caller of `spanSummary` and the composable; the bar's options and `dragModeAt` are used only by `useEventBoxes` and the bar.
- **The span's true width stays private.** The Task said to expose it for the handles and the drag; instead the bar answers "what would a press here drag?" (`dragModeAt`), so the drag never reads a width.
