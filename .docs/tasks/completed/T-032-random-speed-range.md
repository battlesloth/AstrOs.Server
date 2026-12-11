# T-032: Give random servo spans a speed range

<!-- File: .docs/tasks/completed/T-032-random-speed-range.md (completed 2026-12-11; PR #157, with AstrOs.ESP PR #70). Branch: feature/T-032-random-speed-range. PR title: "T-032: Give random servo spans a speed range". -->

## Context

- **Where it came from.** Jeff, 2026-12-09, the last change before the release. Random servo spans mostly wander R2's holoprojectors, x and y each on its own span. At one fixed speed every move runs at the same pace, which isn't natural enough. A span now takes a speed range, and the firmware draws each move's speed from it.
- **Spec.** `.docs/specs/20261209-0745-random-span-speed-range-design.md` (approved by Jeff, 2026-12-09). It amends `.docs/specs/20261022-0748-random-span-events-design.md`, whose non-goal "Random speed or acceleration: fixed per span" it replaces.
- **Jeff's calls (2026-12-09):**
  - each move draws a new speed (firmware);
  - acceleration is always 0 for random spans, and the random dialog drops the field;
  - **speed 0 (unlimited) only as a pair:** Min 0 and Max 0 means unlimited; any real range is 1–255; mixing 0 with a non-zero value is invalid;
  - type 6 grows to 14 fields and keeps the acceleration field, and saved spans are migrated (the spec's approach 1).
- **The firmware's half.** AstrOs.ESP **T-014** (`.docs/tasks/T-014-random-speed-range.md` there) parses 14 fields, enforces the speed rule and draws the speed per move. Its bench (its QA case 13) runs during this task's QA walk.
- **Why one server task.** The API and the dialog read and write the same stored payload, so splitting them would leave develop with the two on different shapes between merges.
- **What the server does today:**
  - **Models:** `RandomMaestroEvent` has `speed` and `acceleration`, in `astros_api/src/models/scripts/events/random_maestro_event.ts` and `astros_vue/src/models/scripts/events/randomMaestroEvent.ts`.
  - **API:**
    - `randomSpanProblems` (`astros_api/src/scripting/random_span_validation.ts`) integer-checks `speed` and `acceleration` through its `sent` record, and range-checks each against `MAX_MOTION` (255).
    - The converter builds a `sent` copy of the payload (`script_converter.ts`, around line 854) and encodes it in `randomMaestroAsString` (around line 893).
  - **Vue:**
    - `validateSpan` (`astros_vue/src/utils/spanRules.ts`, around line 520) raises `SpanFieldError.MotionOutOfRange`.
    - `useRandomSpanForm.ts` defaults both to 0, loads and saves them, and shows the slow hint for a non-zero speed or acceleration.
    - `AstrosRandomSpanFields.vue` draws the motion row (slot `'motion'`, `motionField`, `${g}.motion_*` keys).
    - `AstrosServoEventModal.vue` (around lines 134–145) writes the random payload.
    - `AstrosGpioEventModal.vue` and `useEventConverter.ts` build `speed: 0, acceleration: 0` literals for the GPIO ↔ Maestro digital swaps.
  - **Validation behavior:**
    - A span that breaks a rule is skipped at upload: it's sent as a buffer, reported in `skipped`, and the dialog warns (T-010; since T-026 only point events refuse the upload).
    - Saving a script checks span structure, not payload fields (T-009).
  - **Migrations.** develop's highest migration is `m010_add_maestro_release_ms`. Migrations are registered in `dal/database.ts` (`PRODUCTION_MIGRATIONS`) and exported from `dal/migrations/index.ts`. A Maestro random span row is `end_time IS NOT NULL AND module_sub_type = 104`.
- **Tests and QA.**
  - Tests: `random_span_validation.test.ts`, `script_converter.test.ts`, `script_converter.integration.test.ts`, `script_repository.test.ts` and `script_event.test.ts` (API); `spanRules.spec.ts`, `spanRules.contract.spec.ts`, `AstrosServoEventModal.spec.ts`, `AstrosGpioEventModal.spec.ts`, `useEventConverter.spec.ts` and the span-fixture specs (Vue).
  - QA: `.docs/qa/random-span-events.md` (cases 1–54).

## Contract (pinned — do not change)

- **§ C, the same text in both repos** (AstrOs.ESP T-014 makes the same edits to its copy):
  - Below the "Added 2026-10-22" line, add: "Type 6 grew to 14 fields on 2026-12-09, before any release carried it (spec: AstrOs.Server `.docs/specs/20261209-0745-random-span-speed-range-design.md`)."
  - **Table row 6:** `6|delta|maestroIdx|channel|spanMs|minGapMs|maxGapMs|minPos|maxPos|minMove|maxMove|minSpeed|maxSpeed|accel` (14 fields).
  - **Type 6, servo channel**, a new last sentence: "The server always sends `accel` as `0`."
  - **Type 6, digital channel:** "The server sends `minPos`, `maxPos`, `minMove`, `maxMove`, `minSpeed`, `maxSpeed` and `accel` as `0`, and firmware ignores them."
  - **Valid values, servo channels only:** `0 ≤ speed, accel ≤ 255` is replaced by two bullets:
    - `minSpeed = maxSpeed = 0` (unlimited), or `1 ≤ minSpeed ≤ maxSpeed ≤ 255`
    - `0 ≤ accel ≤ 255`
  - **Servo move rule**, a new bullet after Size: "**Speed:** each move's speed is a uniform whole number in `[minSpeed, maxSpeed]`, drawn after the target and before the gap. `minSpeed = maxSpeed` draws nothing and uses that speed. The move and its travel estimate both use the drawn speed."
  - **Gap after each move** reads: "the larger of a uniform draw in `[minGapMs, maxGapMs]` and the estimated travel time for that move at its drawn speed."
- **The payload**, in both models: `RandomMaestroEvent { channel, isServo, minGapMs, maxGapMs, minPos, maxPos, minMove, maxMove: number | null, minSpeed: number, maxSpeed: number }`. `speed` and `acceleration` are gone.
- **The wire encoding** (`randomMaestroAsString`): a servo channel sends `minPos|maxPos|minMove|maxMove ?? 0|minSpeed|maxSpeed|0` after `maxGapMs`; a digital channel sends seven `0`s.
- **API validation** (`randomSpanProblems`):
  - `sent` integer-checks `minSpeed` and `maxSpeed` in place of `speed` and `acceleration`, so a missing one gives `minSpeed undefined is not an integer`.
  - The range check is one message: `minSpeed ${minSpeed} and maxSpeed ${maxSpeed} break minSpeed = maxSpeed = 0 or 1 ≤ minSpeed ≤ maxSpeed ≤ 255`.
  - `MAX_MOTION` keeps its name and value; `spanRules.contract.spec.ts` reads it. Its comment becomes "the Maestro's 0–255 speed range".
- **The migration `m011_random_span_speed_range`** (`migration_m011`, file `dal/migrations/m011_random_span_speed_range.ts`):
  - **Rows:** `end_time IS NOT NULL AND module_sub_type = 104`. Freeze the literal, as m010 freezes its default.
  - **Per row:**
    - `data` that doesn't parse, or isn't a plain object, is left unchanged and named in one `logger.warn` (row ids). It must never fail the migration: a failed migration restores the backup and leaves the server read-only, retried on every boot.
    - An object that already has a `minSpeed` key is left unchanged, so it's safe to re-run.
    - Otherwise `minSpeed` and `maxSpeed` are both set to `speed` (`?? 0`), and `speed` and `acceleration` are deleted. Every other key is kept.
  - **Atomic.** All updates run in one `db.transaction()`.
  - **`down`** (tests only; production never migrates down): for rows with `minSpeed`, set `speed` to `minSpeed` and `acceleration` to 0, and delete `minSpeed` and `maxSpeed`.
- **Vue names:**
  - `SpanFields` replaces `speed?` and `acceleration?` with `minSpeed?: number; maxSpeed?: number`.
  - `SpanFieldError.SpeedRangeInvalid = 'SPEED_RANGE_INVALID'` replaces `MotionOutOfRange`, with the comment "not minSpeed = maxSpeed = 0, nor whole numbers with 1 ≤ minSpeed ≤ maxSpeed ≤ 255". `MOTION_MAX` keeps its name.
  - `RandomSpanForm` replaces `speed` and `acceleration` with `minSpeed: NumberInput; maxSpeed: NumberInput`.
- **The dialog:**
  - The motion row becomes the speed row: legend key `servo_event.speed_legend`, "Speed (1 to 255, or 0 and 0 for unlimited)"; fields `span-min-speed` and `span-max-speed`, labeled with the existing `servo_event.min` and `servo_event.max`, step 1, min 0, max 255; error slot `'speed'`.
  - The error key is `servo_event.span_errors.speed_range_invalid`: "Speed must be 0 and 0 (unlimited), or whole numbers from 1 to 255 with min no more than max."
  - Remove `motion_legend`, `motion_speed`, `motion_acceleration` and `span_errors.motion_out_of_range`.
  - New spans default to Min 0 and Max 0.
  - The slow hint shows for `kind === 'servo' && (isNonZero(minSpeed) || isNonZero(maxSpeed))`.
- **What doesn't change:**
  - Single servo events: `MaestroEvent`, the Single fields and type 1;
  - GPIO spans and type 7;
  - the skip-and-report path for invalid spans;
  - save-time span validation (T-009);
  - every other span rule.

## Task

- **Docs.**
  - Make the pinned § C edits in `.docs/protocol.md`.
  - In the random span events spec, mark its fixed-speed non-goal and its speed and acceleration lines as replaced by the new spec, with a pointer to it.
- **API:**
  - the model;
  - `randomSpanProblems` and its doc comment ("its six servo fields" becomes seven);
  - the converter's `sent` copy, `randomMaestroAsString` and its field-layout comment;
  - the migration, its export and its `PRODUCTION_MIGRATIONS` entry, plus `dal/database.test.ts` if it pins the list;
  - the test fixtures that build `RandomMaestroEvent`.
- **Vue:**
  - the model, `spanRules.ts`, `useRandomSpanForm.ts` and `randomSpanFields/types.ts`;
  - `AstrosRandomSpanFields.vue`: rename `motionField` to `speedField` with the same limits, and update its header comment;
  - `AstrosServoEventModal.vue`, `AstrosGpioEventModal.vue` and `useEventConverter.ts`;
  - `enUS.json`, and the stories (`AstrosRandomSpanFields`, `AstrosServoEventModal`, `AstrosGpioEventModal`).
- **Tests (TDD where the code is logic; the field row is UI layout).**
  - **Migration** (`m011_random_span_speed_range.test.ts`, following m010's test; spy on `logger` via `src/logger.js`, the specifier the migration imports):
    - **`rewrites a servo span`:** a span `{…,"speed":30,"acceleration":5}` becomes `minSpeed 30, maxSpeed 30`, with no `speed` or `acceleration` key and every other key equal.
    - **`defaults a missing speed`:** a span without `speed` becomes 0 and 0.
    - **`leaves points and GPIO spans alone`:** a Maestro point event (`end_time` null) and a GPIO span, each byte-for-byte unchanged.
    - **`is safe to re-run`:** running `up` twice gives the same rows; a row that already has `minSpeed` is unchanged.
    - **`skips unreadable data`:** span rows with data `not json` and `[1]`. `up` resolves, both rows are unchanged, and `logger.warn` was called once, naming both ids.
    - **`down restores the old shape`:** `speed` = `minSpeed`, `acceleration` 0, no `minSpeed` or `maxSpeed`.
  - **Validation:**
    - (0, 0), (1, 1), (20, 60) and (1, 255) pass;
    - (0, 50), (50, 0), (60, 20) and (1, 256) give the pinned range message;
    - `minSpeed` 1.5 gives `minSpeed 1.5 is not an integer`;
    - an old-shape payload (`speed`, `acceleration`, no `minSpeed`) gives `minSpeed undefined is not an integer` and `maxSpeed undefined is not an integer`;
    - a digital span with garbage speed fields passes.
  - **Converter:**
    - a servo span encodes 14 fields ending `|20|60|0;`;
    - a digital span ends in seven `0`s;
    - **an old-shape stored payload is skipped as `ParametersInvalid`**, naming `minSpeed`. That's the stale browser tab, or a span row inserted by hand in the old shape.
  - **`spanRules`:**
    - `SpeedRangeInvalid` for the same pairs as the API, and for a blank (`undefined` or `NaN`) Min or Max;
    - `spanRules.contract.spec.ts` still matches `MAX_MOTION`.
  - **`useRandomSpanForm`:**
    - a new span is 0 and 0;
    - `{minSpeed: 20, maxSpeed: 60}` loads and saves back unchanged;
    - **an old-shape payload loads with blank speed fields and `SpeedRangeInvalid`, without throwing**;
    - the slow hint is off for (0, 0) and on for (20, 60).
  - **Modals and converter:**
    - the servo modal's random save writes `minSpeed` and `maxSpeed` and no `speed` or `acceleration` key;
    - a GPIO → Maestro digital swap (`AstrosGpioEventModal`, `useEventConverter`) builds `minSpeed: 0, maxSpeed: 0`.
- **QA** (`.docs/qa/random-span-events.md`):
  - Update every step and expected payload that names Speed or Acceleration for a random span:
    - case 8's SQL shape;
    - the Random-mode case around line 301 and its payload;
    - the Speed 30 case around lines 316–331;
    - the "Speed 256" error row, which becomes the new error;
    - the digital payload around line 592;
    - the hint's list around line 824.
  - Write the cases against the QA database's own lanes ("QA steps match config"). Add:
    - **55. A speed range saves and reopens.** Min 20 and Max 60 save, and reopen as 20 and 60. The stored payload has `"minSpeed":20,"maxSpeed":60` and no `speed` or `acceleration`.
    - **56. The speed rule.** Each pair 0 and 50, 60 and 20, and 0 and 256 shows the error under the Speed row, and Save stays disabled.
    - **57. Saved spans carry over.** On a copy of the QA database taken before T-032's API first runs, each servo span reopens with Min = Max = its old speed. The server log shows no `m011` warning.
    - **58. Joint bench with AstrOs.ESP T-014.** Run its QA case 13 on a board flashed with T-014, after re-uploading the script.
  - In PLAN.md's Status, add one line: from T-032 on, spans inserted by SQL use `minSpeed` / `maxSpeed`.

## Acceptance criteria

- [ ] The payload, wire encoding, validation and migration match the Contract.
- [ ] The dialog shows Speed Min and Max with no Acceleration in Random mode, with the pinned defaults, error and hint.
- [ ] Single mode, GPIO spans and the skip-and-report path are unchanged.
- [ ] § C carries the pinned text, the same as AstrOs.ESP T-014's.
- [ ] QA plan updated as listed.
- [x] QA walk (human-gated): cases 55–58 and the updated cases pass. (2026-12-10: 55–58, 16–18 and 35 pass; 8 and 10 not walked, since they need a script planted by SQL and `script_converter.test.ts` pins both strings.)

## Out of scope

- **The firmware.** AstrOs.ESP T-014 owns it, along with its QA plan and release regression.
- **Random or per-span acceleration in the dialog.** The wire field stays and is always 0.
- **A speed range on Single servo events.**
- **Code that reads both payload shapes.** The migration converts once; an old-shape payload that turns up later is skipped with a named reason, as the tests pin.
- **Making save-time validation check payload fields.** It checks structure (T-009); that is unchanged.

## Verification

- **API:** in `astros_api`, `npx vitest run src/dal/migrations/m011_random_span_speed_range.test.ts src/scripting` is green, then the full `npx vitest run` and `npm run build`.
- **Vue:** in `astros_vue`, `npx vitest run src/utils src/composables src/components/modals/scripter` is green, then the full `npm run test:unit -- --run` and `npm run build`.
- **Smoke test:** in `astros_smoke_test`, `npm run typecheck` (it imports API models).
- **No leftover keys:** `grep -n "motion_" astros_vue/src/locales/enUS.json` prints nothing.
- **§ C matches the firmware.** With AstrOs.ESP on T-014's branch (or develop after it merges), `diff <(sed -n '/^## C\./,/^## D\./p' .docs/protocol.md) <(sed -n '/^## C\./,/^## D\./p' ../AstrOs.ESP/.docs/protocol.md)` prints nothing.
- **The migration on real data.** Copy the QA database (`/tmp/astros-span-upgrade`) to a scratch path, and start the built API on the copy. `sqlite3 <copy> "select id, data from script_events where end_time is not null and module_sub_type = 104"` shows `minSpeed` / `maxSpeed` and no `speed` / `acceleration`. The log shows no `m011` warning. The original copy stays at m010, so develop's server can still open it.
- **QA walk (human-gated):** cases 55–58 and the updated cases, with ESP T-014 flashed for 58.

## Failure-mode inventory

The migration rewrites stored data, and a failed or half-done migration has crash-recovery consequences (T-016: restore the backup and go read-only).

**1. Error coverage**

| Call | Error / condition | Response |
|------|-------------------|----------|
| `JSON.parse(row.data)` | throws (not JSON) | leave the row; collect its id for the warning |
| `JSON.parse(row.data)` | parses to an array, number, string or `null` | same: not a plain object |
| `obj.speed` | missing or `null` | `?? 0` gives 0 and 0 |
| `obj.speed` | not a whole number in range (a hand edit) | copied as-is; the converter skips the span later with a named reason |
| `obj.minSpeed` | present (re-run, or a row saved by the new dialog) | row left unchanged |
| the `UPDATE` inside the transaction | throws (disk full, I/O) | the transaction rolls back, so no row changes, and the migration fails as any other would (T-016 path) |

**2. Crash-recovery matrix**

| After step | Rows | Migration recorded | Next boot | Status |
|------------|------|--------------------|-----------|--------|
| Before the transaction commits | old shape (the journal rolls back) | no | upgrade: restore the backup, re-run; fresh install: re-run on old shape | consistent ✓ |
| Commit, before Kysely records it | new shape | no | upgrade: restore the backup (old shape), re-run; fresh install: re-run, every row has `minSpeed`, skipped | consistent ✓ |
| Recorded | new shape | yes | nothing | consistent ✓ |

## Implementation checklist

<!-- Added when work STARTS (2026-12-10, native execution, after AstrOs.ESP T-014 381e255). Check off + commit as work proceeds. -->

- [x] API migration: the six `m011` tests (red), then `m011_random_span_speed_range.ts`, its export and its `PRODUCTION_MIGRATIONS` entry (green); `dal/database.test.ts` pins only the naming rules, so it needed no change. Added: registration order, `null` and a bare number as unreadable data, and a rollback test (a trigger aborts one row's UPDATE, and no row changes). Mutants caught: no `end_time` filter, no sub-type filter, no re-run guard, throw on unreadable, no transaction
- [x] API validation: the model, the speed-rule and old-shape tests (red), then `randomSpanProblems` and its doc comment (green)
- [x] API converter: 14-field servo, seven-0 digital and old-shape-skipped tests (red), then the `sent` copy, `randomMaestroAsString` and its layout comment (green); API fixtures updated
- [x] API commit (prettier, lint, build, vitest, smoke-test typecheck, per-commit review): 6c5aa6f2, then f933ca95 for the review's four minors (two comments, the `down` guard test, a full-text non-integer speed test)
- [x] Vue rules: the model, `spanRules` tests (red), then `SpanFields`, `SpeedRangeInvalid`, `validateSpan` and `spanMessages.ts` (green); the contract spec still reads `MAX_MOTION`
- [x] Vue form: `useRandomSpanForm` tests (red), then the composable and `randomSpanFields/types.ts` (green)
- [x] Vue modals and converter: servo-modal random save, GPIO → Maestro digital swaps (red), then `AstrosServoEventModal.vue`, `AstrosGpioEventModal.vue`, `useEventConverter.ts` (green)
- [x] Vue dialog row (UI layout, tests after): `AstrosRandomSpanFields.vue` speed row, `enUS.json` keys, stories; Vue fixtures updated
- [x] Docs: § C (same script as AstrOs.ESP T-014), the old random-span spec's replaced lines, the QA plan (updated cases, 55–58), the PLAN Status line on SQL inserts
- [x] Vue + docs commit (format, lint, build, vitest, per-commit review): the review's seven minors fixed before it (the walk on a T-032 copy so the QA copy stays at m010, case 8's and case 58's wording, the same speed pairs in both test tables, the old spec's sentence, a round-trip test that can fail, the speed inputs' attributes pinned; both new tests mutation-verified)
- [x] Verification: API and Vue suites and builds, smoke-test typecheck, no `motion_` keys, § C diff against AstrOs.ESP T-014, the migration on a scratch copy of the QA database (2026-12-10: API 1569/1569, Vue 2003/2003, both builds, smoke typecheck; `grep motion_` empty; § C diff empty; m011 via `initializeDatabase` on a scratch copy: backup-m010 line, success, a planted speed 30 / accel 5 became 30 / 30, every non-span row byte-identical, the original still at m010)
- [x] QA walk (human-gated): cases 55–58 and the updated cases, with AstrOs.ESP T-014 flashed for 58 (2026-12-10, with Jeff: the built API on a fresh T-032 copy, `/tmp/astros-span-t032`; both boards flashed with AstrOs.ESP T-014 8b6a473, `1.3.0-dev.194`. 57 steps 1–7 run by Claude before the API's first start (backup-m010 line, m011 success, no warning; the planted speed 30 / accel 5 became 30 / 30; no point with `minSpeed`), steps 8–10 by Jeff. 55, 56, 57, 16–18, 35 and 58 (AstrOs.ESP case 13) pass. 8 and 10 not walked: they need a script planted by SQL, and the converter tests pin both strings. During the walk Jeff renamed the random servo rows: Position (%) → Range (%), Move (%) → Move Distance (%), and the position error now starts "Range must be" (7d445558). The bench hub dropped once mid-walk; the API kept its port closed until restarted (Backlog: the API never reopens a closed serial port).)
