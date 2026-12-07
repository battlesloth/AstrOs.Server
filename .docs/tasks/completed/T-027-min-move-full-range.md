# T-027: Allow a min move up to the full position range

<!-- File: .docs/tasks/completed/T-027-min-move-full-range.md. Branch: feature/T-027-min-move-full-range. PR title: "T-027: Allow a min move up to the full position range".
     Everything above "Implementation checklist" is written and committed BEFORE implementation code.
     Sizing rules and rationale: .docs/agentic-workflow.md §1. -->

## Context

- **Where it came from.** The T-022 QA walk (2026-12-03). Jeff asked why a random servo span's min move is capped at half the position range: on 0–100 with min move 70, the servo could swing between 70–100 and 0–30.
- **Why the cap exists.** A servo in the middle band, where neither direction has room for the min move, has no legal move. With min move 70 on 0–100, that's anywhere strictly between 30 and 70.
  - A span starts wherever the servo last was, which is its home after boot, so it can start in that band.
  - Half the range is the largest min move that leaves no such band, because the room up plus the room down is the whole range.
- **Jeff's calls (2026-12-03):**
  - Allow a min move up to the full range.
  - In the middle band, the servo goes to the **farther** limit, with a tie picked at random. Normal moves resume from there, where the whole range is room.
  - Ship it **before AstrOs.ESP v1.3.0**, the first firmware release with random spans. That way no released firmware refuses a min move the server allows, and no firmware-version gate is needed.
- **What the firmware does today.** It already lands on a limit in the middle band, but always the max one. "Move up" is checked first, the size draw has no room so it returns `minMove`, and the clamp stops the move at `maxPos`.
  - Its admission check refuses `minMove > range / 2`.
  - Its order also gets one boundary wrong once the min move is past half. At `current = minPos + minMove` it picks up, though only down has room.
  - AstrOs.ESP **T-013** changes its move rule and bound. This task changes the server side.
- **Where the bound lives on the server:**
  - `astros_vue/src/utils/spanRules.ts`: `validateSpan`'s `MinMoveInvalid` check (around line 455), and the code list's comment (around line 62).
  - `astros_api/src/scripting/random_span_validation.ts`: `randomSpanProblems` (around line 84). The converter calls it. A span it refuses is skipped: it is sent as a type-0 command with the same delta, logged as a warning, and listed in the 200 reply's `skipped` as `SPAN_PARAMETERS_INVALID` (T-010). A span rule never answers 422: T-026's 422 is for point events, whole-channel problems and conversion failures. (Corrected 2026-12-06 from the pre-push review; this line first said a refused span answers 422.)
  - `astros_vue/src/locales/enUS.json`: the servo dialog's `span_errors.min_move_invalid`, "Min move must be a whole number from 1 to half the position range."
  - Tests that pin it:
    - `spanRules.spec.ts`, the half-range boundary pairs (around lines 625–640);
    - `random_span_validation.test.ts` (around lines 41 and 76);
    - `script_converter.test.ts`, the problem text (around line 481).
  - QA rows: `.docs/qa/random-span-events.md`.
    - Case 15 step 3 breaks a span with `minMove` 45 on a 20–100 range, which becomes valid.
    - Case 18's error table has a "Min move 51" row.
- **Docs.**
  - Spec: `.docs/specs/20261022-0748-random-span-events-design.md`, § "Each move" and § Validation. In § "Each move", the two forced-direction bullets are marked "(Jeff)".
  - Protocol: `.docs/protocol.md` § C, which is identical in both repos.

## Contract (pinned — do not change)

- **§ C validation**, the same text in both repos: `1 ≤ minMove ≤ maxPos − minPos` (was `≤ (maxPos − minPos) / 2`). `maxMove` is unchanged: `0` for none, or `minMove ≤ maxMove ≤ maxPos − minPos`.
- **§ C servo move rule.** The Direction bullet is replaced by this text, the same in AstrOs.ESP T-013:

  > **Direction:** room up is `maxPos − current` and room down is `current − minPos`. If neither has room for `minMove` (possible only when `minMove > (maxPos − minPos) / 2`), the move goes to the farther limit, `maxPos` or `minPos`, and a tie picks at random. That move is shorter than `minMove`, and the next one starts from the limit, where the whole range is room. Otherwise, if only one direction has room for `minMove`, the move takes it. Otherwise, if the current position ≤ `minPos + minMove`, move up; if it is ≥ `maxPos − minMove`, move down; otherwise pick a random direction.

  - **Today's answer is kept up to half.** With `minMove ≤ (maxPos − minPos) / 2` this picks the same direction as today's rule at every position, Jeff's two forced-direction rules included. The only new cases are the middle band and, past half, the boundary today's order gets wrong.
  - **The other bullets stay as they are:** Size, Clamp, Starting outside the range, and Gap after each move.
- **What doesn't change:**
  - the stored payload (`RandomMaestroEvent`);
  - the wire format (type 6, 13 fields);
  - the `SpanFieldError` codes;
  - `validateSpan`'s and `randomSpanProblems`' signatures;
  - the i18n key names.

  Only the bound and the message texts change.
- **No migration.** The bound only loosens, so every stored span stays valid.

## Task

- **Protocol.** In `.docs/protocol.md` § C, change the validation bound and the Direction bullet as pinned. AstrOs.ESP T-013 makes the same edit to its copy.
- **Spec.** Amend § "Each move" and § Validation, with a date and Jeff's call:
  - the Direction steps;
  - the Clamp paragraph's "every move is at least `m`", which no longer holds for the move to a limit;
  - the min move bound.
- **`validateSpan`.** Report `MinMoveInvalid` when the min move isn't a whole number from 1 to the position range. Update the code's comment too.
- **`randomSpanProblems`.** Apply the same bound. Its problem text becomes `minMove N is not between 1 and the range (R)`.
- **`enUS.json`.** `min_move_invalid` becomes "Min move must be a whole number from 1 to the position range."
- **Tests (TDD).**
  - In `spanRules.spec.ts` and `random_span_validation.test.ts`, move the boundary pairs from half the range to the range: the range itself is valid and one more is refused. Cover an odd range, and keep the case where a range of 0 still refuses every min move.
  - Update the converter test's problem text.
  - Add a servo dialog spec where Min move 70 on 0–100 shows no error and saves.
  - Sweep the other specs for half-range fixtures.
- **QA plan (`random-span-events.md`).**
  - Case 15 step 3 breaks the span with a min move past the range instead (`minMove` 81 on 20–100).
  - Case 18's row becomes "Min move 101".
  - Add a new dialog case: a span with Min move 70 on 0–100 saves, reloads and uploads with `skipped: []`.

## Acceptance criteria

- [x] The dialog and the API accept a min move up to the position range, and refuse one past it with the new message. Boundary pairs pin both ends in both projects.
- [x] § C and the spec carry the new bound and the pinned Direction text, the same as AstrOs.ESP T-013's.
- [x] A span with Min move 70 on 0–100 saves, reloads and uploads with no skip. (QA walk 2026-12-07, case 38.)
- [x] QA cases 15 and 18 are updated, and the new case is added.

## Out of scope

- **The firmware.** AstrOs.ESP T-013 owns it: the move rule, its admission bound, its § C copy, and the bench of a min move above half.
- **Every other span rule or field,** the hint, and the dialog's defaults (Min move 10).
- **A firmware-version gate.** Not needed, because both tasks land before v1.3.0 (Jeff).
  - **The dev-firmware window** (noted 2026-12-06, from the pre-push review). No released firmware plays random spans at all: v1.2.x drops type 6. But a `1.3.0-dev` build without AstrOs.ESP T-013, the bench's included, still refuses a min move past half, and only when the span starts. Until T-013 is flashed, such a span uploads with `skipped: []`, the controller acks, and the servo then holds still for the whole span. The only sign is a line on the ESP console, `Random span skipped (invalid servo fields for Maestro <M> ch <C>)`, which never reaches the server. No server check can see it: uploads aren't version-gated, and the config-sync gate's `meetsMinimum` reads any `1.3.0-dev.N` as 1.3.0.

## Verification

- **Vue tests:** `cd astros_vue && npx vitest run src/utils/__tests__/spanRules.spec.ts src/components/modals/scripter` is green.
- **API tests:** `cd astros_api && npx vitest run src/scripting` is green.
- **Gates:** both projects' full gates (CLAUDE.md Pre-commit).
- **§ C matches the firmware repo's copy.** Once AstrOs.ESP T-013 has landed, this prints nothing: `diff <(sed -n '/^## C\./,/^## D\./p' .docs/protocol.md) <(sed -n '/^## C\./,/^## D\./p' ../AstrOs.ESP/.docs/protocol.md)`.
- **By hand, on a dev-DB copy:** the new QA case. A span with Min move 70 on 0–100 saves, reloads, and uploads with `skipped: []`.
- **Joint:** the release regression's random-span bench runs a min move above half once T-013 is flashed. AstrOs.ESP T-013 adds that step.

## Implementation checklist

<!-- Added when work STARTS, not at authoring time. Check off + commit as work proceeds. -->

- [x] Vue tests first (RED): `spanRules.spec.ts` boundary pairs moved to the range (even and odd range, range 0 still refuses); servo dialog spec: the `MIN_MOVE_INVALID` row past the range, and Min move 70 on 0–100 shows no error and saves
- [x] API tests first (RED): `random_span_validation.test.ts` boundary pairs moved to the range (even and odd); the converter's invalid-span fixtures (`minMove` 45 → 81) and the problem text
- [x] `validateSpan` bound and the `MinMoveInvalid` code comment; `enUS.json` `min_move_invalid` text
- [x] `randomSpanProblems` bound and problem text
- [x] Protocol § C: the validation bound and the pinned Direction text
- [x] Spec § "Each move" and § Validation amended (Direction steps, the Clamp paragraph, the bound; dated, Jeff's call), and the anti-goal on moves smaller than the min move (the review: it names both exceptions, the farther-limit move and the first move from outside the range; Size notes the farther-limit move draws no size)
- [x] QA plan: case 15 step 3 (`minMove` 81), case 18's row (Min move 101), the "at most half the range" note in case 22, and the new dialog case (Min move 70 on 0–100 saves, reloads, uploads with `skipped: []`)
- [x] Gates in both projects (prettier, lint, build, full test suites) and the per-commit review (Vue 1647 passed, API 1546 passed; review: no Critical, one Important doc claim fixed, doc minors fixed)
- [x] Pre-push review (`/pr-review-toolkit:review-pr`): no Critical or Important on this branch. Fixed: the API's range-0 and `NaN` min move tests; one `brokenServoSpan` fixture for the converter's broken-span tests, proven broken by the `SPAN_PARAMETERS_INVALID` test; the dialog's refused row on 20–80 (61), so a fixed cap at 100 can't pass (each mutation-verified); this file's 422 claim (a refused span is skipped and reported); the dev-firmware window documented here, in `PLAN.md` and in the QA plan, with the ESP console line; `PLAN.md`'s release wording made consistent; spec and QA wording. Backlog: a shared boundary table for the dialog's and the converter's span checks. Sent to the AstrOs.ESP T-013 session (2026-12-06): three existing firmware tests can't pass unchanged, and its seeded-run test must start inside the range; T-013 amended its task and fixed both (ESP 08c7bc6, 1f2b63f).
- [x] By hand on a dev-DB copy: the new QA case, with Jeff
  QA walk with Jeff, 2026-12-07: the built API (this branch) on serial and Vite on the `/tmp/astros-span-upgrade` copy; AstrOs.ESP `develop` `b7806f4` (T-013 merged), `1.3.0-dev.187`, flashed on body and core. Case 38 passes, script `T-027 QA` (`s1796645cpD`):
  - Steps 1–3: the defaults (0–100, Min move 10, Max move blank), saved and read back as such.
  - Steps 4–7: no error at 70; at 101 the new message, and Save doesn't close the dialog; 100 clears it.
  - Steps 8–11: saved with `PUT /api/scripts 200`; the row reads `100|150|` with `"minPos":0,"maxPos":100,"minMove":70,"maxMove":null`; after a reload the bar ends "· move ≥70%" and the dialog shows the saved values.
  - Steps 12–13: `GET /scripts/upload?id=s1796645cpD 200`, only "Script upload started!", `skipped: []`, no `skipping random span` line; body acked 1.2 s later (`script_deployments`), core with it (it gets an empty script).
  - From the walk, to the Backlog: a new script's URL stays `/scripter/0` after it's saved (Jeff; the QA plan now says to save and reopen it for its id), and the API never reopens a closed serial port (a USB hub drop at the walk's start left it deaf until a restart).
- [x] § C diff against AstrOs.ESP once its T-013 lands (record the result). 2026-12-06, against T-013's branch (1f2b63f): prints nothing. After T-013 merged (ESP PR #69, `develop` b7806f4), against ESP `origin/develop`: prints nothing.
