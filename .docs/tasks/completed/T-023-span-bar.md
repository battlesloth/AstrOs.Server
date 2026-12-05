# T-023: Draw a random span as a bar on the timeline

<!-- File: .docs/tasks/completed/T-023-span-bar.md. Branch: feature/T-023-span-bar. PR title: "T-023: Draw a random span as a bar on the timeline". -->

## Context

- **Spec:** `.docs/specs/20261022-0748-random-span-events-design.md`, § Scripter / The bar ("mockup option A", Jeff's pick) and the "clicking inside a span" rule under Interaction.
- **Project:** PLAN.md § Random span events, Phase B. Needs T-022 (spans can be created).
- **PixiJS rendering** is a CLAUDE.md TDD exception, so this is verified by hand. Logic that can be tested (width, the summary text) lives in pure functions with unit tests.

## Contract (pinned — do not change)

- **A new `PixiSpanEvent`** class in `astros_vue/src/pixiComponents/pixiSpanEvent.ts`.
  - It follows `PixiChannelEvent`'s pattern: it extends `Container`, and its `destroy()` is idempotent behind `isDestroyed`.
  - It is held in a `shallowRef` (memory: Pixi refs need `shallowRef`).
- **Size and position:**
  - the left edge is the span's start, with no centring;
  - the width is `(end − start) / 600 × TIMELINE_WIDTH`, recomputed on every zoom in the existing `updateEventBoxPositions` pass, but never less than 40 px, the icon zone's width. A bar drawn wider than its span is greyed out past the span's true end, with a dark line at the true end. (Amended 2026-12-04, Jeff, before the QA walk: a 0.4 s span was 1 px wide at the farthest zoom and couldn't be seen or clicked. The 40 px minimum means every bar shows its icons; the mark keeps the drawn width from misstating the timing.)
  - it has the same light box and dark border as other events.
- **Scroll range** (added 2026-12-04, Jeff, before the QA walk): the timeline scrolls 56 px past its end (the 40 px minimum, the bar's 1 px border and the 15 px vertical scrollbar), so a short span near 600 s, and a point box at 600 s, can be scrolled wholly into view. The rows and the ruler still end at 600 s. (The minimum width put a short span's extra width past the end of the scroll range: at the farthest zoom on a laptop-width canvas, its die couldn't be scrolled into view.)
- **Contents:**
  - a left icon zone with a new "random" glyph (an asset in `pixiComponents/assets/`) and the channel-type icon (servo, or the up/down arrows for GPIO);
  - summary text that truncates when the bar is narrow:
    - servo: "Random · every 0.4–2.0 s / pos 20–100% · move 15–60%";
    - GPIO: "Random · toggle every 0.05–0.40 s";
  - for servos, a shaded horizontal band showing the min–max position range.
- **The summary text** comes from a pure `spanSummary(event: ScriptEvent, t): string` in `astros_vue/src/utils/spanSummary.ts`, built from i18n strings.
- **Clicking the bar** opens that span's edit dialog (T-022). The bar consumes the tap, as event boxes do, so it never adds an event.
- **`useEventBoxes`** creates a `PixiSpanEvent` for an event with `endTime !== null` and a `PixiChannelEvent` otherwise. Every add, remove, rebuild and position path handles both.

## Task

- The class, the asset, the `useEventBoxes` and `AstrosPixiView.vue` wiring, and `spanSummary` with its spec (each kind, a blank max move, and digital Maestro).
- **QA:** `.docs/qa/random-span-events.md` gains the bar cases: rendering, zoom, narrow bars and click-to-edit.

## Acceptance criteria

- [x] **Bars:** each kind of span draws as a bar at the right place and width, at every zoom level, with its summary and, for servos, the band.
- [x] **Clicking a bar** opens its dialog and never adds an event.
- [x] **Teardown:** deleting the span or its channel, or reloading the script, removes the bar with no Pixi errors in the console (destroy is idempotent).
- [x] The `spanSummary` spec passes.
- [x] The QA cases are added.
- [x] **Scroll range** (amended 2026-12-04): with the horizontal scrollbar at its end, at every zoom, a short span ending at 600 s and a point at 600 s show whole, left of the vertical scrollbar.

## Out of scope

- Dragging and resizing (T-024).
- Any change to point-event boxes.

## Verification

- `cd astros_vue && npx vitest run`; `npm run format && npm run lint`; `npm run build`.
- **By hand in the scripter** (Chromium; a dev DB copy with spans of each kind):
  - zoom through every level;
  - click each bar;
  - delete a span;
  - delete a channel that has spans;
  - switch scripts;
  - with a short span ending at 600 s and a point at 600 s, drag the horizontal scrollbar to its end at each zoom, and again on a narrow window.

## Implementation checklist

- [x] `utils/spanSummary.ts` + `utils/__tests__/spanSummary.spec.ts` (TDD), with the copy under `scripter_view.span_summary` in `enUS.json`
  - Kind comes from the event: `GENERIC_GPIO` → GPIO; `MAESTRO` → servo when the payload's `isServo` is true, otherwise GPIO (digital Maestro); any other sub-type → plain "Random"
  - Both gaps in a range share one decimal count, the fewest (1–3) that shows each exactly: "0.4–2.0", "0.05–0.40"
  - A blank max move reads "move ≥15%"; a value that isn't a number reads "?"
- [x] `utils/spanBarLayout.ts` + spec (TDD): the bar's x and width, which parts fit at a width (the divider and the summary; the icons always do), the servo band's top and bottom (drawn only for two finite positions with the min below the max), and `limitLines` for the wrapped summary
- [x] `pixiComponents/assets/random.svg` (a die, in the house style: white fill, black 33.33 stroke, 256 viewBox), registered in `assetLoader.ts`
- [x] `pixiComponents/pixiSpanEvent.ts`: background, servo band, icon zone (die + servo, or up/down arrows), summary wrapped to at most 3 lines with `...`; idempotent `destroy()`; `rebuild()`; `updatePosition(timelineWidth)` lays the content out again only when the drawn width or the span's own width changes; a generation guard so an icon load that is still in flight during `rebuild()` can't add a stale icon; an icon that loads as `null` is logged, not drawn; a destroy or rebuild frees the Graphics' GPU data (`context: true`) and never the icons' shared textures, even for `destroy(true)`
  - spec of the real class (`pixiComponents/__tests__/pixiSpanEvent.spec.ts`), each guard mutation-checked
- [x] `useEventBoxes`: a box map of `PixiChannelEvent | PixiSpanEvent`
  - add: spans go under the row's point boxes, so a point on a span's end stays on top
  - remove and channel removal: both kinds
  - rebuild: replaces the box when an edit turns a point into a span or back
  - positions: a span's x and width on every zoom
  - a bar's tap: consumed; left button only (a middle-button pan over a bar doesn't open it); no pointerdown, so no drag until T-024. A point box's drag flag left set (a drag released off its row) doesn't swallow it
  - `isDraggingTimeline` moves to a composable parameter, since rebuild can now create a point box
  - spec with stand-in boxes (`composables/__tests__/useEventBoxes.spec.ts`), each branch mutation-checked
- [x] `AstrosPixiView.vue`: pass `spanSummary` with `t` and `isDraggingTimeline`
- [x] QA cases in `.docs/qa/random-span-events.md` (22–27, and cases 16, 17 and 20 updated for the bar)
- [x] Minimum width (amended 2026-12-04): `spanBarGeometry` returns the drawn width (at least 40 px) and the span's true width; the bar greys out the part past the true end, with a line there, and lays out again when either width changes; the icons always show, and the divider only when there's room past the icon zone
- [x] Overscroll (added 2026-12-04): `TIMELINE_END_OVERSCROLL` and `timelineScrollWidth` in `utils/timelineScroll.ts` (TDD, `utils/__tests__/timelineScroll.spec.ts`: at full scroll, every zoom level on 1366, 1812 and 2560 px canvases shows a span ending at 600 s and a point box at 600 s whole, left of the vertical scrollbar); every horizontal scroll range in `AstrosPixiView.vue` (the scroll watcher, both thumb sizings, zoom, resize and drag) uses it, while time ↔ pixel mapping stays on the timeline's own width. `timelineScroll.contract.spec.ts` reads the view's source and fails if a horizontal scroll range isn't sized with `timelineScrollWidth`; `pixiSpanEvent.spec.ts` checks the real bar, border included, ends inside the room
- [x] Servo band behind the icons (Jeff, 2026-12-04, from QA case 22; after the walk, before the PR): `drawBand()` lays the band from the icon zone's edge (`SPAN_ICON_ZONE_WIDTH`) to the right border, so the summary text sits on it. Draw it in the icon zone (0 to `SPAN_ICON_ZONE_WIDTH`), behind the die and the servo icon, and leave the text clear. Within the Contract's wording ("a shaded horizontal band showing the min–max position range"). To settle: a bar at its 40 px minimum, all icon zone, then shows a band (it has none now); the band's top and bottom lines cross the icons, so check they stay legible. Sweep: the `drawBand` and `spanBarLayout` band comments, the band tests in `pixiSpanEvent.spec.ts`, QA cases 22 (steps 7 and 9) and 23 (steps 2 and 5), and the spec's § The bar. Jeff re-checks the band by hand.
  - Done: the band runs from inside the left border (x 1) to the zone's edge (40), where the divider is, or inside the right border (39) on a 40 px bar, which now has a band. The icons are opaque and drawn over it, so its lines pass behind them and show only in the gaps; they stay as they were (headless screenshots at the closest and farthest zoom, a 40 px bar over its greyed-out part included). The four band assertions were rewritten first and failed (RED), with a new check that the band ends before the summary; five mutants (the old start, a start at 0, the old end, no right-border clamp, no band at the minimum) each fail a test. The per-commit review added a test of the band's fill (x range, see-through, under its lines). Jeff's by-hand re-check (case 22 steps 7–10, case 23 steps 2 and 5) is pending.
- [x] Verification: vitest, format + lint, build; by hand in the scripter
  - Final (2026-12-04, after the band change): `npx vitest run` 85 files, 1527 tests (1 todo); `npm run format && npm run lint` and `npx prettier --check --experimental-cli "src/**"` clean; `npm run build` clean.
  - QA walk with Jeff (2026-12-04) on a fresh dev-DB copy at `/tmp/astros-span-upgrade` (the earlier copy had been cleared from `/tmp`): migrated by the API on boot (backup, then 9 and `m010`); the state cases 16–21 leave seeded by SQL as `T-023 QA` (and `T-023 QA B` for case 27) and read back through the API; the built API on the bench's serial port (under `start:tsx` the serial worker can't load, so the status screen was empty). Cases 22–27 pass, case 23's point at 600 s re-checked after it was missed, and the saved rows matched each case (13 events before case 25 and after it, 8 after case 27's removals).
  - From the walk: the band moved behind the icons (case 22, done here and re-checked by Jeff); the swallowed first click on empty lane after a drag released over another lane (case 25) and a click on a point box moving it by its jitter (case 26, reproduced headless: 8 s became 7.6 and 7.2 s at the farthest zoom) both go to T-024 (Jeff).
  - After the overscroll, a headless run on a 1366 px canvas with a 0.4 s servo span ending at 600 s and a GPIO point at 600 s: with the horizontal scrollbar at its end, both show whole left of the vertical scrollbar at the closest and farthest zooms (the bar's border ends within 1 px of the scrollbar at the farthest), and the rows end at 600 s. No console errors.
  - After the minimum width, the same run again at every zoom (no console errors), with a 4× screenshot of a widened bar at the farthest zoom: the light true part, the line at the true end, the greyed-out part to 40 px.
  - Before the walk, a headless Chromium run against a stubbed API stepped through every zoom level, from the closest (index 0 of `ZOOM_LEVELS`) to the farthest (index 11), with screenshots checked at 0, 3 and 11. It also covered a tap on each kind of bar, a point on a span's end, middle and right clicks, point → span → point, removing a span and a channel, and leaving and returning. No console errors.
- [x] PR #149 review (Copilot, 2026-12-05): no issues; CI green (API, Vue, Playwright, smoke)
- [x] PLAN.md close-out at merge (PR #149, merged 2026-12-05)

Notes against the Contract (signed off by Jeff, 2026-12-05; the Contract stands as written, with the minimum width and the scroll range amended into it):

- **`endTime != null`, not `!== null`.** A span is read with the shared `isSpanEvent` (`utils/spanRules.ts`), as the API, `spanRules` and the dialogs read it, so an event object that lacks `endTime` stays a point instead of becoming a bar with no length. The API always returns `endTime` (null for a point), so it's the same result for every event it sends.
- **"Truncates when narrow".** The summary wraps onto up to three lines, the last ending in "..." when cut (the mockup shows two lines). It hides below 80 px. Bars are at least 40 px wide (the amended Contract), so the icons always show (QA case 23).
- **Left tap only.** "As event boxes do" would open on any button, since a point box's tap doesn't check one. A bar opens on a left tap only, so a right click or a middle-button pan that starts and ends on it opens nothing. It still consumes every tap.
- **Signatures.** `useEventBoxes` gains `isDraggingTimeline` and `summarizeSpan`, and `addEventBox` loses its `isDraggingTimeline` argument. The only caller is `AstrosPixiView.vue`.
- **Where the bar's kind comes from.** The icon and band follow the lane's channel type, and the summary follows the payload's `isServo`, through `spanSummary(event, t)`. The two can disagree after a Maestro channel is switched between servo and digital. That's in the `PLAN.md` Backlog, for Jeff to choose one source. Decided (Jeff, 2026-12-05): the whole bar follows the lane, in T-024; a channel switched servo↔digital goes to the 1.4.0 repair wizard, treated like a deleted module (today its script doesn't open at all).
