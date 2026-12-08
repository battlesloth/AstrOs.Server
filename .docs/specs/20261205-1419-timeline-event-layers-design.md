# Timeline event layers and span handles — design

Status: approved by Jeff (2026-12-05). Mockup: the "Stacked events: cue options" canvas (claude.ai artifact `FXKK2oDc7582oqioAEDq98`), option C picked.

Amends `.docs/specs/20261022-0748-random-span-events-design.md` § The bar (the 40 px minimum) and § Interaction (the 8 px edge zones, and "a widened bar is body-drag only"). Those lines were marked there as to be superseded in T-028 to T-030. § 1 is built (T-028), § 2 and § 3 (T-029), and § 4, the ▲▼ control (T-030); the random-span spec states them as built.

## Why

An event you can't see or grab can't be edited. The scripter timeline hides events in two ways today:

- **A point box covers a span's edge.** A point box is 60 px wide, centred on its time, and drawn over bars (T-023). A point on a span's end, which is the spec's own way to set the state after a random stretch, covers the bar's end handle. A press there grabs the point, which can't move into the span, so nothing moves (found in the T-024 review, 2026-12-05). A point one step before a span covers its start handle the same way.
- **Points hide points.** A point box covers 1 s of timeline at the closest zoom and 24 s at the farthest, so zoomed out, nearby points stack all the time. Two points at the same time (allowed: points never block points) hide one of them completely, with no sign that it's there.

A short span's bar also can't be resized by dragging: since T-024, a bar drawn wider than its span (the greyed-out tail) only moves.

Jeff's direction (2026-12-05): "The spans should have handles at all sizes and the drag should increase the spans duration. When spans overlap points, or points overlap points, provide a visual cue that there is something hidden. Provide buttons (up arrow/down arrow) to cycle the event layers so you can bring events to the 'surface' and interact with them. … We should keep everything on one 'layer' ideally until we add overlaps. Then it should layer intelligently."

## Goals

1. Every bar can be resized from either end at every zoom, whatever its length on screen.
2. Wherever boxes on a lane overlap, the lane shows it without hovering.
3. Any event hidden under another can be brought to the top and then clicked or dragged.

## Non-goals

- Narrower point boxes when zoomed out. They would remove most stacks before any layering is needed, but they change every point's look; revisit if zoomed-out lanes are still too busy.
- Saving the layer order in the script, the API or the firmware. It is a view of the timeline only.
- Keyboard or screen-reader access to the layers. The timeline is drawn in Pixi, and none of its controls are keyboard-reachable today.
- Changes to the overlap rules: spans still never overlap in time, and points still never sit inside a span or on its start.
- Multi-select, or dragging several events at once.

## Anti-goals (a failure even if it works)

- A cue that only shows on hover. Jeff: "there needs to be an obvious cue that doesn't require hover that there are layers."
- ▲▼ that reshuffle a whole lane, or several boxes, at once: each press raises one box. (Since 2026-12-08 the control's group is a whole stripe, so a chain whose overlaps run together is reached box by box; § 4.)
- A press on ▲ or ▼ that also opens a dialog, adds an event or starts a drag.
- A visible stall when zooming or dragging on a busy lane at the farthest zoom.

## Constraints

- PixiJS 8 timeline. Vue refs holding Pixi objects are `shallowRef` (a deep proxy breaks Pixi's identity checks).
- Zoom: 60 px per second at the closest level, 2.5 px per second at the farthest (12 levels). Timeline 0–600 s, scrolling `TIMELINE_END_OVERSCROLL` past its end, which is `SPAN_MIN_WIDTH + 1 + VERTICAL_SCROLL_BAR_WIDTH` and so follows the new minimum.
- Point box: 60 px wide, the row's height less 10 px, centred on its time (`PixiChannelEvent`). Bar: `PixiSpanEvent`, laid out by `spanBarLayout.ts` (icon zone 40 px; a divider from 48 px; the summary from 80 px, before this design).
- Drags (T-024, `useEventBoxes.ts`): nothing moves until the pointer is past 2 px; every move is judged from the press; the release is judged as one last move; the clamps are T-021's `spanRules.ts`. Before T-029 a lane ordered its boxes only by the order they were added: bars went in under the first point (the old `addToRow`).
- User-facing text goes through vue-i18n (`enUS.json` is the source); Pixi text gets it through the app's `t`, as the bar's summary does.
- Tests: pure logic is written test-first. Pixi drawing is checked by hand and with the headless probe (the project's TDD exception for Pixi rendering).

## Approaches

- **A. All in Pixi — picked (Jeff, 2026-12-05).** A pure helper, like `spanRules.ts`, works out for one lane at the current zoom where boxes overlap and which boxes sit under a given x. The lane draws its boxes in its own order. The stripes are a thin overlay on the lane, and the ▲▼ control is a small Pixi control, like the zoom buttons. The helper gets unit tests; the drawing is checked by hand.
- **B. Pixi, with the ▲▼ control in HTML.** Real buttons and the app's styling, but the control must stay pinned over a canvas that scrolls and zooms. Moving the pointer from the lane onto the control also leaves the canvas, which fights the "under the pointer" rule. Not picked.
- **Dropped: narrower point boxes** (see Non-goals).

## The design

### 1. Handles at every size (Jeff)

- **Every bar has a handle inside each end**: an 8 px strip, the bar's full height, with a grip mark, as in the mockup. The bar's icons, servo band, divider and summary sit between the two handles, so they move in by 8 px.
- **The minimum bar width becomes 56 px** (handle, 40 px icon zone, handle), up from 40 px (Jeff: "increase the minimum bar size"). 56 px is 0.9 s at the closest zoom and 22 s at the farthest. A span shorter than that on screen is drawn 56 px wide with the greyed-out tail past its true end, as today, and the timeline's overscroll grows with the minimum.
- **Both handles work at every size**, the widened bar's included (Jeff). This replaces T-024's "a widened bar is body-drag only". Everything between the handles, the greyed-out tail included, is the body: a press there moves the whole span, as now.
- **A widened bar's end handle sits at the drawn end**, past the true end. Dragging it, the span's end jumps to the handle and then follows the pointer (Jeff, option A): it goes where the pointer is, clamped as every edge drag is (by `clampSpanEdge`: the next event, the span's minimum length, 600 s). The jump happens with the first move past 2 px, so a click still changes nothing.
- **Every other edge drag is unchanged**: it moves the edge by the distance dragged, from the press. That includes a widened bar's start handle, whose drawn place is its true start.
- The cursor shows `ew-resize` over a handle and `grab` over the body, at every size.

### 2. Stacks and the stripe (Jeff: option C)

- **Two boxes on a lane overlap** when their drawn extents share more than 0 px at the current zoom (as built, edges compared to 1/1024 px, past floating-point rounding: T-029). A point box's extent is its 60 px box; a bar's is its drawn width, the greyed-out tail included. Boxes that only touch, such as two spans where one ends as the next begins, don't overlap.
- **Wherever boxes overlap, the lane shows an amber stripe along its top**, as wide as the overlap, always, without hovering. Overlapping stretches that run together show as one stripe.
- The stripes are worked out again whenever a box's drawn extent changes: on a zoom, during a drag, and when an event is added, edited or removed.

### 3. The order on a lane

- **Everything is on one layer until boxes overlap** (Jeff). Only inside an overlap does an order show.
- **The default order (my call, from "layer intelligently"):** a point above a bar, since the bar stays mostly visible around it; among points, the later one on top; among bars (a widened bar's tail over the next bar), the later one on top, so the next bar's start handle shows.
- **An event you work on comes to the top** (my call): one brought up with ▲▼, one you drag (while dragging and after), and one you add or edit in its dialog. It stays above everything it overlaps until another event is brought above it, or the page reloads.
- **The order is not saved** (my call): it is a view of the timeline, kept while the scripter is open. A zoom keeps it; a reload goes back to the default. Saving it would add a field to every event that the API and the firmware don't need.
- A click or a drag reaches the box on top under the pointer, as Pixi's hit testing already does.

### 4. The ▲▼ control (Jeff: option A, on the stack; one stripe, one group)

- **When the pointer is anywhere over an overlap on a lane**, over the stacked boxes as well as the stripe, a small control appears at the lane's top, centred on that overlap's stripe: ▲, "*n* of *m*", ▼ (Jeff, 2026-12-05).
- **The control covers the top of the stacked boxes while it shows** (about 20 px). A press on it reaches the control, not the box under it; the boxes still click and drag from anywhere below it, their handles included. Zoomed far out, where nearly every box on a busy lane overlaps another, the control shows almost wherever the pointer is on that lane; accepted (Jeff, picking this over a hover target on the stripe alone).
- **It acts on every box on the stripe under the pointer** (Jeff, 2026-12-08, during T-030's QA walk): each box in any of the stripe's stretches. This replaces his 2026-12-05 rule, the boxes under the pointer and never a whole chain: zoomed out, one blob of boxes (the QA script's first four events on QA gpio) read "of 3" and "of 2" by turns along a single stripe. A chain whose overlaps run together (A–B, then A–B–C, then B–C) is now one group. Where a gap splits the overlaps into two stripes, each is its own group, and a box over the gap is in both: Jeff picked this over joining every box linked by overlaps, so what the control covers is what the stripe shows.
- **One control for each stripe** (since 2026-12-08; it was one for each stretch). It is centred on the stripe, stays put while the pointer moves along it, and moves when the pointer crosses a gap into the next stripe. While the pointer is on the control itself, it keeps the boxes it opened with, even where the control reaches past its stripe (a narrow overlap, such as a widened bar's tail a few px over the next box, is narrower than the control).
- ***m*** is how many boxes are on the stripe; ***n*** is the place, counted in time order (by start time; points at the same time in a stable order), of the one highest in the lane's order. No box need be on top along the whole stripe, so *n* names the group's box most recently brought to the top (§ 3), or before any, the one the default order puts highest.
- **A busy lane zoomed far out can be one long stripe** (keyframes every 2 s at the 30 s ruler run together across the lane): *m* is then large, ▲ may take many presses to reach the box under the pointer, and a press can raise a box scrolled out of view. Accepted (Jeff, 2026-12-08, after the T-030 review measured it): zoomed out is for an overview, and stripes are short once zoomed in. To revisit after real use (PLAN.md Backlog).
- **▲ brings up the next one in time order, ▼ the previous one**, wrapping at either end (my call). The one brought up comes to the top as in § 3.
- **A press on ▲ or ▼ only changes the order**: it starts no drag, opens no dialog and adds no event, on any button. The control hides while a drag or a timeline pan is in progress, and when the pointer leaves the overlap.
- The control stays inside the visible lane when the overlap is near the lane's left or right edge, or partly scrolled out of view.
- Its text comes from `enUS.json` (as built, `scripter_view.layer_position`: "{n} of {m}").
- As built (T-030): the control stays in view vertically too (Jeff, 2026-12-07): where its row's top is scrolled under the timeline header it goes 2 px below the header, but no lower than its row's bottom allows (the next row would cover it). It lands on whole device pixels, so on a 1× or 2× screen at 100% zoom (as when the scripter opened) its border and text are sharp wherever the lanes are scrolled, as long as the scripter is a whole number of pixels in size (a fractional size stretches the whole canvas; PLAN.md Backlog). The lane directly under the control also keeps it, so the way from a narrow overlap up to ▲ or ▼ doesn't hide it (a stripe under the pointer there still takes over). It also hides while a scrollbar thumb is dragged and on a resize of the scripter (the next move over an overlap places it again), on a zoom (a wheel zoom places it again, as below), and whenever the pointer isn't over the canvas itself: Pixi hit-tests moves anywhere on the page, and the lanes run on past the canvas's edges and under a dialog. During a drag or a pan it hides with the pointer on the control too: a box press counts as a drag from the press, and one whose first move lands on the control kept it, and let go there, the press's tap went to the row, which adds an event (PR #156's review). After a wheel zoom or scroll that moves the lanes under a still pointer, the control hides and is placed again from the pointer's latest position once the lanes are drawn where they went; a wheel at a zoom or scroll limit leaves it as it is. A failure in the control is logged and hides it, and never stops an edit, a drag or the rendering. A press on the control is the control's wherever it is let go: Pixi sends the release's tap to the nearest container holding both ends, the row when it is let go on its lane, and the row adds no event for it.

### 5. Superseded rules

The random-span spec is marked at each of these (2026-12-05), and the lines are rewritten as each task lands:

- § The bar: the 40 px minimum becomes 56 px; the accepted note "a bar under 40 px can be wholly hidden by a point box near its start (point boxes draw on top)" is replaced by the order in § 3 and the stripe.
- § Interaction: "Edge hit zones are about 8 px" becomes the handles in § 1; "a widened bar … is body-drag only" is withdrawn.
- T-024's notes against the Contract ("Covered edges: open, to be redesigned") point here.

## Proposed tasks

Sequencing (my proposal): T-024 finishes and merges as it stands, then this project, after T-025 and T-027.

1. **T-028 — Handles at every size.** The handles drawn inside each end, the bar's contents between them, `SPAN_MIN_WIDTH` 56, `spanDragMode` on the drawn width with handles at every size, and a widened bar's end drag starting from its drawn end. Amends T-023's and T-024's rules. Independent of the other two.
2. **T-029 — Stacks and stripes.** The pure overlap helper (TDD): a lane's boxes at the current zoom in, the overlap stretches and the boxes under a given x out; the default order; the stripe overlay, kept up to date.
3. **T-030 — Bringing events up.** The ▲▼ control under the pointer, cycling, the "comes to the top" rule for raised, dragged, added and edited events, and the QA cases. Needs T-029. (Dragged, added and edited moved to T-029 in planning, 2026-12-05.)

## Left to the builder

- The exact look of the handles, the stripe and the control, within the mockup's (amber `#f59e0b` stripe 5 px tall; dark control with an amber border).
- Where the order is kept (in `useEventBoxes`, or on the row), and how it is applied in Pixi (child order, or `zIndex` with sortable children).
- How the stripes are recomputed cheaply on a busy lane (sort the extents once per change). As built: the stretches and stripes sort them once per change; the ▲▼ groups (T-030) are worked out from the same boxes only when the control next reads them, so a drag move pays for one sort.
- How the hover is tracked: the boxes take the pointer events, so the row (or the stage's pointer move) works out which overlap the pointer is in.
- Any grace period that keeps the control from flickering as the pointer moves between the boxes and the control.
