---
id: T-136
status: planned
repo: server
backlog: [B106, B119]
pr:
---
# T-136: Share the span rules between Vue and the API

## Context

The dialog's span checks and the converter's are kept in step by hand, the span guard isn't used everywhere it could be, and `supportsRandomSpan` has no Vue copy (one bullet of B262, below).

### B106

- **B106** · P3 · **The dialog's span checks and the converter's are kept in step by hand.** `validateSpan` (`astros_vue/src/utils/spanRules.ts`) and `randomSpanProblems` (`astros_api/src/scripting/random_span_validation.ts`) each restate every span comparison (the gaps, positions, min and max move, the speed range), and `spanRules.contract.spec.ts` pins only the gap floors' and the speed max's (`MAX_MOTION`) constants. Change one side's comparison (the min move bound, say) and its own tests, and every test stays green while the dialog saves spans the upload skips, or refuses spans it allows. Fix: one shared JSON table of boundary cases (`{minPos, maxPos, minMove, maxMove, valid}`, plus the other rules) that both suites run their own validator against, checking behaviour rather than source text. Needs a home for shared test fixtures, a small design call.
  - From T-027 reviews (2026-12-06)

### B119

- **B119** · P3 · **The span guard is shared, but not everywhere yet.** T-023 added `isSpanEvent` to `spanRules.ts`, and the timeline uses it. The dialogs and `spanRules`' own interval helpers still test `endTime` inline (`useEventConverter` uses it since T-025), and `loadSpan` reads either payload through one cast to the Maestro shape.
  - From T-022 reviews and QA walk (2026-12-03 to 04)

### From B262

One bullet of B262, "Phase B notes (T-007 type review)" (from T-007, 2026-10-27). The rest of B262 stays in `.docs/BACKLOG.md`.

- Port `supportsRandomSpan` to Vue (same name, plus an agreement test; the Vue enum spells the members `GENERIC_GPIO` / `MAESTRO`) to decide which channels accept a span. The same agreement test can pin `TIMELINE_DURATION_SECONDS` (Vue `timelineConstants.ts`) against the API's copy in `script_repository.ts`, which bounds span saves (T-009).
  - From T-007 (2026-10-27)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
