# T-021: Shared span rules for the scripter (overlap, clamp, validation, hints)

<!-- File: .docs/tasks/completed/T-021-span-rules.md. Branch: feature/T-021-span-rules. PR title: "T-021: Shared span rules for the scripter". -->

## Context

- **Spec:** `.docs/specs/20261022-0748-random-span-events-design.md`. This task covers § Behavior / Common and § Validation, plus § Scripter, Interaction (the overlap rule and "every path stops at the boundary"), and Dialog (defaults and the hint line).
- **Project:** PLAN.md § Random span events, Phase B (the scripter). This is the first task, and ~~the other Phase B tasks call it: the dialog (T-022), the bar (T-023), drag and resize (T-024) and channel swap (T-025)~~ the dialog (T-022) and drag and resize (T-024) call it. (Corrected 2026-12-03, pre-commit review: T-023 only draws the bar, and T-025's swap moves a lane's events as they are without re-checking overlap.)
- **Why one module:** the spec calls for "one shared pure helper" for overlap and clamping, which every creation and move path uses. It is unit-tested first (TDD).

## Contract (pinned — do not change)

**File:** `astros_vue/src/utils/spanRules.ts`. These are pure functions: no Vue, no Pixi, no store.

**Units:** times are seconds, like `ScriptEvent.time`, on a 0.1 s grid. Gaps arrive in seconds from the dialog and are stored as integer ms (`Math.round(s × 1000)`). Constants:

| Constant | Value |
|---|---|
| `SPAN_TIME_STEP_S` | 0.1 |
| `TIMELINE_END_S` | 600 (`TIMELINE_DURATION_SECONDS`) |
| `GPIO_MIN_GAP_S` | 0.02 |
| `SERVO_MIN_GAP_S` | 0.1 |
| `DEFAULT_SPAN_LENGTH_S` | 5 |

**Types:**
- `TimedEvent = { id: string; time: number; endTime: number | null }`. A point has `endTime === null`, and a span covers `[time, endTime)`.
- `SpanKind = 'gpio' | 'servo'`.

**Functions:**
- **`findOverlap(events: TimedEvent[], time: number, endTime: number | null, ignoreId?: string): TimedEvent | null`**
  - Returns the first event that the point or span `[time, endTime)` collides with, by the spec's overlap rule:
    - a point may sit exactly on a span's end, but not inside a span or on its start;
    - two spans may touch.
  - `ignoreId` skips the event being edited.
- **`clampPointTime(events: TimedEvent[], eventId: string, fromTime: number, toTime: number): number`**
  - The time a dragged point stops at.
  - Coming from the right, it stops at a span's end; coming from the left, it stops 0.1 s before the span's start.
  - It also stops at 0 and 600.
- **`clampSpanMove(events: TimedEvent[], spanId: string, fromStart: number, toStart: number, length: number): number`**
  - The start a dragged span stops at.
  - Its leading edge stops at the next event: a right edge may land exactly on an event's time, and a left edge stops 0.1 s after a point's time, or at a span's end.
  - The length is unchanged, and the span stays within 0 to 600.
- **`clampSpanEdge(events: TimedEvent[], spanId: string, edge: 'start' | 'end', toTime: number, minLengthS: number): number`**
  - The time a dragged edge stops at.
  - It applies the same boundary rules and never makes the span shorter than `minLengthS`.
- **`defaultSpanEnd(events: TimedEvent[], start: number, minLengthS: number, ignoreId?: string): number | null`** (`ignoreId` amended 2026-12-03, Jeff, from the pre-commit review: T-022 switches an existing point to Random keeping its start, and that point still sits on `start` in the channel's events, so without it the result was always `null`. It skips the event being switched, as `findOverlap`'s and `validateSpan`'s do.)
  - Returns `start + 5`, cut short at the next event on the channel and at 600.
  - Returns `null` when even `minLengthS` doesn't fit.
- **`validateSpan(fields: SpanFields, kind: SpanKind, events: TimedEvent[], ignoreId?: string): SpanFieldError[]`**
  - `SpanFields` holds `start`, `end`, `minGapS` and `maxGapS`. For servos it also holds `minPos`, `maxPos`, `minMove`, `maxMove: number | null`, `speed` and `acceleration`.
  - Returns every broken rule from the spec's § Validation, as codes.
- **`SpanFieldError`** is an enum of the error codes; the dialog maps each to an i18n key. Values are `SCREAMING_CASE` strings:

  | Code | Rule |
  |---|---|
  | `START_OUT_OF_RANGE` | start outside 0–600 |
  | `END_NOT_AFTER_START` | |
  | `END_OUT_OF_RANGE` | |
  | `SPAN_SHORTER_THAN_MIN_GAP` | |
  | `MIN_GAP_BELOW_FLOOR` | |
  | `MAX_GAP_BELOW_MIN_GAP` | |
  | `MAX_GAP_LONGER_THAN_SPAN` | max gap longer than end − start (amended 2026-12-03, Jeff, from the pre-push review: a wait past the span's end makes no change, so a longer max gap only turns the setting into a chance of no second change; it also caps the gap at 600 s, inside the firmware's int32 ms) |
  | `POSITION_RANGE_INVALID` | `0 ≤ minPos < maxPos ≤ 100` |
  | `MIN_MOVE_INVALID` | `1 ≤ minMove ≤ range / 2` |
  | `MAX_MOVE_INVALID` | `minMove ≤ maxMove ≤ range`, when set |
  | `MOTION_OUT_OF_RANGE` | speed or acceleration outside 0–255 |
  | `OVERLAPS_EVENT` | |

- **`spanHintRange(lengthS: number, minGapS: number, maxGapS: number): { min: number; max: number }`**
  - `min = ceil(T / maxGap)` and `max = ceil(T / minGap)`: the changes at `start + k × gap` that fall before the end, counting the first change at the start. (Amended 2026-12-03, Jeff: this said `floor(T / gap) + 1`, which counts a change at the end time whenever the gap divides the length exactly; no change is issued at or after the end.)

## Task

- Write the module and `astros_vue/src/utils/__tests__/spanRules.spec.ts` test-first. Use hand-written literal expectations for every rule and boundary in the spec.
- Floating point: compare and clamp on the 0.1 s grid, rounding to deciseconds, so 0.1 + 0.2 never makes a near-boundary event collide.

## Acceptance criteria

- [x] **The overlap rule:**
  - a point on a span's end is allowed, and a point on its start or inside it is not;
  - spans that touch are allowed;
  - `ignoreId` lets an edited event keep its own place.
- [x] **Every clamp in the spec:**
  - from the left and from the right;
  - a span's right edge exactly on an event, and its left edge 0.1 s after one;
  - 0 and 600;
  - an edge stopping at `minLengthS`.
- [x] **`defaultSpanEnd`:** 5 s with room; cut at the next event; cut at 600; `null` with no room; `ignoreId` skips the switched event (amended 2026-12-03).
- [x] **`validateSpan`:** each code at its boundary (just valid / just invalid), for GPIO and servo floors, and a blank max move.
- [x] **`spanHintRange`:** `ceil(T / gap)` (amended 2026-12-03), including a gap range that divides the length exactly.
- [x] **Mutations:**
  - the half-open rule made closed fails;
  - the 0.1 s left-side offset dropped fails.

## Out of scope

- Any component, store or Pixi change (T-022 to T-024).
- Modelling servo travel time in the hint, which the spec leaves out.

## Verification

- `cd astros_vue && npx vitest run src/utils`, then the full `npx vitest run`.
- `npm run format && npm run lint`, then `npm run build`.

## Implementation checklist

Builder's choices (2026-12-03):

- Every comparison is on integers: times (and the hint's length) rounded to whole deciseconds, gaps to whole ms (`Math.round(s × 1000)`, as stored). Returned times are on the 0.1 s grid, so a pointer time between steps comes back rounded.
- An event that omits `endTime` is a point, as the API saves it and `useEventConverter` reads it.
- Only spans block. A point never collides with another point: the scripter has never stopped two points sharing a time on a channel.
- `findOverlap` returns the colliding event with the earliest time, whatever the array's order.
- Each clamp keeps the dragged event inside the free stretch around its current place: the nearest boundary on each side, and 0 and 600. It can't jump over an event, however far one pointer move goes. An event that already overlaps the dragged one (left by a hand edit, or by a path that doesn't check it, such as a point added before T-022's check; the server doesn't check overlap) doesn't block it, so the two can be dragged apart.
- A span already shorter than `minLengthS` (left by SQL, a raw `PUT` or data from before the rule) may grow but not shrink: each edge's minimum is the smaller of `minLengthS` and the current length. (A first cut kept such a span frozen; mutation testing showed the end edge could safely grow toward the next event, and a frozen span is a drag that does nothing.) A move has room unless the stored span is longer than its free stretch (see the bad-input choices).
- A span's minimum length on the grid is `minLengthS` rounded up to the next 0.1 s, and never less than 0.1 s: a `minLengthS` of 0.02 s (the GPIO floor, which T-022 passes) allows a 0.1 s span, and 0.25 s needs 0.3 s. A `minLengthS` that isn't a finite number (T-024 passes the span's max gap, which a hand edit can leave out) can't be judged: `clampSpanEdge` lets the span grow but never shrink, and `defaultSpanEnd` returns `null` (both test `typeof` too, so `''` and `null` count). (Until the pre-push review it counted as one step, which let a wrong field shrink a valid span below its min gap.)
- `clampSpanEdge` throws when `spanId` isn't a span in `events`: the caller's events are out of step with the drag, which is a bug, not user input.
- Bad input (pre-push review, 2026-12-03): pointer input fails safe, and a caller's or the data's bug fails loudly.
  - A NaN pointer target (`toTime`, `toStart`) throws; T-024 catches it at the handler and leaves the store alone, so nothing moves. A ±Infinity target stops at the boundary. (A first cut returned the passed `from` for any non-finite target, which would snap the event back to where the drag began; the pre-commit review caught it.)
  - A clamp throws for a `fromTime`, `fromStart` or `length` that isn't a finite number, for a `length` that rounds to under one step, for two events sharing the dragged id, and for a stored span that doesn't end after it starts.
  - `clampPointTime` and `clampSpanMove` throw when any event with the id is the other kind: they skip every event with that id, so a point would pass through the span (or the span cover the point). An id not in `events` is allowed, since their place comes from their arguments.
  - A function throws, naming the event, when it reads an event whose time or end isn't a number, `null` included (it can't come from the API, and a clamp would spread it to the dragged event). The event an `ignoreId` names, and the one a clamp's id names, are skipped unread, except `clampSpanEdge`'s span, which it reads.
  - A drag that can't fit its free stretch (a span longer than the timeline, or one stored partly outside 0–600 whose shortest length can't fit: stored before T-009) stays put, where the plain clamp would have moved it out of range.
  - `validateSpan` and `clampSpanEdge` throw for a `kind` or `edge` outside their union (`assertNever`), instead of treating it as GPIO or the start edge.
  - `findOverlap`'s candidate must be numbers with the end after the start; for any other the result is unspecified (a reversed span can still match one it straddles). `validateSpan` checks first; this is documented, not enforced.
- `defaultSpanEnd` returns `null` when `start` is inside a span, on a point or a span's start, below 0, or at or past 600 (no room). It may start on a span's end, since spans may touch. Its `ignoreId` (Contract amendment) skips the event being switched to Random (a point, or a span toggled Single → Random). An omitted `ignoreId` skips nothing, even an event with no id, in every function.
- `validateSpan`:
  - A field that isn't a finite number reports its own rule's code (a blank min gap is `MIN_GAP_BELOW_FLOOR`, a blank max gap `MAX_GAP_BELOW_MIN_GAP`). A `maxMove` of `null` or `undefined` is blank; T-022 turns an empty input into `null`.
  - Positions, moves, speed and acceleration must be whole numbers, as the converter's `randomSpanProblems` requires (a fraction would be skipped at upload as `SPAN_PARAMETERS_INVALID`). A fraction reports its rule's code.
  - A code that only follows from another is left out: `SPAN_SHORTER_THAN_MIN_GAP` and `OVERLAPS_EVENT` are checked only when the end is after the start; `MAX_GAP_BELOW_MIN_GAP`'s comparison only with a numeric min gap; the move limits that need the range (`range / 2`, `range`) only when the position range is valid.
  - Codes come back in the Contract table's order, each at most once.
  - `MAX_GAP_LONGER_THAN_SPAN` (Contract amendment) is judged in whole ms against the stored length, only when the end is after the start and the max gap is a number. A span shorter than the min gap is also shorter than a valid max gap, and reports both: lengthening it to the min gap alone wouldn't clear the max-gap error.
- `spanHintRange` assumes gaps above 0. T-022 shows the hint only when `validateSpan` finds no time or gap error (noted in T-022's Context).
- `SpanFields`' servo fields are optional, and missing ones are invalid for a servo. `SpanFieldError` keys are PascalCase (`StartOutOfRange = 'START_OUT_OF_RANGE'`), as the Vue problem and reason enums are (`ReleaseMsProblem`, `ScriptUploadProblem`, `SpanSkipReason`).

- [x] RED → GREEN: `findOverlap`: the half-open rule, touching spans, points not blocking points, `ignoreId`, the earliest collision, float grid. Mutation: make the rule closed
- [x] RED → GREEN: `clampPointTime`: both sides, no jumping over a span, 0 and 600, grid rounding, a conflicting span not blocking. Mutation: drop the 0.1 s left-side offset
- [x] RED → GREEN: `clampSpanMove` and `clampSpanEdge`: right edge on an event, left edge 0.1 s after a point and on a span's end, 0 and 600, `minLengthS` rounded up (and at least one step), a too-short span grows but doesn't shrink, missing span throws
- [x] RED → GREEN: `defaultSpanEnd`: 5 s, cut at the next event, cut at 600, `null` cases
- [x] RED → GREEN: `validateSpan`: each code just valid / just invalid, GPIO and servo floors, blank max move, fractions, non-numbers, float grid
- [x] RED → GREEN: `spanHintRange`: exact and inexact division, float division
- [x] Mutation sweep (2026-12-03, the boundaries and guards, one at a time): the two the Acceptance criteria name fail (a closed rule: the point-on-end and touching-span cases; no 0.1 s offset: the left-side stops). Survivors became tests: a point on a span's start, `minLengthS` 0 and 0.21 s, both gaps blank, a float-error max gap and hint gap, the earliest collision in both array orders. Equivalent, left: `<` vs `<=` on `other.start` in the free stretch (an event of positive length starting at the dragged one's start always collides), `minGapMs === null` (JS reads `null < 20` as true), and the redundant `from >= 600` guard in `defaultSpanEnd`, removed (the length check already refuses it)
- [x] Pre-commit code review (2026-12-03): nothing Critical.
  - Fixed (Important): `defaultSpanEnd` returned `null` for every existing point switched to Random, since the point sits on `start` in the events. Jeff: add an optional `ignoreId` (Contract amended); T-022's Context says to pass it.
  - Fixed (Important): no fixture had two events on one side, so "last one wins" in all three boundary updates (`low`, `high`, `defaultSpanEnd`'s end) passed every test, and the sweep above had claimed every guard. Each clamp and `defaultSpanEnd` now has two events per side in both array orders; each mutant now fails.
  - Fixed: a `minLengthS` that isn't a number made `clampSpanEdge` return `NaN`; an event that omits `endTime` read as a span ending at `NaN` (now a point, `== null` throughout, both the events and a candidate); the hint judged an off-grid length in ms (5.04 s counted 51 changes for a stored 5.0 s span); the header's "channel swap asks these" (T-025 doesn't re-check); `defaultSpanEnd`'s and `clampSpanMove`'s docstrings; the enum-key wording. Tests added: `clampSpanEdge` past an event it overlaps, emptied start, end and max move inputs. New behaviour tests failed first; each fix mutation-checked.
  - T-022's Context gained three notes: `ignoreId` when switching, the hint gate, an emptied max move as `null`.
  - Fix-pass review: nothing Critical or Important; each finding checked with its sibling sites. Fixed (Minor): T-022's note widened to every edit (a span toggled Single → Random sits on `start` too); the T-021 Context's stale caller list struck through; the spec's § Interaction amended (a channel swap doesn't re-check, T-025); the hint takes the length from grid-rounded times (docstring and T-022's note).
- [x] Pre-commit Vue gates after the fixes (2026-12-03): format, lint, the CI prettier check, `npm run build`, and `npx vitest run` (73 files, 1141 tests; 176 in `spanRules.spec.ts`)
- [x] Pre-push `/pr-review-toolkit:review-pr` (2026-12-03, five agents on the full branch diff): nothing Critical. The code reviewer's fuzzing (200k valid layouts, 300k hand-edit layouts, 2M field combinations against `randomSpanProblems`) found no clamp collision, jump or server disagreement.
  - Fixed (Important, type design): `clampPointTime` and `clampSpanMove` let the drag pass through the event their id named when it was the other kind; they now throw.
  - Fixed (Important, silent failure): a body drag of an off-grid span could store an overlap when the caller wrote `start + rawLength`. `clampSpanMove`'s docstring and T-024's Context say to pass the stored length and write the end on the grid; T-022's Context says to snap Start and End to the grid on Save. A test shows the intended call (the stored length).
  - Fixed (Important, silent failure): a NaN target, origin, length or event time came back as NaN, and one NaN event spread to every drag on its lane. See the bad-input choices above.
  - Fixed (Important, tests): `defaultSpanEnd` at 0 and one step below; a fractional max position and reversed positions; a server-parity spec (`spanRules.contract.spec.ts`) reads `MIN_GAP_MS`, `MIN_SERVO_GAP_MS` and `MAX_MOTION` from the API source.
  - Fixed (Important, comments): the header's "every comparison runs on whole deciseconds" (gaps are whole ms); PLAN.md's "every other Phase B task calls it" (T-022 and T-024).
  - Fixed (Minor): an omitted `ignoreId` skipped events with no id; a non-finite `minLengthS` let a span shrink to one step; an unknown `kind` or `edge` was read as GPIO or the start edge; spans stored out of range moved further out; tests for the own-id skip, a leftward drag inside a conflicting span, the start-edge overlap exemption, the table order, the enum's wire values; the docstrings (each function's bad input, the header's caller list, the T-025 aside, `SpanKind`, `SpanFields`, `OVERLAPS_EVENT`, the free stretch, `validateSpan`'s exceptions, a 102-character line); T-024's Context gained a "From T-021" block. Each new guard failed first or was mutation-checked: 27 mutants, 26 killed (one only after a start-edge test was added); the 27th showed `defaultSpanEnd`'s non-finite `minLengthS` guard was redundant for `NaN`, so it was removed (the pre-commit review below found `-Infinity`, `''` and `null` slip past, and it came back).
  - Jeff decided (2026-12-03, each talked through): T-022's Single mode checks a point's time against spans (T-022's Contract amended), and a span's max gap may not be longer than the span (a new `MAX_GAP_LONGER_THAN_SPAN` code, this Contract amended; T-024's edge drag stops at the max gap; T-022's default max gap shrinks to fit a short span). The server-side copy of the max-gap rule is in the PLAN.md Backlog. Left, documented: `spanHintRange` returns `Infinity` or `NaN` for gaps at or below 0, which T-022 shows only after `validateSpan` passes.
- [x] Pre-commit review of the fix pass (2026-12-03): nothing Critical; the reviewer's mutants of five new guards were all killed, and `checkDraggedKind` never throws in a legitimate T-024 drag.
  - Fixed (Important): a NaN target returned the passed `from`, the drag's origin under today's drag code, which would snap the event back. A NaN target now throws (T-024 catches it); ±Infinity stops at the boundary, as it did before the fix pass.
  - Fixed (Minor): `findOverlap`'s docstring claimed a reversed candidate collides with nothing; `validateSpan`'s said "valid" min move where the code checks a whole number; `defaultSpanEnd` returned an end for a `-Infinity`, `''` or `null` `minLengthS` (the typed guard is back); `clampSpanEdge` read its own span past `toInterval`, so `endTime: Infinity` passed and a NaN time gave the wrong message; `toInterval` read a `null` time as 0; `checkDraggedKind` looked at the first event with the id where the free stretch skips all of them; T-024's note didn't cover a JSON `null` gap or list every throw; T-022 had no note that its computeds can throw; the length message ("not above 0") was false for 0.04; stale sibling text (a move "always has room", "reachable only through a hand edit", the clampSpanMove end "on" the next event); the off-grid test passed the raw length the docstring forbids; weak `toThrow` matchers; the contract spec's header claimed more than it pins; comment wrapping. New behaviour failed first; 8 mutants of the new guards, all killed (`lengthDs < 1` vs `<= 0` and `isNumber` vs `Number.isFinite` on `minLengthS` are equivalent on these inputs).
- [x] Pre-push fix gates (2026-12-03): format, lint, the CI prettier check, `npm run build`, and `npx vitest run` (74 files, 1187 tests; 219 in `spanRules.spec.ts`, 3 in `spanRules.contract.spec.ts`), re-run after the pre-commit review's fixes
- [x] Jeff's decisions (2026-12-03). RED → GREEN: `MAX_GAP_LONGER_THAN_SPAN` at its boundary (as long as the span / 1 ms longer), judged in whole ms and on the stored length (a float-error gap; an off-grid span), not judged for a reversed span or a blank max gap, both codes for a span shorter than the min gap, and the enum's wire values. Four fixtures that inherited a max gap longer than their short span now fit it, and a fifth (a span shorter than the min gap) expects both codes. 5 mutants of the rule, all killed against a green baseline. Docs: this Contract's code table, T-022's Contract (Single mode's overlap check; the default max gap) and Context note, T-024's Contract (an edge drag stops at the max gap), the spec (§ Behavior, § Validation, § Dialog defaults, § Interaction), PLAN.md (the T-022 and T-024 lines, Status, the server-side rule in the Backlog). The random-span QA plan's SQL spans already keep the max gap inside the span.
- [x] Pre-commit review of the decisions, with a fix-pass check of `f08a3b48` (2026-12-03): nothing Critical; all 12 earlier findings confirmed fixed. The reviewer's probes found no error after 3,914 T-022 default layouts or 3,999 T-024 edge drags, and checked the PLAN.md SQL against a scratch database.
  - Fixed (Important): T-022's default max gap was "cut to the span's length" without saying which; from a raw `end − start` an off-grid start opens Random with an error (start 10.06, next event at 10.2: 0.14 s against a stored 0.1 s). T-022 and the spec now say the length as stored, as the hint note does.
  - Fixed (Minor): the new code's output position wasn't pinned (two order rows; 4 position mutants killed); two events sharing the dragged id let a clamp pass through the second (each clamp now throws; 4 mutants killed); T-024's Contract assumed max ≥ min (now the larger gap, with the expression back in its Context); T-022's Context didn't name Single mode's `findOverlap` in its `ignoreId` and throw notes, or say to call it with a finite time; "reports it too" needed "when the max gap is at least the min gap"; Single mode's message key (it reuses `OVERLAPS_EVENT`); spec siblings (Single "is today's form", "no room for even the minimum span", "the span's own id"); the PLAN.md item (a raw `PUT` gets past the dialog too, the cross-reference to the older int32 item, `ROUND` in the SQL); stale test names and record wording; "under one step" is "rounds to under one step". Left: the `maxGapMs !== null` guard is an equivalent mutant TypeScript needs.
- [x] Gates after the decisions (2026-12-03): format, lint, the CI prettier check, `npm run build`, and `npx vitest run` (74 files, 1200 tests; 232 in `spanRules.spec.ts`, 3 in `spanRules.contract.spec.ts`), re-run after the review's fixes
- [x] PR #147 review (Copilot, 2026-12-03): no issues; CI green (API, Vue, Playwright, smoke)
- [x] PLAN.md close-out at merge (PR #147, merged 2026-12-03)
