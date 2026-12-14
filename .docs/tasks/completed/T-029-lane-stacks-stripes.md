# T-029: Show where boxes overlap, and layer them

<!-- File: .docs/tasks/T-029-lane-stacks-stripes.md. Branch: feature/T-029-lane-stacks-stripes. PR title: "T-029: Show where boxes overlap, and layer them". -->

## Context

- **Spec:** `.docs/specs/20261205-1419-timeline-event-layers-design.md` § 2 (stacks and the stripe) and § 3 (the order on a lane), approved by Jeff 2026-12-05.
- **Project:** PLAN.md § Timeline event layers. The second of three tasks. It builds on T-028's geometry (a bar at least 56 px wide); T-030 builds on its interfaces.
- **Why:**
  - A point box is 60 px wide, so it covers 1 s at the closest zoom and 24 s at the farthest. Points at the same time hide each other completely.
  - A point on a span's end covers the bar's end handle.
  - Nothing on the timeline shows any of this.
- **Today:**
  - A lane's z-order is its child order: bars are inserted under the first point (`useEventBoxes.addToRow`), so every point draws over every bar.
  - Pixi's hit testing already gives a press to the topmost box under the pointer.
  - The stage's `pointermove` reaches the drag over any hit child.
- **The spec's proposed split moved by one item (plan, 2026-12-05):** "an event you work on comes to the top" for drags, adds and edits is here, not in T-030. It is about the order, it can be checked by hand without the ▲▼ control, and it keeps T-030 to the control alone.

## Contract (pinned — do not change)

- T-028's geometry: `spanBarGeometry`, `SPAN_MIN_WIDTH` (56) and `PixiSpanEvent.boxWidth` (the drawn width). A point box is 60 px wide with its pivot at its centre (`PixiChannelEvent`).
- T-024's drag rules, as amended by T-028, and T-021's clamps.
- The layer order is not saved: no field on `ScriptEvent`, no store, API or firmware change.
- Row children, bottom to top: the row's background, the stripes graphic, the event boxes in layer order, then anything else (T-030's control). Nothing else stores the order: **the row's child order is the layer order.**

## Task

### The pure helper: `astros_vue/src/utils/laneLayers.ts` (TDD)

```ts
export interface LaneBox {
  id: string;
  kind: 'point' | 'span';
  time: number; // seconds; a span's start
  left: number; // the drawn extent, in row pixels
  right: number;
}
export interface OverlapStretch {
  left: number;
  right: number;
  ids: string[]; // the boxes covering it, in time order
}
export interface LaneStripe {
  left: number;
  right: number;
}

export function overlapStretches(boxes: readonly LaneBox[]): OverlapStretch[];
export function overlapStripes(stretches: readonly OverlapStretch[]): LaneStripe[];
export function stretchAt(stretches: readonly OverlapStretch[], x: number): OverlapStretch | null;
export function compareDefaultLayer(
  a: Pick<LaneBox, 'kind' | 'time'>,
  b: Pick<LaneBox, 'kind' | 'time'>,
): number;
```

- `overlapStretches`:
  - the maximal stretches, left to right, where the same two or more boxes cover every x in the stretch;
  - boxes that only touch don't overlap;
  - `ids` are sorted by `time`, ties kept in input order;
  - it sorts the extents' ends once (O(n log n)): a sweep, not a pairwise check.
- `overlapStripes` joins stretches that touch (one's `right` equals the next's `left`) into one stripe.
- `stretchAt` takes `left <= x < right`.
- `compareDefaultLayer` is negative when `a` goes below `b`:
  - a span is below a point;
  - two of a kind: the earlier is below;
  - an equal kind and time gives 0, and the caller puts the newer box above.

### In `useEventBoxes.ts`

- **A box's extent** for `LaneBox`: from `box.x − box.pivot.x` to that plus `box.boxWidth`. This works for both kinds: a bar's pivot is 0.
- **The default order on add:** `addToRow` puts a new box directly above the topmost box it doesn't go below by `compareDefaultLayer`, ties included. With no such box, it goes directly above the stripes graphic. This replaces the "bars under the first point" rule.
- **The stripes graphic**, one per lane:
  - a `Graphics` labelled `'overlap-stripes'`, `eventMode = 'none'`, created with the lane's first box and inserted directly above the row's background;
  - destroyed with the lane in `removeAllEventBoxesForChannel`;
  - it draws each stripe as a rect from `left` to `right`, y 0 to 5, fill `0xf59e0b`. The 5 px strip above the boxes (boxes start at y 5) is clear of them.
- **`refreshLaneLayers(channelId: string): void`** (internal) recomputes the lane's stretches and redraws its stripes. Call it after:
  - `addEventBox`, `removeEventBox` and `rebuildEventBox`;
  - `updateEventBoxPositions`, which covers zooms and edits;
  - each drag move that changes the box's position (`movePoint` and `moveSpan`).
- **`raiseEventBox(channelId: string, eventId: string): void`** moves that event's box directly above the topmost other event box on its row (not to the row's last index), so anything above the boxes stays above them.
- **An event you work on comes to the top:**
  - **a drag:** raise the box when the drag first moves past `DRAG_THRESHOLD_PX`, so a click doesn't reorder;
  - **an add** in the dialog: `AstrosPixiView.addEvent` raises it after `doAddEvent`. A script's load path (the view's `for (const event of channel.events)`) doesn't, so a loaded script gets the default order;
  - **an edit** in the dialog: `AstrosPixiView.updateEvent` raises it after the rebuild.
- **New in the composable's return:**
  - `laneStretches(channelId: string): readonly OverlapStretch[]`, as last computed (`[]` for an unknown lane);
  - `laneLayerOrder(channelId: string): string[]`, the event ids on the lane's row, bottom to top, read from the row's children;
  - `raiseEventBox`.

### QA: `.docs/qa/random-span-events.md` gains a "Stacks" section

- **Points half a second apart** at the closest zoom: an amber stripe over the overlap only. Zoom out: the stripe grows. Zoom back in: it shrinks. With no overlap, no stripe.
- **Two points at the same time:** a stripe over the whole box.
- **A point on a span's end** (the span on a lane with a point at its end time): a stripe over the bar's end, with the point on top.
  - Edit the span in its dialog and save: the bar comes on top, and its end handle can be dragged.
  - Drag the point away and back: the point is on top again.
- **Drag a point across another:** the stripe follows live. After the release, the dragged point is on top.
- **Add a point in the dialog** where it overlaps another: the new one is on top.
- **Reload the script:** the default order is back (points over bars, later points on top).
- **The farthest zoom** with a chain of three points 20 s apart (A over B over C): two stripes, A–B and B–C.
- **A widened bar** whose greyed-out part overlaps the next span's bar: a stripe, and the next bar's start handle is on top.

## Tests (write the helper's first)

`utils/__tests__/laneLayers.spec.ts`. Extents are given in px; the comments show where they come from (a point box is 60 px, centred on its time).

- **No overlap:** points at 6.0 and 8.5 s, at 60 px/s: [330, 390] and [480, 540] → `[]`.
- **Overlap:** points at 8.0 and 8.5 s: [450, 510] and [480, 540] → `[{ left: 480, right: 510, ids: [p8, p85] }]`; one stripe, [480, 510].
- **The same time:** two points at 11 s, both [630, 690], given b then a → ids `[b, a]`, in input order.
- **Touching spans:** [0, 5] and [5, 10] s at 60 px/s: [0, 300] and [300, 600] → `[]`.
- **A chain** at 2.5 px/s: points at 100, 120 and 140 s: [220, 280], [270, 330] and [320, 380] → stretches `{270, 280, [A, B]}` and `{320, 330, [B, C]}`; two stripes.
- **Three in one stripe** at 2.5 px/s: points at 100, 110 and 120 s: [220, 280], [245, 305] and [270, 330] → stretches `{245, 270, [A, B]}`, `{270, 280, [A, B, C]}` and `{280, 305, [B, C]}`; one stripe, [245, 305].
- **A widened bar's tail:** a span [10, 11] s at 2.5 px/s, [25, 81], and a point at 40 s, [70, 130] → `{70, 81, [span, point]}`.
- **`stretchAt`** on the "three in one stripe" stretches: x 270 → the `[A, B, C]` stretch; x 305 → null; x 244.9 → null.
- **`compareDefaultLayer`:**
  - a span at 50 s against a point at 10 s → negative;
  - a point at 10 s against a point at 12 s → negative, and the reverse positive;
  - a span at 10 s against a span at 12 s → negative;
  - equal kind and time → 0.
- **A thousand boxes** in one sorted chain return their 999 stretches. A size check, not a timing one.

In `useEventBoxes.spec.ts` (the composable with real boxes, as the T-024 tests use):

- Add a point at 8 s, then a span [5, 8] → `laneLayerOrder` is `[span, point]`. Add another point at 8 s → it goes above the first point.
- `laneStretches` updates on a zoom (`updateAllEventBoxPositions` after a width change), after `removeEventBox`, and during a drag move.
- **A drag past the threshold raises the box:** two overlapping points with the earlier one dragged 3 px → it is last in `laneLayerOrder`. A 2 px press and release leaves the order alone.
- **`raiseEventBox` keeps a non-box child above the boxes:** add a plain `Container` to the row after the boxes, raise a box, and the container is still the row's last child.
- **A zoom keeps a raised order:** raise the earlier of two overlapping points, zoom out and back, and `laneLayerOrder` is unchanged.
- **The stripes graphic:** it is the row's second child, with `eventMode` `'none'`, and its local bounds after the overlap test above span x 480–510, y 0–5.

## Acceptance criteria

- [ ] The tests above pass, the helper's first (red, then green).
- [ ] By hand: the Stacks QA cases pass at the closest and the farthest zoom.
- [ ] No stall on a busy lane: 200 points at the farthest zoom, zoomed in and out and dragged, with the headless probe's frame times no worse than before the task.

## Out of scope

- The ▲▼ control, cycling and the hover: T-030. Until it lands, a box hidden under another is reached by dragging the top one away, or by editing the hidden one through another path.
- Saving the order (spec non-goal).
- Changing the overlap rules.

## Verification

- `cd astros_vue && npm run format && npm run lint`, then `npx prettier --check --experimental-cli "src/**"`.
- `rm -f node_modules/.tmp/*.tsbuildinfo && npm run build`.
- `npx vitest run`.
- Headless probe: the stripes' bounds on a lane with points at 8.0 and 8.5 s, at the closest and the farthest zoom; no console errors.
- By hand: the Stacks QA cases. After a drag, save and reload: the times are unchanged and the API returns no 400.

## Implementation checklist

<!-- Added when work STARTS, not at authoring time. Check off + commit as work proceeds. -->

- [x] Baseline before any T-029 code: the frame-time probe on `develop` `1ea27e34` (200 GPIO points 3 s apart on one lane, script `sT029PROBE` on a `/tmp` copy of the QA DB; zoom all the way out and in, then a 240 px point drag at the farthest zoom; headless Chromium, six runs). Mean frame interval 23.7–31.9 ms zooming and 28.5–42.4 ms dragging; long tasks 0–1 zooming and 2–13 (115–692 ms in all) dragging. Headless frame times are noisy, so the after-run is the same six runs.
- [x] Tests first (RED): the helper's spec failed on its assertions against a stub with the real signatures (20 of 33), and the composable's on the missing functions (28 of 28), before the code. With the reviews' tests, the specs end at 37 (helper), 52 (composable, real boxes) and 4 (view contract).
  - `utils/__tests__/laneLayers.spec.ts`: the helper's cases above, plus ids in time order rather than left order, any input order, touching boxes given in either order (and one ending where another starts under a third), and boxes with no width, a right before the left, or a non-finite end, which cover nothing.
  - `composables/__tests__/useEventBoxes.layers.spec.ts`: the composable cases above, with real boxes. The task names `useEventBoxes.spec.ts`, but its boxes are stand-ins with no drawn extent; as in `useEventBoxes.realBar.spec.ts`, only text measuring and icon loads are stubbed.
  - `useEventBoxes.spec.ts`: the order tests updated for the default order and the stripes graphic (the row's second child).
  - `utils/__tests__/laneLayers.contract.spec.ts` (from the per-commit review): reads `AstrosPixiView.vue`, which can't be mounted here, for the raises on add and edit and none on load.
- [x] `utils/laneLayers.ts`: the types, `overlapStretches` (one sort of the extents' ends, then a sweep), `overlapStripes`, `stretchAt` and `compareDefaultLayer`.
- [x] `useEventBoxes`:
  - the box extents;
  - `addToRow`'s default order, also for a replacement box in `rebuildEventBox` (taken off the row before the new one is placed, so the old box doesn't decide its place);
  - the stripes graphic per lane, destroyed with the lane;
  - `refreshLaneLayers` after an add, a remove, a rebuild, a position update and each drag move;
  - `raiseEventBox`, and the raise on a drag's first move past the threshold;
  - `laneStretches`, `laneLayerOrder` and `raiseEventBox` in the return;
  - the stripes redrawn only when a stripe changes (from the per-commit review: a redraw makes Pixi rebuild the whole scene's draw instructions, on every drag move).
- [x] `AstrosPixiView.vue`: `addEvent` raises the new box after `doAddEvent`; `addChannel`'s load loop calls `doAddEvent` instead (it called `addEvent` before), so a loaded script keeps the default order; `updateEvent` raises the box after the rebuild.
- [x] Specs: the random-span spec's T-029 part of the "wholly hidden" note (§ The bar) as built, leaving ▲▼ to T-030, and its widened-bar clause (the later bar is now on top); the layers spec's status line (§ 2–3 built) and its "today" order line; T-030's pointer to the note.
- [x] QA plan: the "Stacks" section (cases 40–47, 40–46 after the walk dropped one, on the drag script's Right Pan and QA gpio lanes at 300–480 s), the intro line, and the layers in "Edge cases covered by tests".
- [x] Gates (format, lint, prettier check, build, full Vue suite: 89 files, 1,761 tests) and the per-commit review: no Critical or Important. Its Minors fixed: a test of a bar rebuilt in place (I had wrongly called that refresh unobservable: a bar's `rebuild()` lays it out again), a test of `addToRow`'s scan from the top, the redraw guard, the view contract spec, the QA plan's add steps (click beside a box), its query and its case 45 wording, a test comment, three docstrings, and T-030's pointer. Mutation-checked: the helper 9 of 9, the composable 26 of 26, the view wiring 6 of 6.
- [x] Headless probe: the stripes' bounds on a lane with points at 8.0 and 8.5 s, at the closest and the farthest zoom; the frame-time probe's six runs against the baseline; no console errors.
  - Stripes, read from the rendered canvas as amber pixels: at the closest zoom, columns 736–765, the 30 px of the boxes' overlap (the boxes span 706–766 and 736–796); at the farthest, columns 269–325, the stretch's row x −8.75 to 50 at the scroll the wheel zoom left, its right end meeting the 8.0 s box's right border. The boxes' top borders, centred on y 5, cover the stripe's bottom row, so 4 of its 5 px show. No console or HTTP errors.
  - Frame times: sequential batches drifted more than the change (the guarded build, doing strictly less, measured worse than the unguarded one), so the comparison is an interleaved A/B, `develop` and this branch served side by side and run alternately, six pairs. Zooming: the same (mean frame interval median 31.3 ms `develop`, 31.7 ms here; long tasks 1 and 0). Dragging: p95 50.1 ms and frames over 50 ms (median 52.5) the same, the mean frame interval 0.7 ms higher (median 40.4 → 41.1 ms, ranges 40.1–40.9 and 40.7–41.3), long tasks median 139 → 192 ms with the ranges overlapping (105–387 and 109–289). That fits the measured cost: a lane refresh is 0.07 ms on 200 overlapping boxes (`overlapStretches` and `overlapStripes`, timed alone), and the probe moves the pointer about five times a frame. No stall.
- [x] Pre-push review (`/pr-review-toolkit:review-pr`, five agents on `develop...HEAD`): no Critical issues; fixed in one pass, test-first where code changed:
  - Important (type design): boxes that only touch made a 1e-14 px overlap from rounding (1,278 of 5,981 point pairs 1 s apart at the closest zoom), which T-030's hover would read; `laneBox` snaps edges to 1/1024 px.
  - Silent failures: a release whose move throws (the new raise runs outside the clamps' catch) left the drag live, so `endEventBoxDrag` ends it in a `finally`; removing a channel no longer returns early before its lane goes; a raise of a tracked box off its row is logged.
  - Code review: the redraw guard wraps the redraw instead of returning early, so T-030's hook at the end of `refreshLaneLayers` runs on every call (a delete can change a stretch's ids, not its stripe); T-030's task notes it.
  - Tests (12 surviving mutants): the guard's left and right ends, ids that change under an unchanged stripe, a widened bar with real boxes, a bar's end-handle drag, tied ids against the layer order, a scrolled row, a click and a middle-button pan on a bar, a new top box under a non-box child, `stretchAt` over the 1,000-box chain, a 0.001 px stripe gap, and `doAddEvent` raising; plus four test names and a comment's arithmetic.
  - Comments and docs: QA cases 22–24 (written before T-029, now with a reload before they judge the default order, and case 24's dialog-added span on top), case 40's widening (it stops at the 7th level), cases 42 and 46, the lane record (`LaneOverlaps`, `readonly`), docstrings, both specs.
  - Deferred to the `PLAN.md` Backlog: a dense lane's load cost, a failed replacement's rollback, a broken lane reading as empty (for T-030), a NaN-extent warning, and two problems on `develop` (the window `mouseup` listener, `removeEventBox`'s warning).
  - The fix pass's own review (per-commit): no Critical; its Important was QA case 34, which since T-029 pressed boxes now under others at the farthest zoom (fixed: press where they show). Its Minors fixed: a test that the snap is far finer than any real overlap (2/7 px at the 11th level), case 24's reload wording, the spec's overlap rule (edges compared to 1/1024 px), the sweep's cost note, T-030's note, the raise log's wording, and the Backlog's load figures.
  - Mutation-checked after the pass: the helper 11 of 11, the composable 44 of 44 (snaps of 1/4 and 1/64 px included), the view wiring 7 of 7. Gates: 89 files, 1,781 tests.
- [x] By hand with Jeff: the Stacks cases at the closest and the farthest zoom; after a drag, save and reload (times unchanged, no 400).
  - 2026-12-07, on the dev server with the built API on the `/tmp/astros-span-upgrade` copy (no uploads). Cases 40, 41, 42, 43, 44, 45 and 47 pass at both zooms. Each save answered 200, and the API logged no errors.
  - Case 42: Jeff moved the end back to 325 s after the end-handle drag, so the rows read 320–325 s with the point on 325 s.
  - Case 43: Jeff dragged the later point (333 s to 330.7 s), which the default order puts on top anyway. An extra check dragged the earlier one over it, and it came on top (pass). The step now says which point to press.
  - Case 45: Jeff passed it. The saved rows held 329.0 and 330.0 s and nothing at 339.5 or 340 s, not the times the steps named; Jeff judged it fine without reading the boxes back.
  - Case 46 (three points in a chain at the farthest zoom): skipped as redundant with case 40 and the tests (Jeff), and removed from the plan; case 47 is now case 46.
  - Case 47: walked on events already on Channel 7 at about 12 s rather than new ones. Jeff: adding new events "isn't what's actually being tested". The plan's preamble now says to reuse what's there.
