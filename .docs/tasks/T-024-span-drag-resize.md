# T-024: Drag and resize spans, stopping at the boundary

<!-- File: .docs/tasks/T-024-span-drag-resize.md. Branch: feature/T-024-span-drag-resize. PR title: "T-024: Drag and resize spans". -->

## Context

- **Spec:** `.docs/specs/20261022-0748-random-span-events-design.md` § Scripter / Interaction: dragging, the overlap rule, and every path stopping at the boundary.
- **Project:** PLAN.md § Random span events, Phase B. Needs T-021 (the clamps) and T-023 (the bar).
- **Today's drag:** `useEventBoxes.handleEventBoxDrag` writes the time into the store on every pointer move. Every path here keeps that behaviour: it stops at a boundary and never snaps back.
- **From T-021 (2026-12-03):**
  - Pass the lane's events with the dragged event still in them. `clampSpanEdge` reads the span's place from them and throws without it. `clampPointTime` and `clampSpanMove` throw if the id names the other kind of event.
  - Body drag: pass `length` as stored, the grid-rounded end minus the grid-rounded start, and write the end as the returned start plus that length. Never write `start + (endTime − time)`: for off-grid times that can save the end one step onto the next event.
  - `minLengthS`: pass `[minGapMs, maxGapMs].every(Number.isFinite) ? Math.max(minGapMs, maxGapMs) / 1000 : NaN`. A JSON `null` would otherwise count as 0 and let the span shrink to one step; with `NaN` the edge drag lets the span grow but never shrink. If it isn't a number (a hand edit), the edge drag lets the span grow but never shrink.
  - The clamps throw only on caller or data bugs, each message naming the function and the value: a missing span, a wrong-kind id, a `fromTime`, `fromStart` or `length` that isn't a finite number, a `length` that rounds to under one step, two events sharing the dragged id, a stored span that doesn't end after it starts, an `edge` other than `'start'` or `'end'`, a NaN pointer time, or an event they read (not the dragged one, which `clampPointTime` and `clampSpanMove` skip) whose time isn't a number. A ±Infinity pointer time stops at the boundary. Catch at the Pixi handler: end the drag, leave the store alone (so nothing snaps back), and `console.error` with the ids. An exception in a Pixi listener doesn't reach Vue's `errorHandler`, and one thrown before the drag state clears (as `endEventBoxDrag` does) makes every later pointer move throw again.

## Contract (pinned — do not change)

- **Body drag** moves the whole span, keeping its length. The new start is `clampSpanMove(…)` (T-021).
- **Edge drag** moves only that edge. The new time is `clampSpanEdge(…)`, with `minLengthS` set to the larger of the span's two gaps: its max gap, unless a hand edit reversed them (amended 2026-12-03, Jeff: a span's max gap may not be longer than the span, and a drag shows no errors; the larger gap keeps both length rules).
  - The edge hit zones are about 8 px, with an `ew-resize` cursor.
  - A bar drawn narrower than about 24 px is body-drag only, and is resized in its dialog.
- **Point events** dragged toward a span stop by `clampPointTime(…)`. This replaces the free drag for every point on a channel that has spans.
- **Timeline bounds:** every drag stops at 0 and 600 s.
- **Edits reach the store** the way today's drag does: on every pointer move, and once on release.

- **From the T-023 QA walk (Jeff, 2026-12-04, case 25): the drag flag outlives a drag released off its row.** `hasEventBoxDragged` is set by a point box drag and cleared by the next point box press, left tap on a row (all rows share it), or, since T-023, left tap on a bar. Pixi sends the release's tap to the nearest container holding both the press and the release, so a drag released over another lane, the channel list or outside the canvas reaches no handler that clears it, and the next "add event" click on empty lane is swallowed (reproduced headless: the first click does nothing, the second opens Add). Bars aren't affected. Older than T-023; Jeff chose to fix it here, since bar drags will share the flag.

## Task

- **The drag flag:** clear `hasEventBoxDragged` when a drag ends, in `endEventBoxDrag`, a tick later (`setTimeout`), as `hasDragged` is, so a release on its own row still doesn't add an event while one released elsewhere leaves nothing behind. A test for both, mutation-checked, and a QA step: drag a point and release it over another lane, then click empty lane once; Add opens.
- **The drag modes** in `useEventBoxes.ts`, `PixiSpanEvent` and the point box: body, start edge, end edge and point. Hit-testing for the edges, and the cursor changes.
- **Pure logic stays in T-021's helpers.** A small `spanDragMode(localX: number, barWidthPx: number): 'body' | 'start' | 'end'` in `utils/spanRules.ts` gets a unit test for the 8 px zones and the 24 px threshold.
- **QA:** `.docs/qa/random-span-events.md` gains the drag cases:
  - body drag into a point from either side;
  - each edge into a point and into a span;
  - shrinking to the max gap;
  - the timeline ends;
  - a narrow bar at far zoom-out.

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

<!-- Added when work starts. -->
