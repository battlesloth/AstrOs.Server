# T-047: Show a servo span's speed range on its timeline bar

<!-- File: .docs/tasks/completed/T-047-span-speed-label.md. Branch: feature/T-047-span-speed-label. PR title: "T-047: Show a servo span's speed range on its timeline bar". -->

## Context

- Jeff, 2026-12-18, testing 1.3.0 on a real droid: the bar of a random servo span on the scripter's timeline should show its min and max speed. For 1.3.1.
- T-032 gave random servo spans a speed range (`minSpeed`, `maxSpeed`). The bar's text (T-023) was written before that and shows only the gaps, the position range and the move range, so a span's speed can be read only by opening its dialog.
- The text comes from one pure function, `spanSummary` (`astros_vue/src/utils/spanSummary.ts`), with its strings under `scripter_view.span_summary` in `enUS.json`.

## Contract (pinned — do not change)

- `spanSummary(event, channelType, t): string`, and its rule that the kind comes from the lane, not the payload.
- The payload: `minSpeed` and `maxSpeed`, 0 and 0 (unlimited) or 1 ≤ min ≤ max ≤ 255 (T-032).
- The bar's layout: up to three lines, the last cut with "..."; hidden under 96 px.

## Task

A servo lane's summary ends with the speed, after the move range, the order the dialog has:

- a range: "Random · every 0.4–2.0 s / pos 20–100% · move 15–60% · speed 20–60"
- one speed (min = max, not 0): "· speed 40"
- 0 and 0: "· speed unlimited", the dialog's word for it
- a value that isn't a number reads "?", as the summary's other values do; a hand-edited 0 and 50 reads "0–50"

GPIO and digital summaries don't change: those spans have no speed.

## Acceptance criteria

- [x] Each form above, with and without a max move, from the real `enUS` strings
- [x] GPIO, digital and other lanes' text is unchanged
- [x] On the real timeline the speed shows on a wide bar, and a narrow bar still cuts the text with "..."
- [x] The spec's example and the QA plan's quoted summaries match the new text
- [x] Human-gated: `random-span-events.md` case 59, written after the build because case 22 needs a long setup (Jeff, 2026-12-18: passed, on the mock bench; its save and reload, steps 7–8, passed in the Playwright run before it, as no save reached the server during the walk)

## Out of scope

- The bar's layout, size or icons, and any colour for speed (a point box tints its servo icon by speed).
- The dialog, the payload, the API and the firmware.

## Verification

- `npm run test:unit -- --run` in `astros_vue`: all green. `npm run build`, format and lint clean.
- Mutations, each failing a spec: the unlimited rule, the one-speed rule, min and max swapped, the speed dropped from either servo string.
- The scripter opened in a browser on a script with servo spans: a screenshot shows the three forms and a cut one.

## Implementation checklist

- [x] Failing specs, then `speedText` in `spanSummary.ts` and its strings
- [x] Spec example, QA cases 22 and 38, and the QA plan's unit list
- [x] Mutations: the four listed, plus either 0 as unlimited, only the max 0 as unlimited, and the one-speed rule without its number check; each fails a spec
- [x] The real scripter on a copy of the regression database (mock bench, Playwright screenshots): a range, one speed and unlimited on wide bars, wrapped at the 10 s zoom, and cut with "..." at the 20 s zoom
- [x] Five-agent review of the whole branch, run before the one code commit, so it is the per-commit review too: no bugs; a QA step with the wrong speed and a missing test (50 and 0) fixed
- Accepted: the speed comes last, so a narrow bar cuts it first, and the cut can fall inside a number ("speed 2...")
