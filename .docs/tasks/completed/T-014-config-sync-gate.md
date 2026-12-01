# T-014: Send release times, and refuse config sync to firmware older than 1.3.0

<!-- File: .docs/tasks/completed/T-014-config-sync-gate.md. Branch: feature/T-014-config-sync-gate. PR title: "T-014: Send release times, and refuse config sync to firmware older than 1.3.0". -->

## Context

- **Spec:** `.docs/specs/20261122-0847-per-channel-servo-release-design.md`, § Wire format, § Sync gate, § Compatibility.
- **Project:** PLAN.md § Per-channel servo release time.
- **Needs** T-013 (`releaseMs` on `MaestroChannel`).

**Why the gate.** Firmware 1.2.x drops any Maestro channel entry that doesn't have exactly 7 fields, and the entry string is saved to its SD card unchanged. So the server must never send the 8-field form to it.

**Jeff's decision (2026-11-22):** always send 8 fields, and refuse config sync to any controller below `MINIMUM_FIRMWARE_VERSION`, now 1.3.0.

**Why both land here:** the gate and the 8th field ship in this one task, so develop never sends 8 fields ungated.

**Today's gaps:**
- `MINIMUM_FIRMWARE_VERSION` only colors the Modules page.
- No per-controller config-sync result reaches the browser: the Sync button toasts "Controllers sync queued!" whenever the reply says `success`.

## Contract (pinned — do not change)

**Wire format.** `.docs/protocol.md` § D: each Maestro channel entry is `id:enabled:isServo:minPos:maxPos:home:inverted:releaseMs`.

**Minimum version.** `FirmwareConfig.MINIMUM_FIRMWARE_VERSION = '1.3.0'` (`models/firmware_config.ts`) and the Vue mirror `MINIMUM_FIRMWARE_VERSION = '1.3.0'` (`constants/firmware.ts`). `meetsMinimum` (`utility/semver.ts`) is unchanged; it accepts `1.3.0-dev.N` and RC builds.

**Reply of `GET /api/locations/syncconfig`** (additive):

```ts
{ message: 'success', skipped: SkippedController[] }   // skipped: [] when none

interface SkippedController {
  location: string;          // ControllerLocation.locationName: 'body' | 'core' | 'dome' (the WS convention)
  controllerName: string;    // ControllerLocation.controller.name
  reason: 'firmware_below_minimum' | 'firmware_version_unknown';
  firmwareVersion?: string;  // present for firmware_below_minimum
  minimum: string;           // MINIMUM_FIRMWARE_VERSION
}
```

The code expresses this JSON as a discriminated union over the `ConfigSyncSkipReason` enum (same lowercase values), with `firmwareVersion` required for `firmware_below_minimum` and absent otherwise; Vue mirrors both (pre-push review, 2026-11-30).

- **All skipped:** when every controller is skipped, no `DEPLOY_CONFIG` is posted to the serial worker.
- **Error replies:** unchanged.

**Gate.** A new pure `partitionConfigSync(locations: ControllerLocation[], versions: ReadonlyMap<string, string>, minimum: string): { toSync: ControllerLocation[]; skipped: SkippedController[] }` in `src/serial/config_sync_gate.ts`, keyed by `controller.address`.

**Version cache.** `ApiServer` keeps `MAC → firmwareVersion`, set in `handlePollResponse` beside `controllerVariantCache`. A POLL_ACK without a version deletes the entry (amended 2026-11-27, Jeff: firmware 1.2.0+ always reports one, so none means older firmware; keeping the old entry would let sync through to it). The entry is also deleted when the server stops hearing from the controller: on every POLL_NAK for its address (before the flash-lock early return); losing the serial link (port error or close) clears the whole cache (amended 2026-11-30, Jeff, from the pre-push review: an offline controller then gets the "check that it's connected" warning instead of a sync that times out, and a board re-flashed to 1.2.x can't pass on a stale version). Each entry also records when its POLL_ACK arrived, and sync trusts only versions received within `STATUS_STALE_TIMEOUT_MS` (10 s, the watchdog's DOWN timeout: older is stale, exactly 10 s is not, and a stamp later than now, from a clock stepped back, is stale too), via a pure `freshFirmwareVersions(reports, now, maxAgeMs)` beside the gate. This replaces deleting the entry on watchdog DOWN, which it makes redundant (amended 2026-11-30, Jeff, from Copilot's PR #143 review: a master in discovery mode, or hung, sends no POLL_NAK, and the watchdog never tracks a controller with no location, so a version reported before the controller was assigned would otherwise pass forever). The master reports the sentinel MAC `00:00:00:00:00:00` on POLL_ACK. Confirm that the body location's `controller.address` is the same value, and pin it with a test.

**Vue `syncModuleSettings`** (`views/ModulesView.vue`):

| Result | Toasts |
|---|---|
| none skipped | the existing success toast |
| any skipped | one warning toast per skipped controller, and no success toast |

Amended 2026-11-27 after Jeff's review: the spec's separate "some skipped" and "all skipped" toasts were dropped. The user does the same thing in both cases (update the named controller's firmware, or sync again), and the Modules page shows which controllers synced. This also means the reply needs no count of what was sent.

The warning keys are `module_view.sync_skipped_below_minimum` (`{controller}`, `{version}`, `{minimum}`) and `module_view.sync_skipped_version_unknown` (`{controller}`). `{controller}` is the controller's name, except for the body location, whose seeded controller is named `master`: it shows `module_view.master` ("Master Controller"), as the Modules page labels it (Jeff, 2026-11-30). The texts live in `enUS.json`, following the spec's examples, with the version-unknown text reworded (Jeff, 2026-11-27; amended in the spec too): "{controller} hasn't reported its firmware version. Check that it's connected, then try again.", since the usual cause is a controller that's off or unplugged, where waiting doesn't help.

## Task

- **`serial/message_generator.ts`:** append `:releaseMs` to every Maestro channel entry.
- **Gate and version cache** per the Contract.
- **`syncControllerConfig`:**
  - run the gate over `toSync`
  - post `DEPLOY_CONFIG` only for `toSync`, and only if it isn't empty
  - reply with `skipped`
  - log each skip at `info`, with location, controller, version and reason
- **Minimum:** raise both constants.
- **Vue:** the toasts and i18n keys.
- **From the T-013 pre-push review (2026-11-26):**
  - the smoke test's bench fixture (`astros_smoke_test/src/core/fixtures/demo-location.ts`) builds its `ConfigSync` from `MaestroChannel`s at `RELEASE_MS_DEFAULT`, so every scenario that calls `deployConfig` (`config-only`, `full-happy-path`, `panic-drill` and the `heads-*` scenarios; `format-and-sync` sends no config) sends 8 fields once the generator does, straight to the serial port past the server's gate; run them only against boards with ESP T-010 (noted on `operations/deployConfig.ts`), and run the smoke project's typecheck and tests with this task's
  - `.docs/qa/maestro-channel-release.md`: its intro and case 11 say the string stays at 7 fields until T-014; update both to 8
- **QA plan `.docs/qa/firmware-version-gating.md`:**
  - preconditions say minimum 1.3.0, with bench firmware ≥ 1.3.0 that contains ESP T-010
  - new cases:
    - sync with one controller on 1.2.x: a warning toast and no success toast; the others synced (their dots turn green), that controller stays red
    - sync right after an API restart, before the first poll: "try again", and a second sync seconds later goes through
    - every controller below the minimum: a warning per controller, no success toast, and no `DEPLOY_CONFIG` received in the master's log
  - the existing 1.2.0-era cases are updated to the new minimum

## Acceptance criteria

- [x] `message_generator.test.ts`: every Maestro entry has 8 fields, and a channel with `releaseMs` 15000 ends `…:15000`.
- [x] `config_sync_gate.test.ts` covers:
  - below the minimum (`1.2.2`): skipped as `firmware_below_minimum`, with the version
  - no cache entry: skipped as `firmware_version_unknown`
  - `1.3.0`, `1.3.0-dev.5` and `1.3.0-RC.1`: synced
  - the master's sentinel-MAC entry gates the body location
- [x] The API test for `syncControllerConfig`:
  - all skipped → no `postMessage` of `DEPLOY_CONFIG`, and `skipped` in the reply
  - mixed → `DEPLOY_CONFIG` carries only the synced locations
  - Mutation check: drop the gate call and see it fail.
- [x] The version cache test: a poll sets the entry; a poll without a version clears it; a version older than `STATUS_STALE_TIMEOUT_MS` isn't trusted (amended 2026-11-30, PR #143 review).
- [x] The Vue spec `views/__tests__/ModulesView.sync.spec.ts` covers both toast outcomes and each warning's text.
- [x] Both minimum constants read `1.3.0`.
- [x] The QA plan is updated.

## Out of scope

- Per-controller ACK, NAK and timeout feedback for config sync (Backlog).
- Gating script upload or run.
- The UI field (T-015).
- A firmware capability flag in POLL_ACK (the spec accepts that `1.3.0-dev` builds made before ESP T-010 pass the gate).

## Verification

- `cd astros_api && npx vitest run`; `npm run prettier:write && npm run lint:fix`; `npm run build`.
- `cd astros_vue && npx vitest run`; `npm run format && npm run lint`; `npm run build`.
- **Bench (joint with ESP T-010):** flash every controller with an ESP T-010 build before the first sync (spec § Constraints).
  - A sync sends 8-field entries; the master log's `DEPLOY_CONFIG` shows `…:5000`.
  - A channel with `release_ms` set to 15000 by SQL arrives as `…:15000`.
  - Flash one padawan with 1.2.2 (or fake an old version in the cache): its sync is refused with the warning toast, the others sync, and its SD config is untouched.
- QA walk with Jeff: `firmware-version-gating.md`, the new cases.

## Bench and QA results (2026-11-30, with Jeff)

Rig: master (body, 24-channel Maestro) and padawan Ashoka (core) on ESP `develop` `1.3.0-dev.177` (contains ESP T-010); API from this branch on a copy of the dev DB.

- **Wire format:** the master's `AstrOs RX` line for `DEPLOY_CONFIG` carried 24 Maestro entries of 8 fields; Right Pan (set to 15000 by SQL) was `1:1:1:1300:1830:1300:0:15000`; the master logged `release times: ch1 15000 ms; others 5000 ms`, and after homing released ch1 at 15 s and ch2–7 at 5 s.
- **`firmware-version-gating.md`:** cases 1–2, 3a, 9, 11 and 3 step 7 passed by hand. Case 10 ran scripted (a sync request fired the instant the restarted API answered: both controllers skipped as `firmware_version_unknown`, nothing reached the master); its toast was seen in case 3 step 7. Case 9: Ashoka on v1.2.2 got one warning, body's config went out alone, Ashoka's console showed no config. Case 3 step 7: Ashoka re-flashed from 1.3.0-dev to v1.1.0-RC.1 with the API running was skipped as unknown, not on the stale version.
- **`maestro-channel-release.md` case 11:** passed. Slider moves released 14.82 s / 4.82 s after the last received command (~0.18 s short on both; firmware side, noted on ESP QA case 17 for the release regression).
- **Re-walk after the pre-push fixes (`1e0053dc`):** gating cases 1–2 (both controllers sent), 12 (Ashoka unplugged and DOWN: skipped as `firmware_version_unknown`, "hasn't reported" warning for ~10 s, `DEPLOY_CONFIG` carried only the master), 13 (API stopped: "Controllers sync failed.") and 9 (Ashoka on v1.2.2: one below-minimum warning, master-only `DEPLOY_CONFIG`, no config on Ashoka) all passed.
- **PR #143 review fix (`75854524`), gating case 14 (2026-11-30):** passed. Core set to Disabled and saved; Ashoka kept polling unassigned for ~55 s (two API errors per poll, as expected); discovery mode on (its last POLL_ACK 1.4 s before); core set back to Ashoka; Sync 27.7 s after that last POLL_ACK skipped body and core as `firmware_version_unknown`, two warnings and no success toast, and nothing reached the master. The old code would have synced Ashoka: the watchdog's one DOWN fired while it still polled, and the polls after it re-cached the version. Restore (discovery off, Sync) sent both, and both loaded the config.
- Seen, not T-014: each API start rejects its first POLL_ACK, which arrives with two leading NUL bytes (PLAN.md Backlog).

## Implementation checklist

- [x] RED → GREEN: the generator emits 8 fields (`message_generator.test.ts`; a channel at 15000 ends `…:15000`)
- [x] RED → GREEN: `partitionConfigSync` in `serial/config_sync_gate.ts` (`config_sync_gate.test.ts`): below the minimum, unknown, `1.3.0` / `-dev.5` / `-RC.1` synced, and the master's sentinel-MAC entry gating body
- [x] RED → GREEN: the version cache in `handlePollResponse`: a poll sets the entry, a poll without a version clears it (amended 2026-11-27)
- [x] RED → GREEN: `syncControllerConfig` runs the gate; all skipped → no `DEPLOY_CONFIG`; mixed → only the synced locations; the reply carries `skipped`. Mutation: the gate dropped
- [x] Both minimum constants → `1.3.0`
- [x] Vue: `syncModuleSettings` toasts and i18n keys; `views/__tests__/ModulesView.sync.spec.ts`
- [x] Docs: QA `firmware-version-gating.md` (preconditions and the new cases); `maestro-channel-release.md` intro and case 11 → 8 fields
- [x] Pre-commit: api, vue and smoke gates; code review
- [x] Bench with Jeff (joint with ESP T-010) and the QA walk
- [x] Pre-push `/pr-review-toolkit:review-pr` (2026-11-30; run after the walk this time, so the walk is partly repeated). Fixed: the cache forgets offline controllers (POLL_NAK incl. during a flash, watchdog DOWN, serial link lost) and "Master Controller" in warnings (both Jeff); `ConfigSyncSkipReason` enum + discriminated union with a Vue drift test; Sync catches request failures (`sync_failed`, except 401 and read-only 503s); 10 s skip warnings; tests for the skip log, the real-seed body gate, polled-before-located, a 1.4.0 minimum and the Vue reply edge cases (all mutation-checked); QA cases 12–13 and doc fixes. Rest to the PLAN.md Backlog
- [x] Re-walk with Jeff: gating cases 1–2, 9, 12, 13 (2026-11-30, on `1e0053dc`)
- [x] PR #143 review (Copilot): a test that an unassigned controller the master NAKs is forgotten; sync trusts only versions received within the watchdog timeout (`freshFirmwareVersions`, replacing the watchdog-DOWN delete; Jeff, option A). Mutation-checked: the age check dropped, and `<` for `<=`
- [x] Bench with Jeff: QA case 14 (Sync with the master in discovery mode, after polls from an unassigned padawan; 2026-11-30, on `75854524`)
- [x] PLAN.md close-out at merge (PR #143, merged 2026-12-01)
