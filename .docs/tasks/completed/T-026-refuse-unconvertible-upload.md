# T-026: Refuse an upload the converter can't fully convert

<!-- File: .docs/tasks/completed/T-026-refuse-unconvertible-upload.md. Branch: feature/T-026-refuse-unconvertible-upload. PR title: "T-026: Refuse an upload the converter can't fully convert". -->

## Context

- **Found by:** the T-010 pre-push review (PLAN.md Backlog: "Converter throw → empty upload"). Jeff, 2026-12-02: fail the upload, and before Phase B (T-021).
- **Today:** any throw inside `ScriptConverter.convertScript` makes it return an empty map. `uploadScript` still posts `DEPLOY_SCRIPT`, so every controller saves an empty copy of the script over its working one, acks it, and the UI shows success. The commonest trigger is a change on the Modules page after the script was built: a GPIO channel disabled under a point event, or a module deleted.
- **Silent partial plays today:** some point events are dropped while the rest is sent:
  - a Maestro point without a numeric `position` becomes a no-op (T-008: a missing position aborts the firmware's `std::stoi`);
  - a UART event of an unknown sub-type converts to `''`;
  - an event whose module type has no case is left out;
  - `mapEventsByControllerAndTime` leaves out every event of a script channel whose module can't be found.
- **The rule (Jeff, 2026-12-02):** a script plays whole or not at all. A partial sequence can damage the droid: a pie panel open that is dropped while the lightsaber launch still fires. Random spans stay best-effort: they are skipped and reported (T-010), and the firmware also refuses single spans at runtime.
- **Needs:** T-010 merged. It builds on T-010's upload reply and the Test modal's failure path.

## Contract (pinned — do not change)

- **`ScriptUploadProblem`** is an enum in `astros_api/src/scripting/script_upload_problem.ts`, with PascalCase keys and `SCREAMING_CASE` string values (wire codes, append only):

  | Code | When |
  |---|---|
  | `SCRIPT_CHANNEL_UNAVAILABLE` | a point event's GPIO channel is missing or disabled; its UART or I2C module is missing; or a script channel's module can't be found |
  | `SCRIPT_EVENT_INVALID` | a point event can't be sent as stored: a Maestro `position` that isn't a finite number, a Maestro channel still below 0, or a sub-type or module type the converter has no case for |
  | `SCRIPT_CONVERSION_FAILED` | anything else: the script, its channels or its modules couldn't be read, or the conversion threw |

- **`ScriptConverter#uploadProblems(): readonly UploadProblem[]`** returns the problems of the last `convertScript` call.
  - `UploadProblem = { code: ScriptUploadProblem; eventId: string | null; scriptChannelId: string | null }`. The ids are `null` where the problem isn't one event's or channel's (a channel-level problem has `eventId: null`).
  - The conversion goes on past a point problem, so every point problem in the script is listed. A read failure or an unexpected throw gives one `SCRIPT_CONVERSION_FAILED` entry.
  - With any problem, `convertScript` returns an empty map. `skippedSpans()` is then empty, as after a throw today.
  - `convertScript`'s signature is unchanged; the converter's `warn`/`error` lines keep the detail.
- **`GET /api/scripts/upload?id=`:**
  - With problems: `422 { message: 'script_not_converted', problems: UploadProblem[] }`, and **nothing is posted to the serial worker**, so the controllers keep their stored copy.
  - Otherwise unchanged (T-010's `200 { message: 'success', skipped }`).
- **Vue:**
  - `stores/scripts.ts` `uploadScript` returns `{ success: false, error, problems }` on a failure, where `problems` is the refusal's list (empty for any other failure).
  - On a refusal, `ScriptsView.vue` and `AstrosScriptTestModal.vue` show one error toast per group with a count above 0, from `enUS.json`, for 10 s, instead of the generic upload error:
    - `SCRIPT_CHANNEL_UNAVAILABLE`: "Script not uploaded: {count} event(s) use a channel that is disabled or deleted. Check the Modules page"
    - `SCRIPT_EVENT_INVALID`: "Script not uploaded: {count} event(s) are incomplete. Open the script to fix them"
    - `SCRIPT_CONVERSION_FAILED`, or a code Vue doesn't know: "Script not uploaded: it couldn't be prepared. Check the server log" (shown once, without a count)
  - The Test modal keeps T-010's Failed captions. Vue mirrors `ScriptUploadProblem` (`enums/scriptUploadProblem.ts`), with a spec that reads the API source.
- **Spans are unchanged:** T-010's skipping and reporting stand, and a refused upload's reply has no `skipped`.

## Task

- **API:**
  - The enum and `UploadProblem`.
  - Turn each throw site and silent drop listed in Context into a recorded problem (including T-008's Maestro no-op for a bad `position`). Keep converting past it, and return an empty map when any problem was recorded.
  - Reset the list at the start of each `convertScript`. A repository throw is `SCRIPT_CONVERSION_FAILED`.
  - `uploadScript` answers 422 and posts nothing when there are problems.
- **Tests:**
  - Each code from each site, in `script_converter.test.ts`; a disabled GPIO channel through the real repository, in `script_converter.integration.test.ts`.
  - Every problem in a script is listed; a reset between calls.
  - The route answers 422 and posts nothing (`api_server.script_upload.test.ts`).
  - Spans on a script that converts are still reported, and a refused script reports no spans.
- **Vue:** the store, both views' toasts, the i18n keys, the enum mirror and its drift spec, each with specs.
- **Docs:**
  - QA `scripts-page.md` (a refused upload) and `scripter-script-test.md` (the rejected-upload case shows the reason). (Amended 2026-12-02, pre-push review: done as a new Upload refused case, which shows the reason; the rejected-upload case now says no error toast shows.)
  - `random-span-events.md`: case 15 step 7's note about disabling `QA gpio`, and the edge-case list (the T-008 Maestro point skip becomes a refusal).
  - Close the PLAN.md Backlog item.

## Acceptance criteria

- [x] Each `ScriptUploadProblem` is recorded for each of its sites; a script that converts records none; every problem in a script is listed; the list resets between conversions.
  - Mutations: drop the reset; send the map when there are problems.
- [x] A refused upload answers 422 with the problems and posts nothing to the serial worker.
- [x] Vue shows each group's toast only when its count is above 0, on both callers, and the modal shows Failed.
- [x] T-010's span reporting is unchanged for a script that converts.
- [x] QA plans updated.

## Out of scope

- Random spans: best-effort (T-010; Jeff, 2026-12-02).
- `convertCommand` (single test commands: the scripter's channel Test, `POST api/directcommand`). (Corrected 2026-12-02, pre-push review: this said the Modules page servo test, which goes over the WebSocket instead.)
- Points on a disabled Maestro channel: the server sends them and the firmware moves the channel anyway (`MaestroModule::QueueCommand` doesn't check `enabled`). Whether "disabled" should mean "never moves" is a firmware question first (PLAN.md Backlog).
- The scripter store's `UPLOADING` entries after a failed upload (pre-existing for any failure).
- Spans `readScriptEvents` drops before the converter sees them (PLAN.md Backlog).

## Verification

- `cd astros_api && npx vitest run`; `npm run prettier:write && npm run lint:fix`; `npm run build`; smoke `npm run typecheck`.
- `cd astros_vue && npx vitest run`; `npm run format && npm run lint`; `npm run build`.
- **By hand on a dev-DB copy**, with a script holding a GPIO point on an enabled channel:
  1. Disable that channel (SQL) and upload. Expected: 422 with `SCRIPT_CHANNEL_UNAVAILABLE` for the point, the channel toast, and no new `Saved /sdcard/scripts/<id>` on the ESP consoles. On the bench, the controllers still run the old copy. (Amended 2026-12-02, pre-commit review: this said "no `DEPLOY_SCRIPT` in the API log", but that payload is only logged at debug, which never reaches the log, so the check passed either way.)
  2. Re-enable it, set a Maestro point's `position` to null (SQL), and upload. Expected: `SCRIPT_EVENT_INVALID` and the event toast.
  3. Restore it and upload. Expected: T-010's 200 reply, and the script plays.

## Failure-mode inventory

Not needed: the only new failure mode is the user getting an error. The invariant that matters, refusing before anything is posted, is pinned by the route test above.

## Implementation checklist

Builder's choices (2026-12-02):

- A site with a problem returns a buffer in the event's place and conversion goes on, so every problem is listed. With any problem the map is dropped, so the buffer never reaches a controller.
- One problem per event. A Maestro point's UART module lookup runs before its payload checks, as the channel checks do for spans in T-010: a Maestro point with no UART module and a channel below 0 is `SCRIPT_CHANNEL_UNAVAILABLE`, since the Modules page is the fix to make first.
- An unexpected throw keeps the problems recorded before it and adds one `SCRIPT_CONVERSION_FAILED` with both ids `null`.
- A module with no location id is `SCRIPT_CONVERSION_FAILED`, with the script channel's id. That is module data the converter can't read, and nothing on the Modules page can cause it.
- A stored event of module type `none` (one that isn't the converter's own buffer) is `SCRIPT_EVENT_INVALID`: a module type the converter has no case for.
- A script channel whose module can't be found is one channel-level `SCRIPT_CHANNEL_UNAVAILABLE`, even with no events, as the Contract reads. In practice `getScript` throws first when the channel row is gone (`SCRIPT_CONVERSION_FAILED`), so this site is hard to reach.
- Each problem logs a `warn` with the detail, and the refusal one summary line. The `error` stays for an unexpected throw.
- `SCRIPT_NOT_CONVERTED_MESSAGE` sits beside the enum. Vue's drift spec reads both the codes and the message from the API source.
- Vue: a 422 refusal whose list holds no readable entry (not an array, or only non-objects) counts as any other failure, so `problems` is empty and the generic error shows. A code Vue doesn't know counts with `SCRIPT_CONVERSION_FAILED`.
- `composables/useUploadRefusal.ts` groups the problems for both callers, as `useSkippedSpansWarning` does for T-010.
- The toasts count problems, so a channel-level problem counts as one "event" whatever its channel holds. Only the hard-to-reach missing-module site records one (see above).
- Only generic I2C has a conversion, so an I2C point of another sub-type (an HCR-over-I2C row) is `SCRIPT_EVENT_INVALID`, after the I2C module lookup as for a Maestro point (pre-push review: it sent its missing message as the text `undefined`). UART dispatches on the sub-type first, so an unknown UART sub-type has no module lookup at all.
- The per-event `convert*Event` methods are private: since T-026 they fail by recording a problem and returning a buffer, so only `convertScript`, which checks the list, may call them (pre-push review; reverses the pre-commit "Kept").
- A module deleted on the Modules page usually takes its channel rows with it, so `getScript` throws (`NoResultError`) and the refusal is `SCRIPT_CONVERSION_FAILED` with the "couldn't be prepared" text. This follows the Task ("A repository throw is `SCRIPT_CONVERSION_FAILED`") and Jeff's 1.4.0 plan for its own code (PLAN.md § 1.4.0). QA `scripts-page.md` case 20 pins it.

- [x] RED → GREEN: `ScriptUploadProblem` and `UploadProblem`. `uploadProblems()` records each code from each site (`script_converter.test.ts`). A script that converts records none, and every problem is listed. The list resets between calls, the map is empty and `skippedSpans()` is empty. Mutations: drop the reset; send the map when there are problems
- [x] RED → GREEN: a disabled GPIO channel under a point, through the real repository (`script_converter.integration.test.ts`)
- [x] RED → GREEN: the route answers 422 with the problems and posts nothing; T-010's reply is unchanged for a script that converts (`api_server.script_upload.test.ts`)
- [x] RED → GREEN: the store returns `problems` (the refusal's, else empty); both views show each group's toast only when its count is above 0; the modal shows Failed. The enum mirror and its drift spec; i18n keys
- [x] Docs: QA `scripts-page.md`, `scripter-script-test.md`, `random-span-events.md` (case 15 step 7, edge cases); close the PLAN.md Backlog item
- [x] Pre-commit: API, Vue and smoke gates; code review (2026-12-02): nothing Critical.
  - Fixed: the QA plan and the Verification cited `DEPLOY_SCRIPT` in the API log, which is only logged at debug (now: no `Saved /sdcard/scripts/<id>` on the ESP consoles).
  - Fixed: stale "a throw blanks every controller" claims in the random-span QA printer and Upload report, a PLAN.md Backlog line and the span-skip enum comment.
  - Fixed: a deleted module is `SCRIPT_CONVERSION_FAILED` through `getScript`'s throw. Both enum comments now say so, and QA case 20 pins it.
  - Fixed: the throw path's span clearing had no test. The mutation survived before; the new test catches it.
  - Fixed: the `uploadProblems()` docstring; case 19 restores the noted position.
  - Backlog: a Maestro point's channel guard (extends the speed/acceleration item); a Kangaroo event with both actions `none`.
  - Kept: the per-event `convert*Event` methods stay public. That surface predates T-026, and nothing outside the converter calls them.
- [x] Pre-push `/pr-review-toolkit:review-pr` (2026-12-02, 5 agents): nothing Critical.
  - Fixed: the eight `convert*Event` methods are private; an I2C point of a sub-type with no case is `SCRIPT_EVENT_INVALID` (see Builder's choices).
  - Tests added, each mutation-checked: a Maestro point on channel 0 converts (`<= 0` survived); a refusal leaves the Scripts page row's status alone and a started upload marks it uploading (a refusal calling `setUploadingStatus` survived); a point whose module was deleted, through the real repository (a repository that skipped the missing row passed every test); the Maestro position warn detail and the refusal summary line; the Test modal shows no "Uploading" on a refusal.
  - Docs: the QA Maestro point moves to 15.0 s (at 3.0 s it sat inside the Maestro span); case 20 notes the module channel before overwriting it; case 16 expects the span's warn; the QA database copy and `DATABASE_PATH`; the random-span spec's two stale lines struck through; PLAN.md Backlog corrections (the save copies a Maestro point's channel from the request, not the stored channel); the `uploadProblems()` and `@returns` docstrings (channel-level entries, one converter per conversion); both enum comments.
  - Backlog (pre-existing, outside the Contract): Kangaroo action codes differ from the firmware's; a blank Kangaroo speed or position reboots the controller; a location with no controller drops its events; free-text values with `|` or `;`; the point path's module-config checks.
  - Jeff, 2026-12-02: the Kangaroo cases stay out of T-026. The action codes, both-`none` and blank fields go to 1.4.0 together (match the firmware's codes, with a migration). A location with no controller (leaning refuse: core fires the saber launcher, dome opens the pie panel) and a partial deployment's Run also go to 1.4.0, which needs more design.
  - Fix-pass review: nothing Critical or Important. Fixed: the check order is now pinned (a Maestro point with no UART module and no position; an I2C point with no I2C module and a sub-type with no case: moving either payload check first survived); the deleted-module test asserts the repository's `UartRepository.readMaestroChannel` line and a `NoResultError`; `convertCommand`'s caller is the scripter's channel Test (PLAN.md, Out of scope); the docstring says "concurrent"; a PLAN bullet's tense.
- [x] By-hand Verification on a dev-DB copy; QA walk with Jeff (2026-12-02, bench: master + Ashoka, built API on a fresh copy of the dev DB migrated to `m010`, script `T-008 QA` built per `random-span-events.md` case 8 plus a Maestro point at 15.0 s). All pass:
  - `scripts-page.md` case 16 (Verification step 1): the channel toast, 422 with one `SCRIPT_CHANNEL_UNAVAILABLE`, no `Saved` line; Run played the old copy. API log: the span's skip warn, the point's `GPIO channel 0 (…) is disabled` warn, `1 problem(s)`.
  - Case 17 (step 2): the event toast, 422, `position null is not a number`, no `Saved` line.
  - Case 18: both toasts, 422 with both problems, `2 problem(s)`.
  - Case 19 (step 3): the green toast, `200` with `skipped: []`, a new `Saved` line; Run played the whole script.
  - Case 20: the server-log toast, 422, `UartRepository.readMaestroChannel` then `Exception converting script` with a `NoResultError`; restored, it uploaded again.
  - `scripter-script-test.md` Upload refused: the save landed (`PUT 200`), then Body and Core Failed, Dome Not Assigned, Run disabled, the channel toast over the modal.
  - Case 21: only "Error requesting upload. Check logs."
  - QA fix from the walk: case 21 needs the Scripts page open before the API stops (each page change checks the session).
- [x] PR #146 review (Copilot, 2026-12-03): no issues; CI green (API, Vue, Playwright, smoke)
- [x] PLAN.md close-out at merge (PR #146, merged 2026-12-03)
