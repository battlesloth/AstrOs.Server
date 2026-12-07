# T-028: Give every span bar a handle at each end, at every size

<!-- File: .docs/tasks/completed/T-028-span-handles-every-size.md. Branch: feature/T-028-span-handles-every-size. PR title: "T-028: Give every span bar a handle at each end, at every size". -->

## Context

- **Spec:** `.docs/specs/20261205-1419-timeline-event-layers-design.md` § 1 (handles at every size) and § 5 (the random-span spec lines it supersedes), approved by Jeff 2026-12-05.
- **Project:** PLAN.md § Timeline event layers. The first of three tasks, and independent of the other two. Needs T-024 merged: it changes T-024's drag modes.
- **Why:** since T-024, a bar drawn wider than its span (a short span, or far zoomed out) only moves, and its 8 px edge zones are invisible. Jeff (2026-12-05): "The spans should have handles at all sizes and the drag should increase the spans duration."
- **Today (T-023, T-024):**
  - `spanBarLayout.ts`: `SPAN_MIN_WIDTH = SPAN_ICON_ZONE_WIDTH` (40). The icon zone starts at x 0. `spanBarParts` shows the divider from 48 px and the summary from 80 px, at x 48.
  - `spanRules.ts`: `spanDragMode(localX, spanWidthPx)` returns `'body'` everywhere under `SPAN_MIN_WIDTH`, otherwise the outer `SPAN_EDGE_ZONE_PX` (8) at each end. `PixiSpanEvent.dragModeAt` passes the span's own width, `laidOutSpanWidth`.
  - `useEventBoxes.moveSpan`: an edge drag moves the edge from where it was at the press (`d.fromTime` or `d.fromEnd`) by the distance dragged, through `clampSpanEdge`.
  - `timelineScroll.ts`: `TIMELINE_END_OVERSCROLL = SPAN_MIN_WIDTH + 1 + VERTICAL_SCROLL_BAR_WIDTH`, now 56.

## Contract (pinned — do not change)

- T-021's clamps keep their signatures and rules: `clampSpanMove`, `clampSpanEdge`, `clampPointTime`, `spanEdgeMinLengthS`, `storedLengthS`, `snapToGrid`.
- T-024's drag rules stay:
  - nothing moves until the pointer is past `DRAG_THRESHOLD_PX` (2);
  - every move is judged from the press;
  - the release is judged as one last move;
  - a clamp that throws stops the drag, leaves the store alone and logs;
  - a bar drags on a left press only.
- `spanBarGeometry(start, end, timelineWidth, durationS)` keeps its signature and meaning: `width` is the drawn width, at least `SPAN_MIN_WIDTH`; `spanWidth` is the span's own length on screen.
- `PixiSpanEvent.boxWidth` stays the drawn width.
- `SpanDragMode` stays `'body' | 'start' | 'end'`, and `spanDragMode` keeps its parameters `(localX: number, widthPx: number)`. What changes is the width it is given and its rule (below).
- Point boxes are unchanged.

## Task

- **The handle width.** Export `SPAN_HANDLE_WIDTH = 8` from `utils/spanBarLayout.ts`.
  - `SPAN_MIN_WIDTH` becomes `SPAN_HANDLE_WIDTH + SPAN_ICON_ZONE_WIDTH + SPAN_HANDLE_WIDTH` (56).
  - `spanRules.ts`'s `SPAN_EDGE_ZONE_PX` becomes `SPAN_HANDLE_WIDTH`, so the drawn handle and its hit zone can't drift apart.
  - Rewrite the comment above `SPAN_MIN_WIDTH` ("It must not exceed the icon zone…"), which no longer holds.
- **The bar's contents sit between the handles** (spec § 1: they move in by 8 px). `spanBarParts(width)`:
  - the divider sits at x 48 (handle plus icon zone) and shows from 64 px, 8 px clear of the end handle;
  - the summary starts at x 56, with room `width − 72`, and shows from 96 px (room 24 or more).
  - These values are my call, from the spec's "move in by 8 px" and the end handle; they keep T-023's 8 px padding on both sides.
- **PixiSpanEvent draws the handles.**
  - Each handle is an 8 px strip inside the bar, the bar's full height inside the border, at x 0 and at `width − 8`. Use the mockup's look: fill `0xc9d3df`, with a grip of two 1 px lines (`0x556070`) about 20 px long, centred.
  - Label the handles `'start-handle'` and `'end-handle'` so tests can find them.
  - On a widened bar the end handle is at the drawn end, over the greyed-out part, drawn at full strength.
  - The icons centre at x 28 (`SPAN_HANDLE_WIDTH + SPAN_ICON_ZONE_WIDTH / 2`).
  - A servo's band runs from x 8 to x 48.
  - The true-end line and the greyed-out part are drawn as now.
- **Both handles work at every size.** `spanDragMode(localX, widthPx)`:
  - `'start'` for `localX < 8`;
  - `'end'` for `localX >= widthPx − 8`;
  - otherwise `'body'`;
  - and `'body'` when `widthPx` isn't a finite number above 0.

  `PixiSpanEvent.dragModeAt` passes the drawn width (`laidOutWidth`). Everything between the handles, the greyed-out part included, is the body. Rewrite the `dragModeAt` doc comment to match.
- **A widened bar's end jumps to its handle** (Jeff, option A).
  - Add `PixiSpanEvent.drawnEndS(): number`: the time at the bar's drawn right edge, as last laid out. That is `scriptEvent.endTime` when the bar isn't widened, and `scriptEvent.time + laidOutWidth / pxPerS` when it is, with `pxPerS = timelineWidth / TIMELINE_DURATION_SECONDS`.
  - The span drag target gains `edgeFrom: number`: `fromTime` for `'start'`, `bar.drawnEndS()` for `'end'`, unused for `'body'`. `onSpanPointerDown` sets it.
  - `moveSpan` passes `d.edgeFrom + deltaS` to `clampSpanEdge`.
  - `atPress` and the body drag keep using the true `fromEnd`, so a span stored shorter than its gaps still behaves as in T-024.
  - On a bar that isn't widened, `edgeFrom` equals `fromEnd`, so every other edge drag is unchanged.
- **The overscroll follows the minimum:** `TIMELINE_END_OVERSCROLL` is 72 (56 + 1 + 15). Rewrite its comment: a point box at 600 s reaches 31 px past, and a bar's minimum is 56 px.
- **The random-span spec:** rewrite the lines marked "To be superseded in T-028" (§ The bar, § Interaction, and § Left to the builder's hit-zone line) to the rule as built, citing this task.
- **T-024's tests** that pin "a widened bar is body-drag only" change to the new rule; don't delete them without replacing them.
- **QA:** in `.docs/qa/random-span-events.md`, rewrite case 32 ("A widened bar only moves; zoom in to resize it") to the new rule, and add a handles case. At the farthest zoom, on a short span:
  - both handles show;
  - dragging the end handle right grows the span from the handle's place (the greyed-out part disappears at once);
  - dragging it left shrinks the span to its max gap and no further;
  - the start handle moves the start;
  - a press between the handles moves the whole span;
  - after each drag, save and reload: the times are unchanged and the API returns no 400.

### Tests (write them first; `spanDragMode`, `spanBarParts` and the drag are pure or tested through the composable)

- `spanRules.spec.ts`, `spanDragMode`:
  - at width 56: x 0 and 7.9 → `'start'`; x 8 and 47.9 → `'body'`; x 48 and 55.9 → `'end'`;
  - at width 300: x 291.9 → `'body'`, x 292 → `'end'`;
  - at width `NaN`, 0 and `-5`: x 0 → `'body'`.
- `spanBarLayout.spec.ts`:
  - `SPAN_MIN_WIDTH` is 56;
  - `spanBarParts`: at 56 and 63.9, no divider and no text; at 64, a divider and no text; at 95.9, no text; at 96, text `{ x: 56, width: 24 }`; at 300, text `{ x: 56, width: 228 }`.
- `timelineScroll.spec.ts`: `TIMELINE_END_OVERSCROLL` is 72.
- `pixiSpanEvent.spec.ts`:
  - handles at x 0 and `width − 8` on a 300 px bar and on a 56 px widened bar (the end handle at x 48, not at the true end);
  - icons centred at x 28;
  - the band from x 8 to x 48;
  - `drawnEndS()`: at 2.5 px/s, a span [10, 12] gives 32.4; at 60 px/s, the same span gives 12;
  - `dragModeAt` at the drawn end of a widened bar is `'end'`.
- `useEventBoxes.spec.ts`, at the farthest zoom (2.5 px/s), a span [10, 12]: 5 px long, drawn 56 px wide, drawn end 32.4 s.
  - A press on the end handle (local x 52):
    - +3 px move → end 33.6;
    - −3 px move → end 31.2;
    - a 2 px press and release → end stays 12.
  - With a point at 30 s on the lane, +3 px → end 30, stopping at the boundary.
  - Shrinking: a span [10, 12] whose max gap is 1.5 s, with the end handle dragged far left, ends at 11.5.
  - A press on the start handle (local x 4), −3 px → start 8.8, end still 12.
  - A press at local x 30, +3 px → the span moves whole to [11.2, 13.2].
  - At the closest zoom (60 px/s), an end-handle drag on a span [10, 15] by +30 px → end 15.5, as in T-024.
  - A span stored ending before it starts (a hand edit, [10, 9]) is drawn widened. An end-handle drag reaches `clampSpanEdge`, which throws, so the times stay [10, 9], the cursor goes back to `'grab'` on release, and `console.error` names the id, as in T-024's clamp-throw test.

## Acceptance criteria

- [x] Every bar shows a handle inside each end, at both zoom extremes, the widened bars included.
- [x] The tests above pass, and the T-024 tests that pinned body-drag-only are replaced, not deleted.
- [x] By hand: the QA handles case and the rewritten case 32 pass at the farthest and the closest zoom.
- [x] The random-span spec's T-028 lines are rewritten.

## Out of scope

- Stacks, the stripe and the layer order: T-029. The ▲▼ control: T-030. A point box still draws over a bar here, and can still cover a handle until T-029.
- Narrower point boxes (spec non-goal).
- The bar's colours or text, apart from moving them in by the handle width.

## Verification

- `cd astros_vue && npm run format && npm run lint`, then `npx prettier --check --experimental-cli "src/**"`.
- `rm -f node_modules/.tmp/*.tsbuildinfo && npm run build`.
- `npx vitest run`.
- Headless probe (as T-024's): at the farthest zoom, a span [10, 12] dragged by its end handle lands at the expected end, and no errors appear in the console.
- By hand: the QA cases above. After each drag, save and reload: the times are unchanged and the API returns no 400.

## Implementation checklist

<!-- Added when work STARTS, not at authoring time. Check off + commit as work proceeds. -->

- [x] Tests first (RED):
  - `spanRules.spec.ts`: `spanDragMode`'s handles at widths 56 and 300 and the bad widths, replacing the "under 40 px is body-drag only" block.
  - `spanBarLayout.spec.ts`: `SPAN_MIN_WIDTH` 56, the `spanBarParts` table, and the geometry rows that pin the 40 px minimum.
  - `timelineScroll.spec.ts`: 72 px.
  - `pixiSpanEvent.spec.ts`: the handles, icons at x 28, the band from 8 to 48, `drawnEndS()`, `dragModeAt` on a widened bar, and the rows that pin 40 px.
  - `useEventBoxes.spec.ts`: the handle drags at the farthest zoom, the drawn end read at the press, the closest zoom unchanged, and the hand-edited span.
- [x] `spanBarLayout.ts`: `SPAN_HANDLE_WIDTH`, `SPAN_MIN_WIDTH` 56 and its comment, and `spanBarParts`. Also exports `SPAN_ICON_ZONE_END` (48), where the divider and the band's end are, so the bar draws them where `spanBarParts` counts them.
- [x] `spanRules.ts`: `SPAN_EDGE_ZONE_PX = SPAN_HANDLE_WIDTH`, and `spanDragMode`'s new rule and doc comment (a width that isn't a finite number above 0 is all body, `Infinity` included).
- [x] `PixiSpanEvent`: the handles, the icons, band and divider moved in, `dragModeAt` on the drawn width, `drawnEndS()`, and the comments. Each handle's fill sits inside the 2 px border, with the grip's two lines centred on the fill. From the per-commit review: the opaque handles hid the true-end line on a span under 8 px on screen (under the start handle) or 48–55 px (under the end handle, with all the greyed-out part), so the line now has its own layer (`'true-end'`) over the handles and under the icons, keeping T-023's true-end mark. It is drawn as before, but it now crosses the servo band, which used to cover it. My call within the spec's "exact look of the handles"; for Jeff to judge in the walk.
- [x] `useEventBoxes`: `edgeFrom` set at the press, and used by `moveSpan`'s edge drag.
- [x] `timelineScroll.ts`: the overscroll comment (72 px).
- [x] The random-span spec's T-028 lines rewritten (§ The bar, § Interaction, § Left to the builder), and the overscroll line. Swept beyond the diff: `PLAN.md`'s Backlog numbers (56 → 72 px, 616 → 622 s, 40 → 56 px) and T-030's quote of the accepted note. From the pre-push review: the Backlog item that was marked "For T-028" (build the bar's children once) retargeted, as T-028 left it; the accepted note's attribution says Jeff accepted it of the 40 px bar; the icon zone sits just inside the start handle; the layers spec says § 1 is built.
- [x] QA plan: case 32 rewritten, and the handles case added (case 39, under a new "Span handles" section). Swept: case 22 (the handles, and case 19's end handle showing past its point), case 25, case 23 (the widths, the 64/96 px thresholds, which bars a point box hides at each zoom level, recomputed for 56 px bars), cases 31 and 34 (press between the handles), case 34's fail list, the T-023 and T-024 intros, and the edge-case notes.
- [x] Gates (format, lint, prettier check, build, full Vue suite) and the per-commit review. Vue suite: 85 files, 1,675 tests. Mutation-checked: 16 mutations, all caught. Review: no Critical. Important, fixed: the handles hid the true-end line (above); two coverage counts in case 23 step 6 were a zoom level early; cases 31 and 34 still pressed "the bar" where a handle now resizes. Minor, fixed: a stale "dragging back undoes it" comment, `Infinity` as a width, a test that a span stored shorter than its gaps goes back to its own length by the end handle, the closest-zoom test moved out of the farthest-zoom group and made to check the drawn end is asked, the stand-in's comment, a write-only field, and two QA nits.
- [x] Headless probe: at the farthest zoom, a span [10, 12] dragged by its end handle lands at the expected end, and no console errors appear. 2026-12-07, Playwright against the dev server and the built API (T-027's QA script, its 10–15 s servo span, whose drawn end at 2.5 px/s is 32.4 s, as [10, 12]'s; nothing saved). The cursor shows 8 px resize zones at both ends of the 300 px bar at the closest zoom and of the 56 px bar at the farthest, the end one at the drawn end. A 2 px drag changes nothing; 3 px puts the end at 33.6 s, kept on release. No console errors, no HTTP errors. Screenshots at both zooms show the handles and grips. Re-run after the review fixes: the same.
- [x] Pre-push review (`/pr-review-toolkit:review-pr`), 2026-12-07: five agents on the full branch. No Critical or Important finding. Fixed:
  - `drawnEndS()` returns NaN for anything that isn't a finite number, so the drag stops and logs it. A timeline width of 0 gave Infinity, which the clamp lets through by design; a string start gave a string, which the clamp already refused (defence in depth there). Neither input can be reached today.
  - Test gaps, each mutation-checked (9 of 9 caught; the NaN tests were watched failing first): the divider's place at x 48; the true-end line shown again after a zoom out (the test helper read the layer's line even when hidden); the band after a re-layout (back in the zoom tests); the bar laid out again after each handle move; a handle drag landing at the release; the end near 600 s; a NaN drawn end; the drawn end read at the press, not the first move. New `useEventBoxes.realBar.spec.ts` runs the real bar through the composable: an end-handle drag, a release with no move, a zoom before the press, and a null end.
  - Docs: case 39 gains the nudge on a widened end handle and the 3 px leftward drag that grows the span, for Jeff to judge (option A), after the start-handle and body steps, so those still run on a short span; case 34 checks the End too; case 31's canvas width (about 1770 px); the QA intro gains T-028, and the Span handles section moves before the edge-case notes; comment and test-name fixes (everything between the handles, the greyed-out part included, is body, in the spec's own words, swept on a second round; 15 px/s; the handle colour).
  - Backlog: a zoom mid-drag (worse with option A), a drag outliving its button, a half-drawn bar after a failed re-layout, the drag's catch covering the redraw, a stopped drag shown only in the console, and three small type notes.
  - Vue suite: 86 files, 1,688 tests.
- [x] By hand with Jeff: the handles case and case 32, at the farthest and the closest zoom. 2026-12-07: the dev server on this branch, the built API on the `/tmp/astros-span-upgrade` copy (T-028 changes no API code; the modules were off serial, and no step uploads), the "T-024 QA" script (`s1796515Cub`), its digital lane CH 1 Relay. Every save answered `PUT /api/scripts 200`, no 400 in the API log, and each row read back as Jeff saw it.
  - Case 39 passes. A 100–102 s span (Max 1.5) saved `1000|1020`, with handles, icons, divider and summary right at the closest zoom; at the farthest, drawn 56 px wide, greyed out, its true-end line over the start handle, the end handle at the drawn end, the cursors right (Jeff: "looks good"). The end-handle drag right jumped the end to the handle: `1000|1251`, not near 103.6. Dragged left as far as it goes, it stopped at the max gap: `1000|1015`. The start handle moved only the start (`990|1015`); a press on the greyed-out part moved the span whole, keeping its 2.5 s (`913|938`). At the closest zoom the end handle moved only the end (`913|939`). The integrity query printed nothing.
  - Option A's leftward growth on a widened end handle (a small slip adds about 20 s at the farthest zoom): Jeff, "it's fucking fine". The sub-2 px nudge on a handle was too fiddly to do by hand (Jeff), so case 39 drops it; `useEventBoxes.spec.ts` pins it ("leaves the end alone on a 2 px press and release").
  - Case 32 passes on CH 1 Relay's 0–10 s bar (25 px at the farthest zoom): both handles and the cursors; a press on the grey moved it whole, still 10 s (`73|173`); both handles at every level, the grey gone once the bar is wider than 56 px.
  - After the walk, case 39's drag steps are rewritten to say what moves and which way, not pixel distances and predicted times (Jeff: "it's not like there are pixel grids on the screen"); exact times stay only where a stop decides them.
