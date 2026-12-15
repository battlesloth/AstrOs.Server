# T-040: Refuse runs and commands while a controller reports firmware below the minimum

<!-- File: .docs/tasks/completed/T-040-gate-commands-below-firmware-minimum.md (completed 2026-12-14; PR #168). Branch: feature/T-040-gate-commands-below-firmware-minimum.
     PR title: "T-040: Refuse runs and commands while a controller reports firmware below the minimum". -->

## Context

Found by the 1.3.0-RC.1 release regression on 2026-12-14 (issue 32 in the local `.data/regression-1.3.0-RC.1/ISSUES.md`). The same day, Jeff chose options A (this server gate) and B (a rollback paragraph in the ESP v1.3.0 release notes) for RC.2.

- **Symptom.** A board rolled back over OTA to firmware 1.2.2 keeps the Maestro config the 1.3.0 server synced to it. 1.2.2 can't read that config, so every Maestro command drives its channel to **500 µs** and nothing releases it. Bench (padawan on 1.2.2 with its RC.1 config, channels configured 1000–2000 µs):
  - servo ch1 at 60 %: `Setting servo 1 on module 26 (min: 0, max: 0) to 500`;
  - servo ch2 at 0 %: 500;
  - output ch0 at 100 %: 500;
  - no off within 20 s.
- **Cause, firmware side (released 1.2.2, can't be fixed there).**
  - 1.3.0 writes 8 fields per Maestro channel, the 8th being the release time (`message_generator.ts`). 1.2.2's `parseServoConfig` keeps only lines with exactly 7 fields, so the channel array stays zeroed (`enabled=false`, `isServo=false`, min = max = 0).
  - 1.2.2's `QueueCommand` never checks `enabled`. A non-servo maps any position below 1500 to 500 µs.
  - `setServoPosition` doesn't clamp, and the release timer skips non-servos.
- **Cause, server side.** The server only gates **config sync** on `FirmwareConfig.MINIMUM_FIRMWARE_VERSION` (`partitionConfigSync`, T-014). Script upload, script run, playlist run, remote-control runs, direct commands (the scripter's Test) and `SERVO_TEST` all still reach a below-minimum board.
- **Scope of a refusal.** `createScriptRun` and `createScriptUpload` build a message for every location's controller, and upload sends an empty script where a location has no events. A run or an upload therefore messages every controller. That makes one below-minimum board block every run and upload, which matches "scripts are all or nothing".

## Contract (pinned — do not change)

**New, designed here; T-041 consumes it.** A refused HTTP request answers **409** with this body:

```json
{
  "error": "firmware_below_minimum",
  "message": "<one line naming the controllers>",
  "refused": [
    { "location": "core", "controllerName": "Ashoka", "minimum": "1.3.0",
      "reason": "firmware_below_minimum", "firmwareVersion": "1.2.2" }
  ]
}
```

- **`refused` entries** are the sync gate's existing `SkippedController` (`serial/config_sync_gate.ts`), using only its `firmware_below_minimum` variant.
- **The gate rule.** A controller is refused when its fresh version is known and below the minimum. "Fresh" means `freshFirmwareVersions(controllerFirmwareCache, Date.now(), STATUS_STALE_TIMEOUT_MS)`, the same freshness the sync gate uses; "below" means `!meetsMinimum(version, FirmwareConfig.MINIMUM_FIRMWARE_VERSION)`. A missing or stale version is **not** refused: an offline board keeps today's behaviour, and messages to it go nowhere.
- **Amended by Jeff, 2026-12-14** (pre-push review). A missing version often doesn't mean offline: one POLL_NAK deleted the cache entry, and so did a serial port error or close. Each opened the gate for a board still on 1.2.2 until its next POLL_ACK (a 4 s poll cycle). Now neither forgets a version **below the minimum**. Only a newer POLL_ACK replaces it (a POLL_ACK with no version still deletes it, as for older firmware), or it goes stale after `STATUS_STALE_TIMEOUT_MS`. Versions at or above the minimum are still forgotten at once, so config sync's fail-closed rule is unchanged; a NAKed board below the minimum is now skipped as `firmware_below_minimum` (naming its version) rather than `firmware_version_unknown`, until it ages out. Still open, and documented in the QA plan: nothing is known until the first poll after API start.

**Unchanged:**
- Config sync's `partitionConfigSync` and its 200 `{ message, skipped }` (it still refuses unknown versions).
- `runPlaylist`'s 409 `playlist_cycle`.
- The 200 bodies of every gated endpoint.
- Upload's 422 `script_not_converted` with its `problems`.
- `FirmwareConfig.MINIMUM_FIRMWARE_VERSION` (`1.3.0`).

**Never gated:**
- `POST /api/panicStop` and `/api/panicClear`, because a stop must always reach the droid;
- `POST /api/settings/formatSD`;
- firmware flash and upload, which are the way out;
- config sync, which has its own gate.

## Task

1. **Helper.** Add a pure helper to `serial/config_sync_gate.ts`:

   ```ts
   belowMinimumControllers(locations: ControllerLocation[], versions: ReadonlyMap<string, string>, minimum: string): SkippedController[]
   ```

   It returns only the `firmware_below_minimum` entries, and skips locations whose controller address is `''`.
2. **Apply the gate** in `api_server.ts`, before anything is posted to the serial worker or added to the animation queue. Each refusal answers 409 with the pinned body and logs one info line per refused controller, as the sync gate does. The controllers checked are:

   | Request | Controllers checked |
   |---|---|
   | `GET /api/scripts/upload` (`uploadScript`), before conversion | every location with a controller address |
   | `GET /api/scripts/run` (`runScript`) | every location with a controller address |
   | `GET /api/playlists/run` (`runPlaylist`), before the cycle check's queue add | every location with a controller address |
   | `GET /api/remotecontrol` | covered through `runScript` / `runPlaylist`, which it calls |
   | `POST /api/directcommand` (`directCommand`) | the controller of `req.body.locationId` |
   | WS `SERVO_TEST` (`servoMoveCommand`) | the controller at `data.controllerAddress`; refused messages are dropped with a debug log, no serial message and no WS reply (T-041 disables the control in the UI) |

3. **Tests** in a new `src/api_server.firmware_gate.test.ts`, seeding versions through `handlePollResponse` the way `api_server.config_sync.test.ts` does. For each gated request, with one controller reporting `1.2.2`, it answers 409 with the pinned body and posts and queues nothing. It behaves as today:
   - when every controller meets the minimum;
   - when the low version is stale or missing;
   - for panic stop.

   Also add unit tests for `belowMinimumControllers` in `serial/config_sync_gate.test.ts`.
4. **QA plan.** Add the server half to `.docs/qa/firmware-version-gating.md` as new cases after 14: run, upload, playlist, Test and servo test with a board on 1.2.2, then recovery after the board is updated.

## Acceptance criteria

- [ ] With the padawan reporting `1.2.2`, the following answer 409 `firmware_below_minimum`, with `refused` naming that padawan, and post or queue nothing:
  - [ ] `scripts/upload`;
  - [ ] `scripts/run`;
  - [ ] `playlists/run`;
  - [ ] `remotecontrol`, for both a script and a playlist.
- [ ] A direct command to the padawan's location answers the same 409. A direct command to the master's location still answers 200.
- [ ] `SERVO_TEST` to the padawan posts no serial message.
- [ ] Panic stop still reaches every controller while the padawan reports `1.2.2`.
- [ ] Every gated request behaves as today when all controllers meet the minimum, and when the low version is stale or was never reported.
- [ ] Mutation check: removing the gate from any one handler fails that handler's test.
- [ ] `firmware-version-gating.md` has the new server cases.
- [ ] Bench, human-gated at the RC.2 regression: see Verification.

## Out of scope

- **The Vue side** (per-controller toasts for the 409, servo test disabled for an incompatible controller): **T-041**.
- **The rollback paragraph in the ESP v1.3.0 release notes** (Jeff's decision B): drafted in `PLAN.md` § 1.3.0 RC.2 fixes.
- **Refusing unknown versions** for commands. The sync gate does refuse them, but for runs that would block every script while any board is offline.
- **Refusing only the runs that have events on the low board.** Run and upload message every controller today, and changing that is its own design.
- **A 1.2.3 firmware, or a config format 1.2.2 can read** (options C and D in the review).

## Verification

- `cd astros_api && npx vitest run src/api_server.firmware_gate.test.ts src/serial/config_sync_gate.test.ts` green, then the full `npx vitest run` and `npm run build`.
- Mutation: delete the gate call from `runScript` and confirm its test fails. Do the same for `directCommand` and the `SERVO_TEST` case.
- Bench, at the RC.2 regression:
  1. OTA the padawan to v1.2.2 with Allow downgrades on.
  2. In the scripter, click Test on a core Maestro channel.
  3. On the Scripts page, run and then upload a script.
  4. Play a playlist.
  5. Open servo test on a core channel.
  6. Expect: each refused (409 in the Network tab, nothing sent for servo test), and the padawan console shows no `Queueing servo command` or `Setting servo` line.
  7. Click Test on a body channel. It still works.
  8. OTA the padawan back to the RC. Everything works again without a server restart.

## Implementation checklist

- [x] Helper tests first in `serial/config_sync_gate.test.ts` (RED: `belowMinimumControllers is not a function`). Then `belowMinimumControllers` and the rule it shares with the servo path, `isBelowMinimum(version, minimum)` (later `belowMinimumVersion`; known and below; unparseable counts as below, as `meetsMinimum` fails closed). GREEN, 19/19.
- [x] `src/api_server.firmware_gate.test.ts` first. It boots the real server with master on body and a padawan on core, seeds versions through `handlePollResponse`, and stubs the serial worker and the animation queue. RED: the 8 refusal tests fail; the 21 "goes through" controls pass.
- [x] `api_server.ts`: `refuseBelowMinimum(res, locations, what)` answers the pinned 409 and logs one `firmware gate: refusing <what> for <location> (<name>): firmware <v>, minimum <m>` info line per controller. It is called:
  - in `uploadScript` before conversion (locations now load first);
  - in `runScript` before `getScript`;
  - in `runPlaylist` after the 404 and before conversion and the queue add;
  - in `directCommand` with only the location whose `id` is `req.body.locationId`.

  `servoMoveCommand` drops a move to a low controller with a debug line. `freshFirmwareVersions()` (later `currentFirmwareVersions()`) is now one method that both gates use (config sync's behaviour is unchanged). GREEN, 48/48 (plus `api_server.config_sync.test.ts`).
- [x] Mutations:
  - Removing each gate fails that handler's tests: upload (two, including "before converting"), run script (with remotecontrol's script case), run playlist (with remotecontrol's playlist case), direct command, servo test.
  - A direct command checking every location fails the body-location test.
  - Refusing an unknown version fails 14 tests.
- [x] `firmware-version-gating.md`: an intro paragraph, and cases 15 (each request refused with a padawan on 1.2.2, body still works, panic stop goes through), 16 (an offline board on 1.2.2 isn't refused) and 17 (recovery after the update, with no server restart).
- [x] Per-commit review (2026-12-14). Nothing Critical. It confirmed:
  - the scripter sends the location UUID as `locationId`;
  - servo test sends the controller MAC (for the master, the sentinel), which keys the firmware cache;
  - every Vue caller treats a 409 as a failure, except the Script Test modal's **Run**, which ignores the result and closes (a note for T-041).

  Fixed:
  - **Important:** QA case 15 step 6 used a JWT for `/api/remotecontrol`, which takes the `x-token` API key.
  - QA step 9 now uses `/mobile`, a hold, and **Clear Panic**; the channel-row Test wording; case 17's servo step.
  - The `isBelowMinimum` type predicate narrowed a compliant version to `undefined` on its false branch. It is now `belowMinimumVersion(): string | undefined`.
  - The private `freshFirmwareVersions()` is renamed `currentFirmwareVersions()`, since it shared the imported function's name.
  - `directCommand` uses `getLocations()`, which skips the module config.
  - The tests pin the whole log line, including the request's name.
  - Comments that described a sync-only gate: `firmware_config.ts`, the cache comment, `ConfigSyncSkipReason` and `SkippedController`.
  - The "missing version" rationale now names an online board older than 1.2.0.
  - The re-run mutations (the servo gate and the log wording) fail their tests.
  - To the Backlog: queued runs aren't re-checked at dispatch, and the servo drop's debug line should log once per controller.
- [x] Pre-commit: prettier, lint, build, full suite.
- [x] Pre-push review (`/pr-review-toolkit:review-pr`, 5 agents, 2026-12-14). Nothing Critical.
  - **Important, decided by Jeff:** a POLL_NAK or a lost serial link forgot a 1.2.2 version, so a board still online passed the gate until its next POLL_ACK, up to a 4 s poll cycle (probe: one `handlePollNak`, then `runScript` answered 200 and queued). `forgetFirmwareUnlessBelowMinimum` keeps a version below the minimum; see the Contract amendment. Tests: a POLL_NAK keeps refusing and a lost link keeps refusing (both RED first); the kept version ages out 10 s after its last POLL_ACK despite later NAKs, and a newer POLL_ACK with no version stops refusing (both pass before the fix too, and pin the way out); config sync skips a NAKed low board as `firmware_below_minimum`. Mutations: a NAK or link loss that forgets everything, a forget that never deletes, an inverted forget, and a NAK that re-stamps a kept low version each fail tests (the T-014 eviction tests still pin versions at or above the minimum).
  - **Important:** the `freshFirmwareVersions` JSDoc and the cache comment said "the gate fails closed". It does for sync; the run gate lets a stale version through. Both now say so, as do the `handlePollResponse` and `handlePollNak` comments.
  - **Important:** the QA intro said every direct command is refused while any board is low; case 9 expected a rolled-back board's servos to still answer servo test; the ESP release-notes draft in `PLAN.md` overstated the gate. Fixed, plus the QA cases now name the bench DB's scripts and playlist, stop playing playlists before the downgrade, spell out the downgrade steps, and define `$API`. Case 16 gained a missed-poll step.
  - **Tests added** for gaps the mutation run showed: a 409 naming two controllers (both log lines, the joined message, location order); RC and dev builds of the minimum pass (`1.3.0-dev.5`, `1.3.0-RC.2`); the `playlist_cycle` 409 still answers; Format SD isn't gated; the playlist 404 comes before the gate; a WS `SERVO_TEST` to core posts nothing (its no-reply and no-broadcast checks pin the contract for T-041; no gate mutation reaches them); the 200 bodies; the whole servo-drop debug line; the 10 000 ms boundary through the run gate.
  - **Types:** `FirmwareBelowMinimumSkip` (the one `SkippedController` variant the gate returns) and `FirmwareBelowMinimumResponse` (the 409 body, in `models/networking/firmware_gate_responses.ts`).
  - **To the Backlog:** `directCommand` passes an unknown `locationId` through the gate (safe only because the later lookup throws); AstrOs.Screen shows `Server error 409`; the gate's check runs before the conversion `await`s, so a POLL_ACK in between isn't seen; `/api/remotecontrol` isn't write-guarded during a flash. For T-041: the Script Test modal's Run ignores a 409.
- [x] QA walk with Jeff (2026-12-14), `firmware-version-gating.md` cases 15–17. The branch's built API ran on the host on a copy of the RC.1 bench DB (`astros-rc` stopped), with both boards' consoles logged. Cases 15–17 pass, except case 15 step 3, which fails on a bug from before T-040 (below).
  - Case 15 step 1: the first OTA to 1.2.2 stopped at chunk 4164/9962 when the bench's USB hub dropped (kernel `error -71`; every device behind it disconnected). Ashoka still came up on 1.2.2 after the hub was re-plugged, with RC.1's config, which is what the case needs; the API was restarted for its serial port.
  - Case 15 (core on 1.2.2): the core channel's dialog Test answered 409 with the `refusing direct command for core (Ashoka)` line, and the padawan logged no servo line; Run, Upload, `Seq AB` and both `/remotecontrol` runs answered 409 naming Ashoka; servo test moved nothing on core and moved body; panic stop reached both boards (`PANIC_STOP` forwarded, `Panicing!` on Ashoka 35 ms later).
  - Case 15 step 3 fails, though not on the gate: the body channel's dialog Test answered 200, as it should, but Right Pan didn't move. The master logged `MaestroModule: Invalid channel -1 on module 1`: the servo dialog sends `channel: -1`, and only a script save fills it in. This has been the case since dialog Test shipped (2026-02-01). It's in the Backlog ("The scripter's channel Test never moves a Maestro channel"), by Jeff's call, and the QA plan now expects the 200 and names the Backlog item.
  - The plan said "click its Test", and the first attempt at steps 2–3 used the toolbar **Test** beside **Save**, which saves and runs the whole script (refused as a run, 409, correctly). The steps now name the row header's play icon.
  - Case 16: with the padawan unplugged, core went grey at 19:45:45.582; a `/remotecontrol` loop got 409 until 19:45:49.395, then 200 at 19:45:49.926 (4.3 s after the grey, the 10 s age-out from the last ACK), and the run played on body. Runs 10 s later answered 200. After the padawan was re-plugged it reported 1.2.2 again (19:49:01), and Run answered 409.
  - Case 17: after an OTA back to 1.3.0-RC.1 (no hub drop) and no sync, Claude sent case 15 steps 2 and 4–7 through the API with a short-lived token. Every request answered 200, and both consoles show each one acted on: queued and loaded runs, `Saved /sdcard/scripts/s1797263C1M` on both boards, `RC reg spans core` loaded on Ashoka, servo-test moves forwarded to Ashoka, and servo 1 released 5 s after the last one. The channel Test sent as the UI sends it reached Ashoka and hit the same `Invalid channel -1`; sent with the real channel 1, it moved the servo.
  - Not run: the container half of the bench steps, which stays with the RC.2 regression.
