# T-030: Bring a hidden event to the top with ▲▼

<!-- File: .docs/tasks/T-030-layer-control.md. Branch: feature/T-030-layer-control. PR title: "T-030: Bring a hidden event to the top with ▲▼". -->

## Context

- **Spec:** `.docs/specs/20261205-1419-timeline-event-layers-design.md` § 4 (the ▲▼ control), approved by Jeff 2026-12-05. Mockup: the "Stacked events: cue options" canvas, its OverlapStripe and "What ▲ does" boards.
- **Project:** PLAN.md § Timeline event layers. The last of three tasks. Needs T-029: its stretches, the layer order and `raiseEventBox`.
- **Why:** after T-029, a lane shows where boxes overlap and keeps an order, but a box under another can't be reached. Jeff (2026-12-05): "Provide buttons (up arrow/down arrow) to cycle the event layers so you can bring events to the 'surface' and interact with them."
- **Jeff's calls:**
  - the control sits on the stack (option A);
  - hovering anywhere over an overlap shows it, over the boxes as well as the stripe;
  - it acts on the boxes under the pointer, never a whole chain. (Replaced by Jeff, 2026-12-08, during the QA walk: it acts on every box on the stripe under the pointer, one control for each stripe. See the checklist.)
- **My calls in the spec:**
  - one control for each stretch where the same boxes are under the pointer (replaced by Jeff's call, 2026-12-08: one for each stripe);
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
// (Since 2026-12-08 it is handed a group's stripe, and the parameter is named `stripe`.)
export function layerControlX(stretch: LaneStripe, controlWidth: number, visible: LaneStripe): number;
```

- `layerPosition` and `cycleLayer` ignore any id in `layerOrder` that isn't in `timeOrderIds`.
- Both throw if no id in `timeOrderIds` is in `layerOrder`. That is a caller bug, and `useLayerControl` re-reads the stretch (the group, since 2026-12-08) first.

### `astros_vue/src/composables/useLayerControl.ts` (TDD, with fakes): the hover and the cycling, with no Pixi in it

```ts
export interface LayerControlView {
  readonly width: number;
  showAt(channelId: string, x: number, n: number, m: number): void; // x: left, in row px (named `left` since the second pre-push review)
  hide(): void;
}
export function useLayerControl(deps: {
  laneStretches: (channelId: string) => readonly OverlapStretch[]; // laneGroups: … OverlapGroup[] since 2026-12-08
  laneLayerOrder: (channelId: string) => readonly string[];
  raiseEventBox: (channelId: string, eventId: string) => void;
  visibleLaneRange: () => LaneStripe; // the lanes' visible x range, in row px
  isBusy: () => boolean; // a box drag or a timeline pan in progress
  view: LayerControlView;
}): {
  pointerOverLane(channelId: string, x: number): void;
  pointerOverControl(): void; // dropped in the second pre-push review: a no-op (see below); back for PR #156: it hides while busy
  pointerLeftLane(channelId: string): void;
  layersChanged(channelId: string): void;
  cycle(direction: 'up' | 'down'): void;
  hide(): void;
};
```

Since 2026-12-08 (Jeff, during the QA walk), the control's "stretch" in the bullets below is the group under the pointer, one for each stripe (`OverlapGroup`, `groupAt`, `sameGroup`); see the checklist.

- **`pointerOverLane`:**
  - if `isBusy()`, it hides;
  - otherwise it finds `stretchAt(laneStretches(channelId), x)` (`groupAt(laneGroups(channelId), x)` since 2026-12-08) and hides when there is none;
  - when that is the stretch already shown (same lane, `left`, `right` and ids), it does nothing;
  - otherwise it calls `showAt` with `layerControlX(…)`, *n* from `layerPosition` and *m* = `ids.length`.
  - It remembers the lane and x.
- **`pointerOverControl`** keeps the shown stretch: the pointer is on the control, even past the stretch's ends. (Back since PR #156's review: it hides while a drag or a pan is in progress; see the checklist. As built before that: it did nothing, so the second pre-push review dropped it. The view's walk stops at the control, and the composable keeps the shown stretch until a lane or a leave says otherwise.)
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
  showIn(row: Container, x: number, n: number, m: number): void; // `left` since the second pre-push review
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
  - reaching the `PixiLayerControl` calls `pointerOverControl()` (as built: stops there; since PR #156's review it calls it again, to hide while busy);
  - reaching a `PixiChannelEventRow` calls `pointerOverLane(row.channelId, row.toLocal(event.global).x)`;
  - reaching neither calls `hide()`.
- **Each row's `pointerleave`** calls `pointerLeftLane(channelId)`. This covers moves to the empty canvas and off it, where no `pointermove` arrives. (As built: off the canvas one does arrive. Pixi listens for moves on the whole page and hit-tests them, and the rows run past the canvas's edges and under dialogs. So the walk hides when the element under the pointer isn't the canvas, and the `pointerleave` of the canvas's box (the scripter's container, which the canvas fills) hides the control too.)
- **`useEventBoxes` calls `layersChanged(channelId)`** at the end of `refreshLaneLayers` and after `raiseEventBox`, through a callback option. (T-029: the end of `refreshLaneLayers` is reached on every call, a skipped redraw included, since a delete can change a stretch's ids and not its stripe. A drag's raise goes through the internal `raiseBox`, and the same move's refresh follows it, unless the raise or that move throws.)
- **Hide before any row is destroyed or rebuilt:** a channel's removal, and any path that recreates rows. The control must never be a child of a destroyed row.
- **The random-span spec:** finish the accepted note in § The bar ("a bar under 56 px (40 px before T-028) can be wholly hidden by a point box…"). T-029 rewrote its order and stripe as built and left the ▲▼ control marked for this task; rewrite that part as built, citing this task.
- **QA:** `.docs/qa/random-span-events.md`'s Stacks section gains the control cases:
  - **The mockup's case:** hover the 8 s stack (points at 8.0 and 8.5 s) → "▲ 2 of 2 ▼" over the overlap.
    - ▲ → the 8.0 s point on top, "1 of 2". ▲ again → back, "2 of 2".
    - A press on the control opens no dialog, adds no event and starts no drag; a middle press doesn't pan.
  - **A point on a span's end:** hover → ▲ → the bar on top. Drag its end handle: the span resizes.
  - **The farthest zoom, a chain A–B–C** with a gap between its A–B and B–C stripes: over the A–B stripe, "of 2" cycles A and B. Move to B–C: the control moves and cycles B and C. (Since 2026-12-08, a chain whose overlaps run together is one group: QA case 49, steps 9–10.)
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
- after x 275, `pointerOverControl()` keeps the A–B stretch shown and calls nothing on the view (dropped with the no-op; back since PR #156's review, where it also hides while busy); a later `pointerOverLane` at x 300 (no stretch there: the pointer left the control for the lane) hides it;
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
  - Re-hover after a wheel zoom or scroll, at the pointer's latest position (my call). The task says `layersChanged` covers a zoom under a still pointer, but the remembered x is in row px: a zoom moves the lane under the pointer, so that x goes stale. The view hides the control, then hit-tests the pointer's latest position (Pixi's own, since the second pre-push review) and walks up from the target, as a `pointermove` would. The hit test waits for the next render (a ticker callback at UTILITY, after the app's render at LOW): Pixi's hit test reads transforms a render updates, and a vertical scroll moves the rows in a watcher. Done at once, a scroll left the control on the lane the pointer had been over (the review's I1; the probe's scroll step fails that way, and with the callback before the render). It runs only when the wheel moved something, so a Ctrl+wheel at the zoom limit with the pointer on ▲ past a narrow overlap keeps the control (it had hidden it, and the next click landed on the lane). Pixi's `EventsTicker` replays a still pointer's move only over `dynamic` objects, and the scene is `static`.
  - A press on the control is the control's wherever it is let go (the review's C1). Pixi sends a release's tap to the nearest container holding both the press and the release, and the control was `passive`, so a press on ▲ let go on ▼, or on the lane below, tapped the row and opened the add dialog. Now the control container takes every press and stops its tap. It also holds the press (`ownsPress`) from its `pointerdown` until a task after the browser's `pointerup` or `pointercancel`, through window listeners (Pixi's own window listener is registered first and runs first; the task's delay keeps either order safe). The re-review's N1: a right press opens the browser's menu on Linux, which takes the release, so the page never sees it and the hold swallowed the next lane click. The next press anywhere now lets go at once, in a window listener that runs before Pixi's canvas listener. The view's row add path skips a tap while the control holds the press. That covers a press let go off the control too, even after it hid (Pixi then cuts the press path at the row). The "Every press on the control stops there" requirement held only for presses let go on the same part.
- [x] Specs: the random-span spec's "wholly hidden" note (§ The bar), as built, citing this task; the layers spec's status line (§ 4 built).
- [x] QA plan: the control cases in the Stacks section, written against the configured QA lanes, on events already on the script where adding isn't what's tested.
- [x] Gates (format, lint, prettier check, build, the full Vue suite) and the per-commit review.
- [x] Headless probe: hover the 8 s stack, press ▲, read the lane's layer order and the control's label; no console errors. It grew to 19 checks against the dev server and the API on a scratchpad copy of the QA DB, with points at 8.0 and 8.5 s added on Right Pan: the hover and its place, ▲ twice, a click and a middle drag on the label, presses on ▲ let go on the lane below, on empty lane and on ▼ (no dialog), a plain lane click after them (the dialog opens), a Ctrl+wheel at the zoom limit on ▲, hiding over empty lane and the channel list, a wheel zoom out and back under a still pointer, and a vertical scroll that brings Right Pan under a still pointer. The first run found the footprint grace; later ones checked the review's C1 and I1 fixes, each mutant caught.
  - Review findings, deferred as Minor: the control is absent for one frame on each wheel step that moves the lanes. (M6, the layers callback throwing out of an edit, and M10, `showAt`'s silent no-row branch, were fixed in the pre-push round below; M7, the control's border landing on half pixels, after it; and M8, a resize leaving a shown control where it was, after that.)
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
- [x] Jeff, 2026-12-07: handle a resize (M8). The view's `handleResize` hides the control first: a resize can clamp the scroll, moving the rows under it (and, since the vertical clamp, leave a lowered control mid-lane), and changes the visible lanes it was placed in. The next move over an overlap places it again. A contract spec pins it (written first, seen failing); the probe resizes the page under a shown control; QA case 52 closes the docked developer tools, and opens them again, with the pointer resting on the overlap. Reviewed in the second pre-push run below.
- [x] Second pre-push review (`/pr-review-toolkit:review-pr`, five agents on `git diff develop`: the branch, the clamp, the snap and the resize). Nothing Critical; fixed:
  - **The code reviewer's I1: the control showed off the canvas.** Pixi listens for `pointermove` on the whole page and hit-tests it, and the rows run past the canvas's edges (they are the timeline's width, unmasked) and lie under the page's dialogs. A pointer beside the canvas, or on the add dialog, could show the control on a lane hidden there. The walk now hides when the element under the pointer isn't the canvas. The `pointerleave` of the canvas's box hides the control too, not only cancelling a waiting re-hover. Mutants: the canvas check taken out; the leave only cancelling. The probe now checks both places in a real browser, over the add dialog and in the page's margin past the canvas's right edge, with Right Pan's 300 s overlap scrolled there; with the canvas check taken out, both fail (31 checks pass).
  - **A stranded re-hover:** the re-hover kept the client position of the wheel or of the last move over the lanes. A move onto empty canvas updated neither, so it hit-tested where the pointer had been. It now reads Pixi's latest pointer, which every move on the page updates, with the element under it.
  - Each throw in the guard is logged once, with the lane or the button in its text. A failure that repeats on every move would flood the console.
  - A zoom hides the control, once the zoom is sure to happen; the remembered x is in row px. The composable throws when the control's place isn't a number, rather than draw nothing and count as shown. The control refuses to show once destroyed. A translation that shows *n* twice gets the real *n* in both places, not "NaN".
  - The unmount removals read `pixiContainer.value`, which Vue has already cleared: the canvas box's `pointerleave` is now removed through a kept element. The `wheel` removal is the same, and older, so it went in the Backlog with the `mouseup` item.
  - Names and docs: `showAt` / `showIn`'s `x` is `left`; the no-op `pointerOverControl` is gone (the walk stops at the control); `pixelRatio`, `onUp` / `onDown` and `onLayersChanged` ("must not throw") say what they are.
  - **Tests:** Pixi's real hit test on the control (▲, ▼, the label, the margins, past it), with a render's transforms; each let-go aborting the press's window listeners; `sameStretch`'s extent and ids (a stretch of the same boxes elsewhere on the lane; new boxes at the same place). The contract spec now takes line comments out before matching, so code commented out doesn't count. It also pins `isBusy`'s four terms, the `pointermove` feeding the walk, the re-hover's call sites, its order (UTILITY, after the render) and its pointer, the zoom hide, the canvas leave and its removal, and `showAt`'s throw. Mutants: 18 on the view, 5 on the control and the composable, each caught.
  - **Docs:** QA cases 47 (close the menu with Esc), 48 (an end drag under 30 px, so case 54 keeps the overlap), 49, 51 (the thumb drag as a Pass line, and the page-load and window-size conditions for sharpness), 52 (the channel list and the ruler from overlaps beside them, the scrollbar's edge, a dialog over the lanes, the docked developer tools closed and reopened) and 53 (a window height range); the bullets; the spec's As built line.
  - Review (per-commit) of the fix pass: nothing Critical. Its two Important items, fixed: QA case 52's step past the scrollbar couldn't fail (a 30 px overlap, half past the lane's edge, has none of it past the canvas; now at the 30 s ruler, with a 10–20 px sliver showing); and the re-hover's flag was unpinned (its set, its clear in the callback and the leave's cancel each survived a mutant: now pinned, each caught, with the guard's dedupe key). Its minors, done: a guard that fails the contract spec if the view's source ever has a `//` in a string or a block comment; the four ways a press lets go each checked for taking its listeners away; ▼'s height in the hit test; Infinity beside NaN for the control's place; comments on Pixi's `EventsTicker` replay (it would read as off the canvas, if a `dynamic` object is ever added), on the `?.` before `nativeEvent`, and on the leave's cancel (Pixi's pointer after a fast exit can be the canvas's own leave); and wording ("the canvas's box"; the spec's zoom parenthetical; the Backlog heading).
  - For the Backlog: the canvas is stretched when the scripter is a fraction of a pixel in size; the `wheel` listener's removal (with the `mouseup` one); the control's frame-long absence on each wheel step and the half device pixel at a fractional scale (both Minor, from earlier rounds); `raiseEventBox` saying nothing for an unknown id.
- [x] Jeff, 2026-12-08, during the QA walk: one control for each stripe, over every box on it (spec § 4). Zoomed out, QA gpio's first four events make one stripe whose stretches hold 2 or 3 boxes, and the control read "of 3" and "of 2" by turns along it. Jeff picked one group for each stripe over one for every box linked by overlaps (where a gap between stripes wouldn't split a group).
  - `laneLayers.ts`: `OverlapGroup`, `overlapGroups(boxes)` (the stretches joined as `overlapStripes` joins them, with every box in them, in time order, ties as given) and `groupAt`; `stretchAt` and `groupAt` share one binary search. `useEventBoxes` hands them out with `laneGroups`; `useLayerControl` takes `laneGroups` in place of `laneStretches`. T-029's interfaces are unchanged (the Contract); `stretchAt` and `laneStretches` stay for it and its tests, with no reader in the view now.
  - Tests first, seen failing: the helpers (QA gpio's cluster, a chain with a gap, a group put in time order where a bar first appears after a later point, a tie across stretches, the extents equal to the stripes, a thousand touching boxes, `groupAt`), `laneGroups` (worked out again on a remove and a zoom, replaced and not changed, up to date when the layers callback runs), the composable on a group whose stretches hold different boxes ("3 of 3" over a chain joined into one stripe, and "3 of 4" over QA gpio's cluster, whose first and last boxes never overlap; ▲ reaching a box not under the pointer), and a contract pin that the view hands the control the groups. Ten mutants, each caught.
  - Probe: 35 checks. New: at the farthest zoom, along QA gpio's stripe the control stays put reading "3 of 4", and ▲ goes round all four in time order.
  - QA: the Stacks intro, case 49 (retitled, with QA gpio's cluster added), case 53, the control cases' fail list and the tests summary.
  - Pre-push review (five agents, `git diff develop`): nothing Critical. Important, for Jeff: on a busy lane zoomed far out one stripe can run across the lane ("60 of 60" for keyframes every 2 s at the 30 s ruler; up to 26 presses of ▲ to reach the box under the pointer; ▼ raising a box scrolled out of view). Jeff kept the rule as is: zoomed out is for an overview (spec § 4; a Backlog note to revisit after real use). Important, fixed: the groups weren't checked on a refresh that leaves the stripe the same (a test now adds and removes a third point at 8 s); the random-span spec still stated the old rule; QA case 53 asked for counts a tester can't make at the farthest zoom (now: a nudge of the mouse leaves the control as it is).
  - Its minors, done: the groups are worked out on the first read after a refresh, from the boxes that refresh found, so a drag move sorts the ends only once, as before the change, and any throw comes inside the control's guard; `overlapGroups` builds each group from the stripe `overlapStripes` draws, so its extent is the stripe by construction, and throws for a lane holding one id twice; `OverlapGroup` is readonly and branded, so handing the control the stretches is a type error (checked: the type check fails with the view mutated to do it); ▲/▼ read the lane again after the raise, not the group from before it; the view throws for the visible lanes with no app (the guard logs it, where a zero-width canvas placed the control silently) and reads the renderer inside the re-hover's guard; `layerControlX`'s parameter is `stripe`; three fixtures that couldn't happen replaced; the x the control remembers tested (at a change, and after ▲); the names and comments that said stretch or "a gap in the stripe". Fifteen mutants, each caught; the brand checked by the type check.
  - PLAN.md Backlog: the two items this branch's earlier review added folded into the older T-024 entries they repeated; the dense-load entry updated.
  - Review (per-commit) of the change and its fix pass: nothing Critical or Important. Its minors, done: QA case 49's last step sent the tester straight up to ▼ (the control sits at the lane's left edge), now left along the control to ▲; a third fixture that couldn't happen (both chain boxes moved between two callbacks; now B alone dragged); the remembered x named as the pointer's last x over the group; comment wording.
- [x] By hand with Jeff: the control QA cases; after raising and dragging, save and reload (times unchanged, the default order back, no 400).
  - 2026-12-08, on the dev server with the built API on the `/tmp/astros-span-upgrade` copy (no uploads): cases 47–54 pass (Jeff). Partway through, Jeff changed the rule to one control for each stripe (the entry above); cases 49, 53 and 54 were walked as rewritten for it. Every API response after the change was a 200, the save included.
  - The walk ran from a web page generated from the QA plan (a claude.ai artifact), which Jeff asked for from now on for every QA walk.
- [x] PR #156 review (Copilot, 2026-12-08): the walk kept the control when the pointer reached it without asking whether a drag or a pan was in progress. A box press counts as a drag from the press (`isDraggingEventBox`), so a move over the lane already hid the control; but a press just below it whose first move landed on it kept it, and let go there before the sideways threshold (no drag past it, so `hasEventBoxDragged` stays false), the press's tap went to the row, the nearest container holding both ends, which opened the add dialog (`ownsPress` covers only presses that began on the control). `pointerOverControl` is back: it hides while busy, and the walk calls it. Hidden, the control leaves its row, so a release over the box lands on it (boxes start 5 px down the row; the control covers 2–22 px), an ordinary click on it.
  - Tests first, seen failing: the composable hides on the control while busy and forgets the group (a later change on the lane doesn't bring it back), and keeps it, drawing nothing, while not busy; the contract pins the walk's call. Four mutants, each caught (never hiding, always hiding, the walk not calling, hiding the view without forgetting the group).
  - Per-commit review: nothing Critical. Its Important: my first account of the trigger ("moved straight up onto it") was wrong, since a move over the lane first already hides the control, so the QA step I had added passed with or without the fix; dropped, and the trigger corrected in the code, the test, the spec and here. A hand can't make the first move land on the control reliably: the unit and contract tests cover it. A probe step that does it (a press at row y 24, one move to y 12) was not run: Jeff's dev server and API were up on the QA copy, which the probe must not seed, and a separate dev server on other ports was refused by the permission check.
  - Docs: the spec's As built line, the tests summary. For the Backlog (pre-existing): a point box pressed and let go above its top or below it, with no sideways move, taps the row, which adds an event.
