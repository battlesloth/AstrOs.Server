# T-022: Random mode in the servo and GPIO event dialogs

<!-- File: .docs/tasks/completed/T-022-span-dialog.md. Branch: feature/T-022-span-dialog. PR title: "T-022: Random mode in the servo and GPIO event dialogs". -->

## Context

- **Spec:** `.docs/specs/20261022-0748-random-span-events-design.md` § Scripter / Dialog, plus § Behavior / Validation.
- **Project:** PLAN.md § Random span events, Phase B. Needs T-021 (span rules).
- **What exists today:**
  - The data model: `ScriptEvent.endTime`, and the `RandomGpioEvent` and `RandomMaestroEvent` payloads (T-007).
  - The API converts spans (T-008) and validates them (T-009).
  - Nothing in the scripter creates a span yet, so spans exist only as SQL inserts.
- **From T-021 (2026-12-03):**
  - In edit mode, always pass the edited event's id as `defaultSpanEnd`'s, `validateSpan`'s and (Single mode) `findOverlap`'s `ignoreId`. The event still sits on `start` in the store until Save (a point being switched to Random, or a span toggled Single → Random), so without it `defaultSpanEnd` returns `null` and Random can't be chosen.
  - `spanHintRange` assumes gaps above 0: show the hint only when `validateSpan` reports no time or gap error, or it renders `Infinity` or `NaN`. Pass it the length from grid-rounded start and end (as stored), not a raw `end − start` of off-grid typed values, which can be one step off.
  - `validateSpan` reads an emptied `v-model.number` input (`''`) as invalid. Turn an emptied max move into `null` (blank) before validating.
  - `MAX_GAP_LONGER_THAN_SPAN` (added 2026-12-03, Jeff) belongs under Max time between changes. A span shorter than the min gap reports it too, alongside `SPAN_SHORTER_THAN_MIN_GAP`, when the max gap is at least the min gap.
  - Single mode's `findOverlap` check: call it only with a finite time. Its result is unspecified otherwise, and an emptied input (`''`) would read as 0 s.
  - `validateSpan`, `defaultSpanEnd` and `findOverlap` throw on a caller or data bug, not on user input: an event they read (not one skipped by `ignoreId`) whose time isn't a number, and (`validateSpan`) a `kind` other than `'gpio'` or `'servo'`. They run in computeds, so a throw there is a bug to fix, not an error to show.
  - Snap Start and End to the 0.1 s grid (`Math.round(s × 10) / 10`) before writing them into the store, as the Contract's "on the 0.1 s grid" implies. Today's dialogs write a typed time as entered, and an off-grid span stays off-grid in memory until reload: T-024's body drag would then take its length from rounded times, and a store holding raw ones can put the saved end one step onto the next event (pre-push review, 2026-12-03).

## Contract (pinned — do not change)

- **The switch.** `AstrosServoEventModal.vue` (Maestro servo channels) and `AstrosGpioEventModal.vue` (ESP GPIO and Maestro digital channels) gain a **Single / Random** switch at the top.
  - Single is today's form, unchanged except for one check: a time on or inside a span on the channel shows an inline error and keeps Save disabled (`findOverlap(events, time, null, ignoreId)`, with the edited event's id in edit mode, so a span switched back to Single doesn't block itself; the message reuses the `OVERLAPS_EVENT` key). A channel without spans behaves exactly as today. (Amended 2026-12-03, Jeff, from the T-021 pre-push review: lane clicks round to 0.1 s, so a click just left of a bar opened the dialog on the span's start, and a typed time wasn't checked.) (Amended 2026-12-03, Jeff, from the T-022 pre-push review: Single's Save writes the time the check judges, on the 0.1 s grid, with an emptied time as 0 s. What is stored doesn't change, since the API rounded the typed time and turned `''` into 0 on save.)
  - The dialog opens as it does today: a click on an empty spot of the lane.
  - An existing span opens in Random mode.
- **Random defaults** (confirmed by Jeff, 2026-11-27):
  - start is the clicked time, and end is `defaultSpanEnd(…)` (T-021);
  - the gaps are the kind's floor to 1.0 s, with the max cut to the span's length as stored (the returned end minus the start rounded to 0.1 s, not a raw `end − start` of an off-grid start) when that is shorter than 1.0 s, and `defaultSpanEnd`'s `minLengthS` is the kind's floor (amended 2026-12-03, Jeff: a span's max gap may not be longer than the span);
  - for servos: position 0–100, min move 10, max move blank, and speed and acceleration 0.
  - If `defaultSpanEnd` returns `null`, the switch shows an inline error and Random can't be chosen. (Amended 2026-12-03, Jeff, from the QA walk: no message under the switch; Random is only disabled. Single mode's own overlap error explains the usual case, and a second message read as if the user were making a span.)
- **Switching an existing event's mode** keeps its start. Random → Single drops `endTime` and the random parameters. (Clarified 2026-12-03, Jeff, from the QA walk: "drops" is what a Save in Single writes; the open dialog keeps the Random form, and a switch back with the time unchanged restores it.)
- **Fields:**
  - Start and End, in seconds on the 0.1 s grid;
  - Min and Max time between changes, in seconds with 0.01 s steps;
  - servo only: Min and Max position (%), Min move (%), Max move (%, labelled optional), Speed and Acceleration (0–255).
- **What Save emits** is an event with `endTime` set and this payload:
  - GPIO: `RandomGpioEvent { minGapMs, maxGapMs }`;
  - servo: `RandomMaestroEvent { channel, isServo: true, minGapMs, maxGapMs, minPos, maxPos, minMove, maxMove: number | null, speed, acceleration }`;
  - Maestro digital: `RandomMaestroEvent` with `isServo: false`, the gaps, and the other fields at 0 / `null`.
  - Gaps are converted with `Math.round(s × 1000)`. A blank max move is `null`, never 0.
- **Validation:** `validateSpan` (T-021) runs on every input. Each `SpanFieldError` shows inline under its field, and Save stays disabled while there are any.
- **The hint line:** "About N–M moves over T s" for servos and "About N–M changes over T s" for GPIO, from `spanHintRange`. A servo whose speed or acceleration is non-zero adds "fewer if the servo is slow".
- **i18n:** every string comes from `enUS.json`, under `modals.servo_event.*` and `modals.gpio_event.*`, with one key per `SpanFieldError`. No new copy repeats the hardcoded "Event time cannot be larger than…" text.
- **a11y:**
  - every input has a `<label for>`;
  - the switch is a labelled radio group or toggle;
  - errors use `role="alert"`;
  - focus moves to the first Random field when the mode changes.

## Task

- **Both dialogs:** the switch, the fields, validation, the hint, and emitting the payload as pinned. A shared child component, e.g. `AstrosRandomSpanFields`, is the builder's call. Follow the Vue naming memory: a camelCase folder, and an `Astros<Domain><Type>` name.
- **`ScripterView.vue` and `stores/scripter.ts`:** creating, editing and saving a span the same way as a point event. Clicking an existing span opens its dialog in Random mode. Until T-023 lands, a span renders as the existing point box at its start.
- **Specs:** both dialogs' component specs cover:
  - switching modes;
  - the defaults and the `null` default (Random disabled, with no message under the switch; amended 2026-12-03, Jeff), and the default max gap cut to a span shorter than 1.0 s;
  - Single mode's overlap error, and none on a channel without spans;
  - each field's inline error;
  - the emitted payload: integer ms gaps, `maxMove: null`, and `endTime`.
- **Storybook:** a Random story for each dialog (servo, ESP GPIO, Maestro digital).
- **QA:** `.docs/qa/random-span-events.md` gains the dialog cases: create, edit, switch modes, each error, the hint, a default span shorter than 1.0 s, and a click just left of a bar (Single mode's overlap error).

## Acceptance criteria

- [x] A span is created and edited through the dialogs (GPIO, Maestro digital, servo), and it saves and reloads with the same values. The API accepts it, with no 400.
- [x] The specs cover the cases above. Mutation: emit gaps in seconds rather than ms, and the payload test fails.
- [x] The stories render, and every string is from `enUS.json`.
- [x] Single mode refuses a time on or inside a span with the inline error, and behaves as before on a channel without spans (amended 2026-12-03).
- [x] Random's default max gap fits a default span shorter than 1.0 s, so the dialog opens without an error (amended 2026-12-03).
- [x] The QA cases are added.

## Out of scope

- The bar (T-023), drag and resize (T-024), and channel swap (T-025).
- Firmware behaviour.

## Verification

- `cd astros_vue && npx vitest run`; `npm run format && npm run lint`; `npm run build`; `npm run storybook` (the new stories).
- **By hand on the dev DB copy:**
  1. Create one span of each kind.
  2. Save, reload and edit each one.
  3. Upload. The API log has no span-skip warning, and `GET /api/scripts?id=…` shows `endTime` and the payload.

## Implementation checklist

Builder's choices (2026-12-03):

- **Shape.**
  - The logic both dialogs share lives in `composables/useRandomSpanForm.ts`: mode, form state, `validateSpan` errors, defaults, the room check, the hint, Single mode's overlap check, and the grid-snapped times and ms gaps for Save.
  - Two presentational children, each in its own folder under `components/modals/scripter/` with its stories:
    - `eventModeSwitch/AstrosEventModeSwitch.vue`: the Single / Random radio group;
    - `randomSpanFields/AstrosRandomSpanFields.vue`: the fields, their inline errors and the hint.
  - The barrel (`modals/scripter/index.ts`) exports only the dialogs: the children are used only inside them.
  - Each dialog builds its own payload, so the three payloads read as the Contract pins them. The i18n group follows the kind: `servo` → `modals.servo_event`, `gpio` → `modals.gpio_event`.
- **The channel's events.** Both dialogs gain a required `channelEvents: TimedEvent[]` prop: left out, it would turn every check off. `ScripterView` passes the selected event's channel events from the store. The edited event's id is always passed as `ignoreId`: in add mode the new event's id isn't in the list yet, so it skips nothing.
- **TEST mode** (the channel Test button) has no switch and no overlap check. It sends one command, which a span can't be, and it has no time field.
- **No room.** When `defaultSpanEnd` returns `null` for the Single time, the Random radio is disabled (Single mode only), with no message under the switch (Jeff, 2026-12-03, from the QA walk; the first build showed "There's no room for a random span at this time." there).
  - This happens when the time is inside a span, on a span's start, on another point, or at 600, and an emptied time counts as no room.
  - Inside a span or on its start, Single mode's own overlap error explains it. On a point, at 600, or with an emptied time, nothing does. Jeff accepted that: a user who is stumped can ask on Discord.
- **Switching.**
  - A switch to Random takes the start from the Single time (snapped to the grid) and fills the other fields with the defaults, unless the time field still holds the start Random → Single put there (below).
  - Random → Single puts the start back in the time field. A Save in Single drops the random values, as the Contract says, and Close still reverts an edit.
  - **Switching back to Random restores it as it was** when the time field still holds the start Random → Single put there, a time typed away and back included, and an off-grid start stays as typed until Save snaps it (Jeff, 2026-12-03, from the QA walk). A changed time gets the defaults from the new time, since the old end and gaps were sized for the old start. The first build gave the defaults on every switch: in the walk, Single → Random on a 21–25 s span showed End 26 (21 + 5), and typing End 25 back and saving quietly replaced the span's Max move 40 and Speed 30 with the defaults. The no-room guard still comes first, so Random can be chosen exactly when its radio is enabled.
  - Single mode's own fields (position, speed, acceleration, state) keep their values across switches. A span opened in Random gets their usual defaults: a span payload has no `position` or `setHigh`.
  - Focus moves to the first field of the form just shown: Start in Random, the time field in Single. It moves on a switch, not when the dialog opens.
- **Layout.**
  - Start | End on one row. Then a fieldset per pair (time between moves or changes, position, move), each with a legend and Min | Max labels. Then a fieldset for speed and acceleration, its legend giving the range, with Speed | Acceleration labels.
  - Each error sits under its field. A pair-wide code goes under its row: `OVERLAPS_EVENT` (start and end), `POSITION_RANGE_INVALID`, `MOTION_OUT_OF_RANGE`. `SPAN_SHORTER_THAN_MIN_GAP` goes under Min, as `MAX_GAP_LONGER_THAN_SPAN` goes under Max.
  - Inputs point `aria-describedby` at their errors and set `aria-invalid`, as T-015's release field does.
- **Copy.** The error keys live in `span_errors.*` in both groups; the GPIO group has only the codes a GPIO span can report. `MIN_GAP_BELOW_FLOOR` takes the floor and the range codes take 600 from the `spanRules` constants, so the copy can't drift from them. When the hint's two counts are equal it reads "About N moves" (a plural key), not "About N–N". "Fewer if the servo is slow." is a second sentence after the hint.
- **Known gap until T-024:** the existing box drag writes only `time`, so dragging a span's box (drawn as a point box until T-023) moves its start but not its end. Don't drag a span in the QA walk; T-024 replaces that drag for spans.
- **Known gap until T-025:** a channel swap can't convert a span (`useEventConverter` throws), which leaves the lane half-swapped and the page on "Swapping Channels…" until a reload. T-022 makes that reachable from the UI. Don't swap a lane that holds a span in the QA walk.
- Found while building (2026-12-03):
  - The GPIO dialog now initializes in setup, not `onMounted`, as the servo dialog does, so an existing span doesn't first draw the Single form.
  - Single mode's Save writes the time the overlap check judges (`singleSaveTime`): on the 0.1 s grid, and an emptied field as 0 s (Contract amended by Jeff, 2026-12-03). Before, both dialogs saved a typed time as entered (the API rounded it on save), and the GPIO dialog saved an emptied time as `''`. The check skipped an emptied time while Save wrote 0 s, so a span at 0 s didn't block it; the pre-commit review found that.
  - Speed and acceleration sit under a legend, "Speed and acceleration (0 to 255, 0 is unlimited)", with short labels. The existing long labels don't wrap (DaisyUI 5's `.label`), so two of them side by side overlapped.
  - The existing dialog stories used times like `5000` and `2000` (ms, not s). Past 600 s there is no room for a span, so Random would be disabled in all of them; they now use seconds.
  - Not changed, for Jeff: `styles.css` sets `.btn-primary`'s colours with `!important`, which overrides DaisyUI's disabled look. Every disabled primary button in the app looks enabled, including this Save and the Test modal's Run. Save is disabled; it just doesn't look it.

- [x] RED → GREEN: servo dialog spec: the switch, defaults, the cut max gap, no room, Single mode's overlap, each field's error, the hint, the payload (ms gaps, `maxMove: null`, `endTime`, snapped times), Random → Single, focus, TEST mode
- [x] RED → GREEN: GPIO dialog spec: the same for ESP GPIO and Maestro digital, with both payloads
- [x] i18n drift spec: every code a kind can report has its `span_errors` key (deleting a key fails it)
- [x] `ScripterView` passes `channelEvents` (`ScripterView.spans.spec.ts`: both dialogs, the right channel, an existing span opens in Random without an overlap with itself, a new span reaches the store and the timeline). The store needed no change.
- [x] Mutation sweep (2026-12-03): 32 mutants, all killed, including gaps emitted in seconds (the Acceptance mutant: 4 payload tests fail). The first pass left 3 survivors, which became tests: gaps that only rounding makes whole (2.01 s and 2.03 s), and the edited event on its own channel (a point switched to Random; a span opened in Random). Left as equivalent: the handler guards behind a disabled Save, the `!isTest` guard on loading a span (TEST mode never opens one), and deleting the Close revert (the dialog writes nothing before Save). Restoring a wrong value on Close is not equivalent; the pre-push review found it untested.
- [x] Stories: Random for servo, ESP GPIO and Maestro digital, plus servo with errors and a Single time inside a span. Checked in Storybook under the app's `winter` theme: the switch, the errors, the hint, and the focus ring on the switch.
- [x] QA cases 16–21 in `.docs/qa/random-span-events.md`
- [x] Vue gates, pre-commit review (2026-12-03). No Critical. Fixed:
  - Important: Single mode's emptied-time and off-grid bugs (above).
  - Minors fixed:
    - Random → Single with an edited start had no test; it now has one, mutation-verified.
    - QA case 18 named the span 21–26 (it is 21–25), and its Min move row would also raise Max move. Cases 16 and 17 had two steps that couldn't fail: a lane click "at about" a time, and the Low arrow before T-023.
    - The time error now clears on a mode change.
    - A span with no payload opens with errors instead of failing.
    - Comment drift: `channelEvents` and the hint gate.
    - A vacuous TEST-mode assertion.
    - The servo-only code set moved into its spec.
    - The Single radio now carries the no-room reason, because a disabled radio can't take focus. (Removed with the message by the QA-walk fix below.)
    - `ScripterView`'s computed now comes after the store.
  - 12 mutants against the fixes, all killed.
  - Declined: joining the hint and the slow note with a space (two whole sentences; fine for every Latin-script locale, and enUS is the only one).
- [x] By-hand Verification on a dev-DB copy (2026-12-03). Setup:
  - A copy of `.data/database.sqlite3`, migrated by the built API on boot (backup, then 9 and m010). Body GPIO ch 0 enabled as "QA gpio" in the copy only.
  - The built API on the bench's serial port, the Vue dev server, and a headless browser with a minted 1 h token.
  - Results:
    1. **Create one span of each kind.** QA gpio, Channel 6 (servo) and CH 1 Relay (Maestro digital), through the real dialogs, typing 10, 20 and 30 s.
       - The defaults were as in QA case 16, and so were the hints ("About 5–250 changes / 5–50 moves over 5 s.").
       - No alerts. Focus on Start.
       - The script save answered 200. The rows were `100|150|{"minGapMs":20,"maxGapMs":1000}`, `200|250|…"channel":6,"isServo":true…"maxMove":null…` and `300|350|…"channel":0,"isServo":false…`, so the API replaced `-1`.
    2. **Reload and edit.** Each box opened in Random with its saved values and no alerts.
       - GPIO: End 14, then Close, then reopen showed 15.
       - Servo: Start 21, Max move 40, Speed 30. The hint added "Fewer if the servo is slow.", and after a script save the row was `210|250|…"maxMove":40,"speed":30…`.
       - Drawing until T-023: a servo span shows as a point box with a red block (no arm, from the NaN rotation), and a GPIO span shows the Low arrow. No errors.
    3. **Upload.**
       - The reply was `{"message":"success","skipped":[]}`, with no `skipping random span` line in the API log.
       - `GET /api/scripts?id=…` showed each span's `endTime` and payload.
       - Both bench controllers acked within 1.4 s: body (master) and core (Ashoka) both have `script_deployments` rows.
       - The script was not run.
- [x] Pre-push `/pr-review-toolkit:review-pr` (2026-12-03): five agents. No Critical code bug.
  - **Contract.** Three agents flagged Single's Save going past "unchanged except for one check". Jeff amended the Contract rather than revert.
  - **Code fixed:**
    - A stored servo value that is missing or not a number loaded as a plausible 0, which Save would write as a real sweep. It now loads blank with its error. A missing max move is no maximum; one that isn't a number is an error.
    - `savedSpan()` returns `null` unless Random holds a span with no errors, which removes the five `!`.
    - The hint gate is a `Record` over every code.
    - `isRandom` is read-only outside the composable.
    - `channelEvents` is required.
    - The GPIO dialog chooses its payload before writing anything, and logs an unknown sub-type.
  - **Tests added:**
    - Close in edit mode, in both dialogs and through the view.
    - A stored max move round trip.
    - The view's edit-and-save path.
    - The hint gate for emptied and out-of-range times and gaps, and the singular hint.
    - Labels and raw keys, steps, and the 600 s message.
    - Row-wide `aria-invalid`, a row code shown once, and the time field's `aria-describedby`.
  - **Docs fixed:**
    - Case 16's query now filters by script; it would have printed the T-008 spans too.
    - Prose drift in QA, comments, stories and test names.
    - The swap gap (above).
    - Stories for the two children.
  - **Mutants:** 22 against the gaps and fixes, all killed.
  - **Declined:**
    - Moving the form types next to the composable: the component-folder convention keeps `types.ts` there, and the import is type-only.
    - Refusing negative Single times: they predate the branch and the Contract freezes Single (PLAN.md Backlog).
    - Typing a missing payload as `null`: it predates the branch.
    - The servo dialog's `maxTime` prop limiting Single only: no caller passes it.
- [x] Pre-commit review of the fix pass (2026-12-03). No Critical.
  - **Important.** The kind gate in `loadSpan` was untested. Had it broken, an ESP GPIO span's Save would have done nothing while the button looked enabled. Two fixes:
    - `savedSpan()` reads servo fields only for a servo span.
    - Save is disabled exactly when `savedSpan()` is null.
    - So the gate had no effect, and it was removed. A test saves an unchanged ESP GPIO span.
  - **600 s check.** The "Event time cannot be larger…" check judges the typed time again, as before T-022. With the snap first, 600.01–600.04 would have saved as 600, and the amendment's "what is stored doesn't change" would not have held.
  - **Tests added:**
    - A span with no `maxMove` key (no maximum, saved as `null`).
    - The hint staying for the codes the count doesn't use.
  - **QA:**
    - Where `<script id>` comes from.
    - A max move that isn't a number shows blank beside a message that says blank is fine.
  - **Mutants:** 9 against this pass. 8 killed. One equivalent: `savedSpan()`'s servo finiteness checks, since `validateSpan` already reports a missing servo value, so they only narrow the type.
- [x] QA-walk fix (2026-12-03, Jeff): switching back to Random restores it when the time is unchanged.
  - **Tests (RED first):**
    - Each dialog spec gained a restore test (the servo one saves and checks `endTime` 25 with `minMove` 7, `maxMove` 40, `speed` 30, the data the walk lost) and a changed-time test.
    - The servo spec also gained a time typed away and back. It replaces "switching back to Random gives the defaults again".
    - A new `composables/__tests__/useRandomSpanForm.spec.ts` covers a check the UI can't reach (a disabled radio fires no change): with no room at the time, Random stays unavailable even when the time is unchanged.
  - **Mutants:** 7, all killed:
    - no restore; restore whatever the time; `chooseSingle` not recording the start; restore leaving Single showing;
    - restore before the no-room guard, and no guard on a restore (the composable spec);
    - forgetting the start once the time moves away (only the typed-back test).
  - **Docs:**
    - QA case 17 steps 11–16 walk the restore, a changed time and Close, plus an edge-case bullet.
    - The builder's choices record the decision.
    - At Jeff's call, the Contract line on switching, and its twin in the design spec, gained a dated clarification ("drops" is what a Save in Single writes).
  - **Pre-commit review:** no Critical. Important: the Contract line read against the new behavior, now clarified (Jeff). Minors fixed:
    - the switch wording in the builder's choices;
    - the typed-back test;
    - the `chooseRandom` comment;
    - the QA bullet's "unchanged".
- [x] QA-walk fix (2026-12-03, Jeff): no message under the switch when there's no room; Random is only disabled.
  - **What changed:**
    - The switch lost its paragraph, the `showError` computed, both `aria-describedby` bindings and the fieldset's `gap-1`, which existed only for the paragraph.
    - Both `no_room` keys left `enUS.json`, the only locale.
  - **Tests (RED first):** each dialog spec now requires that Random is disabled and that the switch's whole text is just its legend and two labels. The servo spec also requires the overlap error under Event Time, the one explanation Jeff relies on.
  - **Mutants:** 5, all killed:
    - Random never disabled;
    - the Single radio still pointing `aria-describedby` at a message;
    - a message in a `<div>`;
    - a `role="status"` span;
    - a renamed switch class (makes the class-scoped checks vacuous).
  - **Docs:**
    - QA case 20, steps 2 and 4;
    - the switch story's comment;
    - the Contract amendment and its twin in the design spec, plus the Task line and two notes above that described the message;
    - the PLAN.md Backlog item about a blank time.
  - **Pre-commit review:** no Critical. Fixed:
    - Important: two stale claims (that PLAN.md item, and the Task line).
    - Minor: the test gap (two of the mutants above survived the first version), the two notes, QA step 4, and `gap-1`.
- [x] QA walk with Jeff (2026-12-03 to 04), cases 16–21 in `random-span-events.md`: all pass, run on a copy of the dev database with the bench attached.
  - **Case 16:** the three spans saved, reloaded and uploaded with no skip, and body and core both acked.
  - **Fixes from the walk**, each with its own review:
    - switching back to Random restores it when the time is unchanged (case 17);
    - no message under the switch when there's no room (case 20).
  - **Spun off:** a min move up to the full position range, with the farther limit in the middle band. That's T-027 here and AstrOs.ESP T-013, both before the v1.3.0 release regression (Jeff).
  - **The final DB check** found the walk's two points missing:
    - My mid-walk `enUS.json` edit forced a Vite full reload, which dropped the 15 s point added since the last save. This is the "unsaved changes" Backlog item.
    - Jeff removed the 27 s point himself ("walk is clean").
  - **Stories re-rendered** after the last fix (switch NoRoom and Random, servo SingleInsideSpan, GPIO Random): only the overlap error shows, nothing under the switch, and no Vue or i18n warnings.
- [x] PR #148 review (Copilot, 2026-12-04): no issues; CI green (API, Vue, Playwright, smoke)
- [x] PLAN.md close-out at merge (PR #148, merged 2026-12-04)
