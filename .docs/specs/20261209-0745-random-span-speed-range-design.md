# Random span speed range — design

Status: approved by Jeff (2026-12-09); task files next. Covers AstrOs.Server (API + Vue) and AstrOs.ESP (firmware).
Decisions marked **(Jeff)** came from Jeff in the brainstorming session. Decisions marked **(my call)** were made by the agent and are open to correction.

Amends the random span events design (`.docs/specs/20261022-0748-random-span-events-design.md`). That spec's non-goal "Random speed or acceleration: fixed per span (my call)" and its fixed-speed lines are replaced by this one.

## Intent

**The use: R2's holoprojectors.** The main reason random servo spans exist is to wander a holoprojector on R2's dome, with x and y each on its own servo and its own span **(Jeff)**.

**The problem: one speed reads as mechanical.** Today a random servo span carries one speed and one acceleration, fixed for the whole span. Every move runs at the same pace, which isn't as natural as it should be **(Jeff)**.

**The change.** A random servo span takes a speed range, Min and Max, and each move picks its own speed from it **(Jeff)**. Some drifts are lazy and some are quicker. Acceleration leaves the random dialog to make room and is always 0 for random spans **(Jeff)**.

**The timing.** It's the last change before cutting the release (AstrOs.ESP v1.3.0 and the server release) **(Jeff)**. Neither has shipped, so no deployed firmware reads random spans yet, and the message format can change in place now. After the release it would need a new command type.

## Goals

- **A speed range on random servo spans.** The servo dialog's Random mode shows Speed as a Min and a Max, like Position and Move.
- **A new speed for each move.** The firmware draws each move's speed evenly from the whole numbers between Min and Max **(Jeff)**. x and y draw separately, since they're separate spans.
- **A slow draw still finishes its move.** The firmware stretches each wait by the move's estimated travel time. The estimate uses the drawn speed, so a slow move arrives before the next one starts.
- **Acceleration 0 for every random span**, and no Acceleration field in the random dialog **(Jeff)**.
- **Saved spans keep working.** A span saved with one speed becomes Min = Max = that speed, so it plays exactly as before. The span's acceleration is dropped (see Constraints).
- **Ships in AstrOs.ESP v1.3.0 and the server release that goes with it.**

## Non-goals

- **Random acceleration**, or any acceleration setting on random spans. The message keeps an acceleration field, always sent as 0, so a future dialog change could use it without a firmware change.
- **A speed range on Single servo events.** Single mode keeps its one speed and one acceleration.
- **Coordinating x and y.** The two axes draw speeds independently. Jeff confirmed the playback below, including this.
- **GPIO spans and digital Maestro spans.** They toggle and have no speed.

## Anti-goals

- **A slow draw cut off mid-move.** If the travel estimate used anything but the drawn speed, a slow move would be redirected before it arrives.
- **Older firmware misreading the new message.** A dev board on firmware from before this change must refuse the new command, never read Min as the speed and Max as the acceleration.
- **A saved script that stops uploading after the upgrade.**

## Playback (confirmed by Jeff)

- A random servo span with Min 20 and Max 60: each move picks a speed from 20 to 60 and moves there at that speed. The wait after the move is the larger of the drawn gap and that move's travel time at that speed.
- Min 0 and Max 0: every move runs at unlimited speed, exactly as a span at speed 0 does today. This is the default for a new span.
- Min 40 and Max 40: every move runs at 40, exactly as a span at speed 40 does today.
- The holoprojector: x and y each wander on their own span, each move with its own speed.

## Speed values

**Speed 0 on a Maestro means unlimited**, faster than 255. So 0 can't sit inside a range. **Rule (Jeff: option A):**

- **Min 0 and Max 0** means unlimited, with no random speed. It's today's default, so existing spans at speed 0 carry over unchanged.
- **Otherwise both are whole numbers with 1 ≤ Min ≤ Max ≤ 255.**
- Any other pair is an error, including 0 mixed with a non-zero value.

Rejected: B, 1–255 only (every saved span at speed 0 would need a new value), and C, 0 as "fastest" above 255 (hard to explain, and the travel estimate has no number for unlimited).

## Approaches

1. **Change type 6 in place, keep the acceleration field (Jeff's pick).** 14 fields instead of 13. The server sends acceleration as 0, and the firmware keeps its acceleration handling, which is already built and tested. The field count changing is what makes this safe: the firmware parser requires exactly 13 fields (`ParseFields`, `parts.size() != count`), so a board on older firmware logs and skips the new command instead of misreading it. Saved spans get a one-time migration.
2. **Change type 6 in place, drop acceleration.** Still 13 fields: `…|maxMove|minSpeed|maxSpeed`. Leanest, but older firmware would accept it silently and read Min as the speed and Max as the acceleration. Eased moves would also need another message change later, which after the release means a new command type.
3. **A new command type 8, leaving type 6 alone.** That keeps compatibility, but nothing has shipped, so there is nothing to stay compatible with. Both repos would carry a dead type-6 path forever.

**Migration or code that reads both shapes:** a one-time migration of the stored payloads, rather than code that reads both shapes. Reading both would put the old shape in every reader: the API's conversion and checks, and the dialog's form **(my call, inside Jeff's pick)**.

## Design

### Wire format (`.docs/protocol.md` § C, identical in both repos)

Type 6 becomes 14 fields:

```
6|delta|maestroIdx|channel|spanMs|minGapMs|maxGapMs|minPos|maxPos|minMove|maxMove|minSpeed|maxSpeed|accel
```

- The server always sends `accel` as `0`.
- A digital channel sends `minPos`, `maxPos`, `minMove`, `maxMove`, `minSpeed`, `maxSpeed` and `accel` as `0`, and the firmware ignores them (as today, one field more).
- Valid values, servo channels only, replacing `0 ≤ speed, accel ≤ 255`:
  - `minSpeed = maxSpeed = 0`, or `1 ≤ minSpeed ≤ maxSpeed ≤ 255`
  - `0 ≤ accel ≤ 255` (the firmware keeps accepting any acceleration in range, though the server sends only 0)
- Type 7 doesn't change. Types 0–5 don't change.
- Update the table row, the digital-channel bullet, the valid-values list and the servo move rule (below) in both repos' copies.

### Firmware (AstrOs.ESP)

- **Parse 14 fields** (`RandomCommands.cpp`, `MAESTRO_RANDOM_FIELDS`). `RandomMaestroCommand` carries `minSpeed` and `maxSpeed` in place of `speed`. A 13-field type 6 is now a field-count error.
- **Validate** with the speed rule above in `RandomServoFieldsValid`. Admission (`RandomSpanAdmission.cpp`) flags a digital span with any non-zero servo field, now including `minSpeed` and `maxSpeed`.
- **Per move** (`RandomSpanTable::Collect`): pick the target, then draw the speed uniformly from `[minSpeed, maxSpeed]`. Use the drawn speed for both the `SpanChange` sent to the Maestro and `MoveTravelMs`. The gap is still the larger of the drawn gap and the travel time.
- **No draw when Min = Max** **(my call)**. Then the random number sequence for a fixed-speed span is the same as today, so the existing seeded tests keep their expected targets and gaps, and only the new range tests need new expectations. Today's `UniformInt` already returns `lo` without drawing when `hi <= lo`, so drawing through it gives this. A test should pin it anyway.
- **The span-start log** reports the speed range: `speed %d-%d`.
- **Servo move rule** in the protocol doc gains one line: "**Speed:** each move's speed is a uniform whole number in `[minSpeed, maxSpeed]`; Min = Max uses that speed. The gap's travel estimate uses the drawn speed."

### Server data (AstrOs.Server API and Vue)

- **`RandomMaestroEvent`** becomes `{ channel, isServo, minGapMs, maxGapMs, minPos, maxPos, minMove, maxMove: number | null, minSpeed, maxSpeed }` in both `astros_api/src/models/scripts/events/random_maestro_event.ts` and `astros_vue/src/models/scripts/events/randomMaestroEvent.ts`. `speed` and `acceleration` are removed.
- **A migration, `m011_…` (the next number after develop's highest at merge time).** For each `script_events` row that is a Maestro random span (`end_time IS NOT NULL` and the Maestro `module_sub_type`): set `minSpeed` and `maxSpeed` to the stored `speed` (0 if absent), and remove `speed` and `acceleration` from `data`. Rows that already have `minSpeed` are left alone, so it's safe to re-run. A non-zero stored acceleration is dropped (see Constraints). Point Maestro events (`end_time IS NULL`) aren't touched.
- **The converter** (`script_converter.ts`, `randomMaestroAsString`) sends `minSpeed|maxSpeed|0` in place of `speed|acceleration`. Update its field-layout comment.
- **API validation** (`random_span_validation.ts`): the speed rule above replaces the per-field 0–255 check on `speed` and `acceleration`. It runs on the same path, with the same outcome, as the other span fields.
- **Other places that build or read the old payload**, which the typecheck will flag:
  - `useRandomSpanForm.ts`: its defaults, `SavedSpan`, `loadSpan` and the slow hint.
  - `AstrosGpioEventModal.vue` and `useEventConverter.ts`: both build `speed: 0, acceleration: 0` literals for the GPIO ↔ Maestro digital swaps.
  - The `sent` copy in `script_converter.ts` (around line 854) and its counterpart in `random_span_validation.ts`.
- **The smoke test** doesn't import `RandomMaestroEvent` and has no type-6 code (checked), so it shouldn't need changes. Still run its typecheck.

### The dialog (Vue)

Random mode, servo channel:

```
Time               Start [20  ]   End [25  ]
Gap (s)            Min   [0.1 ]   Max [1   ]
Range (%)          Min   [0   ]   Max [100 ]
Move Distance (%)  Min   [10  ]   Max [    ]  (optional)
Speed              Min   [0   ]   Max [0   ]
                   1 to 255, or 0 and 0 for unlimited
```

- The motion row becomes a speed row: legend, then Min and Max fields (`AstrosRandomSpanFields.vue`, `randomSpanFields/types.ts`), each a whole number from 0 to 255 like today's motion fields. The Acceleration field goes.
- **New spans default to Min 0 and Max 0.**
- **One error under the row** for a pair that breaks the speed rule (`spanRules.ts`, replacing `motion_out_of_range`). Wording is the builder's, in `enUS.json`, along the lines of "Speed must be 0 and 0 (unlimited), or whole numbers from 1 to 255 with Min no more than Max."
- **The "fewer if the servo is slow" hint** shows when the speed isn't unlimited (Min or Max non-zero), where today it shows for a non-zero speed or acceleration.
- **The servo modal's random save** (`AstrosServoEventModal.vue`) writes `minSpeed` and `maxSpeed`. Single mode is unchanged.
- **`spanRules.contract.spec.ts`** reads the API's limits from source. Keep it pinning the motion maximum, and extend it if the speed rule adds a constant.

## Constraints

- **Before the release.** Both sides land before v1.3.0-RC.1. The release regression's random-span bench runs on the new format.
- **Bench boards and the format change, both ways.** Script uploads aren't gated by firmware version: the server's floor (`FirmwareConfig.MINIMUM_FIRMWARE_VERSION`) gates only config sync. That's acceptable, since no released firmware reads random spans. Put both cases in the bench steps:
  - **New server, old firmware.** A board on pre-change dev firmware logs and skips every Maestro random span until it's reflashed: servo spans and digital toggles alike, because the field-count check covers every type-6 command. A quiet digital channel there is this, not a separate bug.
  - **New firmware, old scripts.** Scripts persist on the board's SD card. After reflashing, every script uploaded before the change still holds 13-field type-6 commands, and those spans log and skip until the script is uploaded again. Re-upload after flashing.
- **Dropped accelerations.** A saved span with a non-zero acceleration loses it in the migration, so its moves start and stop at full speed. Random spans haven't shipped (ESP's last tag is v1.2.2, and server `main` doesn't have them), so only dev and QA databases can hold one. **(Jeff)** chose acceleration 0 for random spans.
- **Invalid spans are skipped, not refused.** Since T-026, a point event that can't be converted refuses the whole upload with a 422, but a span that breaks a rule is still skipped: it's sent as a buffer, the rest of the script uploads, and the dialog shows the skipped-span warning. Jeff kept spans best-effort at T-026. A span that fails the new speed rule takes that same path. This change doesn't alter it.
- **The migration can't be allowed to fail on one bad row.** A failed migration restores the backup and leaves the server read-only, and every boot retries it. So the migration skips and logs any row whose `data` isn't valid JSON, or isn't an object (a `json_valid` guard in SQL, or a `try` around `JSON.parse` in TypeScript), rather than failing.
- **The protocol doc is shared.** `.docs/protocol.md` § C must stay identical in both repos.
- **Restored backups.** A backup from before the change must still come through the migration when restored (check how `dal/backup.ts` restores, and that migrations run after).

## QA

- **Server QA plan** (`.docs/qa/random-span-events.md`): update the cases that type Speed and Acceleration, the expected payload strings (`"speed":0,"acceleration":0` becomes `"minSpeed":0,"maxSpeed":0`) and the "Speed 256" error row. Add cases for a range (20 to 60 saves and reopens as 20 to 60), the speed rule's errors (0 and 50, 60 and 20, 0 and 256), and the migration (a span saved before the upgrade reopens with Min = Max = its old speed).
- **Firmware bench, joint with the server:** a random servo span with Min 20 and Max 80 on the bench head. **Pass:** moves visibly vary in speed, and none is cut off before arriving. A Min 0, Max 0 span moves at full speed as before. The start log reads `speed 20-80`.
- **AstrOs.ESP's QA plans.** The release regression (`.docs/qa/release-regression.md`, in AstrOs.ESP only) runs the random-span cases from AstrOs.ESP `.docs/qa/random-span-events.md`. That plan needs updating, or the regression's random-span bench fails for no real reason:
  - Its preconditions insert span rows by SQL in the old `speed` / `acceleration` shape, copied from the server's QA case 8. After the migration, an old-shape row inserted by hand is skipped on upload (`minSpeed` isn't an integer). Every such SQL recipe moves to `minSpeed` / `maxSpeed`, in both repos.
  - The expected start log `… speed S, accel A` becomes the speed range.
  - The case "Speed 0, accel 3" can no longer be produced, because the server always sends acceleration 0. Drop it from the bench. The firmware's acceleration math stays covered by its native tests.
  - Add the speed-range bench above.

## Left to the builder

- How the work splits into tasks, and the order. One rule: develop shouldn't sit for long with the API and the dialog on different payload shapes, and no release is cut between those merges.
- Whether the migration is SQL (`json_set` / `json_remove`) or TypeScript, and its `down` (m010 has one, for the convention).
- The firmware's struct field names and the order of the per-move draws (target, speed, gap), as long as the tests pin it.
- Locale wording and the legend text.
- Test updates in both repos: `astros_random_commands_tests.cpp`, `astros_random_span_admission_tests.cpp`, `astros_random_effects_tests.cpp`; `random_span_validation.test.ts`, `script_converter*.test.ts`; `spanRules*.spec.ts`, `spanSummary.spec.ts`, `useEventConverter.spec.ts`, the random-span form and fields tests, and the stories.
