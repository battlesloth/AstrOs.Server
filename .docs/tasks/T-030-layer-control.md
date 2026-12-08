# T-030: Bring a hidden event to the top with ▲▼

<!-- File: .docs/tasks/T-030-layer-control.md. Branch: feature/T-030-layer-control. PR title: "T-030: Bring a hidden event to the top with ▲▼". -->

## Context

- **Spec:** `.docs/specs/20261205-1419-timeline-event-layers-design.md` § 4 (the ▲▼ control), approved by Jeff 2026-12-05. Mockup: the "Stacked events: cue options" canvas, its OverlapStripe and "What ▲ does" boards.
- **Project:** PLAN.md § Timeline event layers. The last of three tasks. Needs T-029: its stretches, the layer order and `raiseEventBox`.
- **Why:** after T-029, a lane shows where boxes overlap and keeps an order, but a box under another can't be reached. Jeff (2026-12-05): "Provide buttons (up arrow/down arrow) to cycle the event layers so you can bring events to the 'surface' and interact with them."
- **Jeff's calls:**
  - the control sits on the stack (option A);
  - hovering anywhere over an overlap shows it, over the boxes as well as the stripe;
  - it acts on the boxes under the pointer, never a whole chain.
- **My calls in the spec:**
  - one control for each stretch where the same boxes are under the pointer;
  - it keeps its boxes while the pointer is on it;
  - ▲ brings up the next box in time order, ▼ the previous, wrapping.
- **Today:**
  - The stage's `pointermove` (`AstrosPixiView.addAppStageListeners`) fires for moves over any hit child: boxes, rows and the channel list's items.
  - `isDraggingTimeline` is true while the timeline pans.
  - `useEventBoxes` has no public "a drag is in progress" (T-024 removed `isDraggingEventBox`).

## Contract (pinned — do not change)

- T-029's interfaces: `LaneBox`, `OverlapStretch`, `LaneStripe`, `overlapStretches`, `stretchAt`, `laneStretches`, `laneLayerOrder` and `raiseEventBox`. Also the row's children: background, stripes, boxes in layer order, then the rest. The row's child order is the layer order.
- T-024's drag rules, as amended by T-028, and T-021's clamps.
- The order is not saved (spec § 3).

## Task

### Pure helpers, added to `astros_vue/src/utils/laneLayers.ts` (TDD)

```ts
// n: the 1-based place, in timeOrderIds, of the one highest in layerOrder.
export function layerPosition(timeOrderIds: readonly string[], layerOrder: readonly string[]): number;
// The id to raise: the next (up) or previous (down) after the current top, in time order, wrapping.
export function cycleLayer(
  timeOrderIds: readonly string[],
  layerOrder: readonly string[],
  direction: 'up' | 'down',
): string;
// The control's left x: centred on the stretch's visible part, then kept inside the visible lane.
export function layerControlX(stretch: LaneStripe, controlWidth: number, visible: LaneStripe): number;
```

- `layerPosition` and `cycleLayer` ignore any id in `layerOrder` that isn't in `timeOrderIds`.
- Both throw if no id in `timeOrderIds` is in `layerOrder`. That is a caller bug, and `useLayerControl` re-reads the stretch first.

### `astros_vue/src/composables/useLayerControl.ts` (TDD, with fakes): the hover and the cycling, with no Pixi in it

```ts
export interface LayerControlView {
  readonly width: number;
  showAt(channelId: string, x: number, n: number, m: number): void; // x: left, in row px
  hide(): void;
}
export function useLayerControl(deps: {
  laneStretches: (channelId: string) => readonly OverlapStretch[];
  laneLayerOrder: (channelId: string) => readonly string[];
  raiseEventBox: (channelId: string, eventId: string) => void;
  visibleLaneRange: () => LaneStripe; // the lanes' visible x range, in row px
  isBusy: () => boolean; // a box drag or a timeline pan in progress
  view: LayerControlView;
}): {
  pointerOverLane(channelId: string, x: number): void;
  pointerOverControl(): void;
  pointerLeftLane(channelId: string): void;
  layersChanged(channelId: string): void;
  cycle(direction: 'up' | 'down'): void;
  hide(): void;
};
```

- **`pointerOverLane`:**
  - if `isBusy()`, it hides;
  - otherwise it finds `stretchAt(laneStretches(channelId), x)` and hides when there is none;
  - when that is the stretch already shown (same lane, `left`, `right` and ids), it does nothing;
  - otherwise it calls `showAt` with `layerControlX(…)`, *n* from `layerPosition` and *m* = `ids.length`.
  - It remembers the lane and x.
- **`pointerOverControl`** keeps the shown stretch: the pointer is on the control, even past the stretch's ends.
- **`pointerLeftLane`** hides, if shown on that lane.
- **`layersChanged`** applies when the control is shown on that lane. It re-reads the stretch at the remembered x: it hides when there is none, and otherwise shows it again with the new *n*, *m* and x. This covers a zoom, an add, an edit, a delete or a drag on that lane under a still pointer.
- **`cycle`** does nothing when hidden. Otherwise it raises `cycleLayer(stretch.ids, laneLayerOrder(lane), direction)` and shows the new *n*.
- **`hide`** calls `view.hide()` and forgets the stretch.

### `astros_vue/src/pixiComponents/pixiLayerControl.ts`: the Pixi control

```ts
export class PixiLayerControl extends Container {
  constructor(options: {
    onUp: () => void;
    onDown: () => void;
    label: (n: number, m: number) => string;
    // Added 2026-12-07 (Jeff): lanesTop, rowHeight, pixelRatio; see the checklist.
  });
  readonly controlWidth: number;
  showIn(row: Container, x: number, n: number, m: number): void;
  hide(): void;
}
```

- **The look** follows the mockup:
  - 20 px tall at y 2 in the row (amended 2026-12-07: lower where the row's top is under the timeline header; see the checklist);
  - a dark fill (`0x111111`) with a 1 px amber (`0xf59e0b`) border and round ends;
  - ▲ and ▼ buttons about 22 px wide, drawn as Graphics triangles, not font glyphs;
  - the label between them, with *n* in amber.
- **`showIn`** adds the control to `row` as its last child (moving it there if it is already in that row) and positions it.
- **`hide`** removes it from its parent (`removeFromParent()`), so a row destroyed later can't take it with it.
- **Every press on the control stops there**, so it starts no box drag or timeline pan, opens no dialog and adds no event:
  - the control's background and both buttons are `eventMode = 'static'`;
  - each calls `stopPropagation()` on `pointerdown` and on `pointertap`, for any button;
  - ▲ and ▼ act on a left button's `pointertap` only.
- **The label** comes from `scripter_view.layer_position`: `"{n} of {m}"`, added to `enUS.json`. The view passes `t`, as it does for the bar's summary.

### Wiring, in `AstrosPixiView.vue` and `useEventBoxes.ts`

- `useEventBoxes` returns `isDraggingEventBox(): boolean` (a drag is in progress). `isBusy` is `isDraggingTimeline.value || isDraggingEventBox()`.
- **The view** owns one `PixiLayerControl` and one `useLayerControl`.
  - Its `LayerControlView.showAt` puts the control into that lane's row (`channelRowContainers`).
  - Its `visibleLaneRange` is the lanes' horizontal scroll position, `left`, plus the visible lane width (`screen.width − CHANNEL_LIST_WIDTH − VERTICAL_SCROLL_BAR_WIDTH`), `right`.
- **In the stage's `pointermove`,** walk up from `event.target`:
  - reaching the `PixiLayerControl` calls `pointerOverControl()`;
  - reaching a `PixiChannelEventRow` calls `pointerOverLane(row.channelId, row.toLocal(event.global).x)`;
  - reaching neither calls `hide()`.
- **Each row's `pointerleave`** calls `pointerLeftLane(channelId)`. This covers moves to the empty canvas and off it, where no `pointermove` arrives.
- **`useEventBoxes` calls `layersChanged(channelId)`** at the end of `refreshLaneLayers` and after `raiseEventBox`, through a callback option. (T-029: the end of `refreshLaneLayers` is reached on every call, a skipped redraw included, since a delete can change a stretch's ids and not its stripe. A drag's raise goes through the internal `raiseBox`, and the same move's refresh follows it, unless the raise or that move throws.)
- **Hide before any row is destroyed or rebuilt:** a channel's removal, and any path that recreates rows. The control must never be a child of a destroyed row.
- **The random-span spec:** finish the accepted note in § The bar ("a bar under 56 px (40 px before T-028) can be wholly hidden by a point box…"). T-029 rewrote its order and stripe as built and left the ▲▼ control marked for this task; rewrite that part as built, citing this task.
- **QA:** `.docs/qa/random-span-events.md`'s Stacks section gains the control cases:
  - **The mockup's case:** hover the 8 s stack (points at 8.0 and 8.5 s) → "▲ 2 of 2 ▼" over the overlap.
    - ▲ → the 8.0 s point on top, "1 of 2". ▲ again → back, "2 of 2".
    - A press on the control opens no dialog, adds no event and starts no drag; a middle press doesn't pan.
  - **A point on a span's end:** hover → ▲ → the bar on top. Drag its end handle: the span resizes.
  - **The farthest zoom, a chain A–B–C:** over the A–B stripe, "of 2" cycles A and B. Move to B–C: the control moves and cycles B and C.
  - **Three points at the same time:** ▲ three times reaches each one, "1 of 3" to "3 of 3".
  - **An overlap at either end of the visible lane** (scroll so it is half out of view): the control stays fully in view.
  - **The control hides** when the pointer leaves the overlap, moves to the channel list or off the canvas, and while a drag or a pan is in progress.
  - **Zoom with the wheel while hovering:** the control follows the overlap under the pointer, or hides.

### Tests (helpers and composable first)

`laneLayers.spec.ts`:

- `layerPosition`:
  - `[a, b]` with order `[x, a, b]` → 2;
  - `[a, b, c]` with order `[b, c, a]` → 1;
  - an order holding none of the ids throws.
- `cycleLayer`:
  - `[a, b]` with b on top: up → a, down → a;
  - `[a, b, c]` with c on top: up → a, down → b;
  - `[a, b, c]` with order `[b, c, a]`: up → b, down → c.
- `layerControlX`, with control width 84 and visible [0, 1000]:
  - stretch [480, 510] → 453;
  - [0, 30] → 0;
  - [980, 1100] → 916.
- `layerControlX`, with visible [500, 1500] and stretch [450, 520] → 500.

`useLayerControl.spec.ts`, with fakes for the deps (the stretches and order from T-029's chain and same-time cases):

- shows "2 of 2" over [480, 510], and hides at x 520;
- over the chain, x 275 shows A–B and x 325 moves it to B–C;
- after x 275, `pointerOverControl()` keeps the A–B stretch shown and calls nothing on the view; a later `pointerOverLane` at x 300 (no stretch there: the pointer left the control for the lane) hides it;
- `cycle('up')` raises the expected id and shows the new *n*;
- three at the same time: three `cycle('up')` calls raise each id once, *n* going 1, 2, 3;
- `isBusy` true → hides;
- `layersChanged` after the shown stretch's ids change (one box removed) → shows the new stretch, or hides when none is left at x;
- `pointerLeftLane` on another lane changes nothing; on its own lane, it hides.

`pixiLayerControl.spec.ts`:

- `pointerdown` and `pointertap` on the background and both buttons call `stopPropagation`, for buttons 0, 1 and 2;
- ▲ and ▼ call `onUp` and `onDown` only on a button 0 `pointertap`;
- `showIn` makes it the row's last child;
- `hide` leaves it with no parent;
- destroying a row after `hide` leaves the control usable in another row.

## Acceptance criteria

- [ ] The tests above pass, the helpers' and the composable's first.
- [ ] By hand: the control QA cases pass, including the mockup's case and "a point on a span's end".
- [ ] A press on the control never opens a dialog, adds an event, starts a drag or pans, on any mouse button.
- [ ] Every user-facing string is in `enUS.json`.

## Out of scope

- Keyboard or screen-reader access to the control (spec non-goal; the timeline's Pixi controls have none today).
- Saving the order.
- Multi-select.

## Verification

- `cd astros_vue && npm run format && npm run lint`, then `npx prettier --check --experimental-cli "src/**"`.
- `rm -f node_modules/.tmp/*.tsbuildinfo && npm run build`.
- `npx vitest run`.
- Headless probe: hover the 8 s stack, press ▲, and read the lane's layer order and the control's label; no console errors.
- By hand: the control QA cases. After raising and dragging, save and reload: the times are unchanged, the default order is back, and the API returns no 400.

## Implementation checklist

<!-- Added when work STARTS, not at authoring time. Check off + commit as work proceeds. -->

- [x] Tests first (RED), watched failing before the code:
  - `utils/__tests__/laneLayers.spec.ts`: `layerPosition`, `cycleLayer` and `layerControlX`, the cases above.
  - `composables/__tests__/useLayerControl.spec.ts`: the cases above, with fakes for the deps (a fake raise moves the id to the top of the fake order). Plus: `cycle` re-reads the stretch at the remembered x first, so it never raises a box gone since the last `layersChanged` (review focus 2), and `layersChanged` hides while `isBusy()`.
  - `pixiComponents/__tests__/pixiLayerControl.spec.ts`: the cases above, with the real class; only text measuring is stubbed (`CanvasTextMetrics.measureText`, which needs a canvas jsdom lacks). Plus the label: *n* drawn on its own, wherever the translation puts it.
  - `composables/__tests__/useEventBoxes.layers.spec.ts`: `isDraggingEventBox()` from the press to the release; the layers callback at the end of every refresh, a skipped redraw included, and after `raiseEventBox`, but not twice for a drag's first move.
- [x] `utils/laneLayers.ts`: `layerPosition`, `cycleLayer`, `layerControlX`.
- [x] `composables/useLayerControl.ts`.
- [x] `pixiComponents/pixiLayerControl.ts` and `scripter_view.layer_position` in `enUS.json`.
  - My calls on the look, within the mockup's (the spec leaves the exact look to the builder): a fixed width, 96 px, so the hover can place the control before its label is set. Its 44 px label slot fits "99 of 99" at 11 px; a longer label is scaled down to fit.
  - The amber *n*: Pixi 8.14 colours part of a text only in `HTMLText`. So the label is three texts: *n* in amber, and the label's text before and after it. To find where *n* goes, the control asks `label` for the text with NaN in *n*'s place, so a translation can put *n* anywhere. A label that doesn't show the marker is drawn whole, in white.
- [x] `useEventBoxes`: `isDraggingEventBox()`; the layers callback (a 7th parameter, optional) at the end of `refreshLaneLayers` and after `raiseEventBox`.
- [x] `AstrosPixiView.vue`:
  - the control and `useLayerControl`;
  - the walk up from the `pointermove` target;
  - each row's `pointerleave`;
  - hide before a channel's row is destroyed, and on unmount, where the control is destroyed too;
  - `isBusy`, which also counts a scrollbar thumb drag (my call: dragging a thumb across the lanes shouldn't show the control).
  - The lane under the control keeps it (my call, the spec's "grace period … between the boxes and the control", left to the builder). The probe found it: the control is wider than a narrow overlap (96 px over the 8 s stack's 30 px), so ▲ and ▼ lie outside the overlap's x range. On a slanted path up to them, the pointer crossed lane where nothing overlaps, the control hid, and the "▲" click landed on the lane and opened the add dialog. Now, while it shows, the lane directly under it keeps it, and the last x inside the stretch with it. A stretch under the pointer there still takes over, as § 4 says. A distance, not a timer, so a slow hand gets there too. Two of the Tests list's points moved: past the 8 s stack, x 520 is under the control, so the hide is checked at x 540; in the chain, x 300 is under the A–B control (233–317), so leaving it is checked at x 318.
  - Re-hover after a wheel zoom or scroll, at the wheel's position (my call). The task says `layersChanged` covers a zoom under a still pointer, but the remembered x is in row px: a zoom moves the lane under the pointer, so that x goes stale. The view hides the control, then hit-tests the wheel's position and walks up from the target, as a `pointermove` would. The hit test waits for the next render (a ticker callback at UTILITY, after the app's render at LOW): Pixi's hit test reads transforms a render updates, and a vertical scroll moves the rows in a watcher. Done at once, a scroll left the control on the lane the pointer had been over (the review's I1; the probe's scroll step fails that way, and with the callback before the render). It runs only when the wheel moved something, so a Ctrl+wheel at the zoom limit with the pointer on ▲ past a narrow overlap keeps the control (it had hidden it, and the next click landed on the lane). Pixi's `EventsTicker` replays a still pointer's move only over `dynamic` objects, and the scene is `static`.
  - A press on the control is the control's wherever it is let go (the review's C1). Pixi sends a release's tap to the nearest container holding both the press and the release, and the control was `passive`, so a press on ▲ let go on ▼, or on the lane below, tapped the row and opened the add dialog. Now the control container takes every press and stops its tap. It also holds the press (`ownsPress`) from its `pointerdown` until a task after the browser's `pointerup` or `pointercancel`, through window listeners (Pixi's own window listener is registered first and runs first; the task's delay keeps either order safe). The re-review's N1: a right press opens the browser's menu on Linux, which takes the release, so the page never sees it and the hold swallowed the next lane click. The next press anywhere now lets go at once, in a window listener that runs before Pixi's canvas listener. The view's row add path skips a tap while the control holds the press. That covers a press let go off the control too, even after it hid (Pixi then cuts the press path at the row). The "Every press on the control stops there" requirement held only for presses let go on the same part.
- [x] Specs: the random-span spec's "wholly hidden" note (§ The bar), as built, citing this task; the layers spec's status line (§ 4 built).
- [x] QA plan: the control cases in the Stacks section, written against the configured QA lanes, on events already on the script where adding isn't what's tested.
- [x] Gates (format, lint, prettier check, build, the full Vue suite) and the per-commit review.
- [x] Headless probe: hover the 8 s stack, press ▲, read the lane's layer order and the control's label; no console errors. It grew to 19 checks against the dev server and the API on a scratchpad copy of the QA DB, with points at 8.0 and 8.5 s added on Right Pan: the hover and its place, ▲ twice, a click and a middle drag on the label, presses on ▲ let go on the lane below, on empty lane and on ▼ (no dialog), a plain lane click after them (the dialog opens), a Ctrl+wheel at the zoom limit on ▲, hiding over empty lane and the channel list, a wheel zoom out and back under a still pointer, and a vertical scroll that brings Right Pan under a still pointer. The first run found the footprint grace; later ones checked the review's C1 and I1 fixes, each mutant caught.
  - Review findings, deferred as Minor: a window resize doesn't place a shown control again until the pointer reaches another stretch (M8; since the vertical clamp, a lowered control can also be left mid-lane, and off whole pixels, after a resize scrolls the rows back; a `layerControl.hide()` in the view's resize handler would fix both); the control is absent for one frame on each wheel step that moves the lanes. (M6, the layers callback throwing out of an edit, and M10, `showAt`'s silent no-row branch, were fixed in the pre-push round below; M7, the control's border landing on half pixels, after it.)
- [x] Pre-push review (`/pr-review-toolkit:review-pr`, five agents on `develop...HEAD`). Nothing Critical in the code; fixed:
  - The tests' Critical: the hold's window listeners must be capture listeners (one added during the press's own `pointerdown`, bubbling to window, would let it go at once), and no spec showed it. A spec now dispatches the DOM events as a browser does. Also pinned: the release letting go (the let-go assertions came only after the next press, which lets go by itself), destroy taking the listeners away, the left end of `layerControlX`'s visible part, and `isDraggingEventBox` for a left press on a bar.
  - One guard (`guardLayerControl`) on every way into the control: the layers callback (it runs inside adds, edits, drags and zooms), ▲ and ▼ (inside Pixi's dispatch), the hover and the wheel's re-hover (a throw in a ticker callback stops rendering). A throw is logged and hides the control. `showAt` throws for a channel with no row, so that lands in the guard instead of hiding the drawing while the composable thinks it shows. Contract specs pin the guard, the walk's three branches (losing the control's branch would let ▼ over a chain's next overlap move the control) and the rows' `pointerleave`.
  - The hold's listeners stay until its let-go runs, so a press that comes before that task (input can beat a timer under load) still lets go and its click is the lane's.
  - A pointer leaving the canvas cancels a waiting re-hover.
  - Docs: QA cases 48, 49 (a new ▼ step, and the way to ▲ over a chain), 52 (a pan can't cross the overlap sideways; start off the boxes), 53 and 54 (two checks that couldn't fail), the bullets, the spec's As built line, and the comments on `isBusy`, `layersChanged`, `heldPress`, the label callback's NaN call, and the layers callback's exceptions.
  - Left for Jeff, and decided below: a row scrolled partly under the timeline header hid the control with the top of its lane.
  - For the Backlog (already there before T-030): a right press on a point box starts a drag (any button does) whose release the browser's menu can take, leaving the box following the pointer until the next click; and the view's window `mouseup` listener is added as a new arrow, so its removal on unmount removes nothing.
- [x] Jeff, 2026-12-07, after the pre-push review: keep the control in view vertically as well, and off half pixels (spec § 4's As built line).
  - Where its row's top is under the timeline header, `PixiLayerControl.showIn` puts it 2 px below the header (`lanesTop`, the view's `ADD_CHANNEL_BUTTON_HEIGHT`), but no lower than 74 px down its 96 px row: it is the row's child, and below the row the next row would cover it. Only the top matters: the horizontal scrollbar is at the canvas top, and a row whose top shows already has the control as high as it can go.
  - It snaps its place on the canvas to whole device pixels (the renderer's resolution), since the rows scroll by fractions of a pixel. Its border is now inside its edge, so a 1 px line fills one pixel row, and its texts use `roundPixels`, since centring them lands between pixels.
  - Specs (TDD, the real class): five row positions, from well below the header to all but 6 px under it; the landing spot below it; whole pixels at 1× and device pixels at 2×; the border and the texts. Seven mutants caught. A contract spec pins what the view passes (two mutants caught). The probe, on a re-seeded QA copy (the old one was lost to a reboot), checks it at 1× and 2× in a real browser (26 checks pass).
  - Review (per-commit): nothing Critical or Important in the code; QA case 51's steps couldn't reach the row-bottom resting place (fixed: scroll by a row, drag the thumb in small steps). Minor, noted: at a fractional pixel ratio (125%, 150%) the snap can put the right-clamped control up to half a device pixel under the vertical scrollbar.
- [ ] By hand with Jeff: the control QA cases; after raising and dragging, save and reload (times unchanged, the default order back, no 400).
