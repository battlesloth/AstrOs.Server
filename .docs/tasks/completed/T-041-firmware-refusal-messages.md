# T-041: Tell the operator which controller needs a firmware update when a run or command is refused

<!-- File: .docs/tasks/completed/T-041-firmware-refusal-messages.md (completed 2026-12-16; PR #172). Branch: feature/T-041-firmware-refusal-messages.
     PR title: "T-041: Tell the operator which controller needs a firmware update when a run or command is refused". -->

## Context

This is the UI half of Jeff's decision A for 1.3.0-RC.1 regression issue 32 (2026-12-14). T-040 makes the API refuse runs, uploads, playlists, remote-control runs and direct commands with a 409 while any controller they would message reports firmware below the minimum, and it drops `SERVO_TEST` to such a controller.

Without this task, each of those screens shows its generic failure ("Failed to run script" and the like). The operator isn't told which board is the problem or what to do about it. Config sync already words this case well in ModulesView: `module_view.sync_skipped_below_minimum`, "{controller}: firmware {version} is older than {minimum}, update its firmware first", with the master shown by its role. This task reuses that wording.

**Needs T-040** (the wire shape below) on `develop` first.

From T-040's pre-push review (2026-12-14), for this task:
- The Script Test modal's **Run** (`AstrosScriptTestModal.vue` `runClicked`) ignores the store's result and closes the modal, so a 409 there shows nothing at all today, not a generic failure.
- The Vue mirror of `SkippedController` (`models/controllers/skippedController.ts`) and its comments describe a sync-only skip; the API side now names the 409 too (`FirmwareBelowMinimumSkip`, and `FirmwareBelowMinimumResponse` in `models/networking/firmware_gate_responses.ts`).
- A direct command or servo test is refused only for its own controller; runs and uploads are refused while any controller is low. A version below the minimum now outlives a missed poll, so a refusal can follow a board going grey (by a POLL_NAK) for about 4 s, until 10 s after its last POLL_ACK.

## Contract (pinned — do not change)

- **T-040's 409 body**, consumed as is:

  ```json
  { "error": "firmware_below_minimum", "message": "…", "refused": [SkippedController…] }
  ```

  `SkippedController` is the existing Vue model `models/controllers/skippedController.ts` with `ConfigSyncSkipReason.FirmwareBelowMinimum`.
- **The i18n key** `module_view.sync_skipped_below_minimum` and its text stay unchanged. So does ModulesView's sync toast behaviour.
- **The WS `LocationStatus` field `firmwareCompatible`** stays unchanged (it's already sent per controller).
- **The return shapes** of `scriptsStore.runScript` / `uploadScript` and `playlistsStore.runPlaylist` (`{ success, error, … }`) gain at most an optional `refused` field. Existing fields keep their meaning.

## Task

1. **Shared helper.** Add one helper, next to `refusedUploadProblems` (a local function in `stores/scripts.ts`) or in `utils/`, that reads an axios error and returns its `refused` list only when the status is 409 and `error === 'firmware_below_minimum'`, else `[]`. Move ModulesView's skip-message formatter (`skippedMessage`), which shows the master by its role, into the same shared module so both callers word it identically. ModulesView keeps its behaviour.
2. **Toasts at every caller of a gated endpoint.** Show one warning toast per refused controller, using that formatter, instead of the generic failure toast:
   - `ScriptsView` Run and Upload;
   - `AstrosScriptTestModal` Upload and Run;
   - `PlaylistsView` Play;
   - `MobileRemoteView`, through `useRemoteCommands`;
   - `ScripterView`'s channel Test (`SCRIPTS_TEST_CHANNEL`).
3. **Servo test.** In `AstrosServoTestModal`, when the channel's controller reports `firmwareCompatible: false`:
   - the **Enable Test** button is disabled, with a tooltip whose text uses the same formatter;
   - the slider and the number input stay disabled.

   This follows the firmware-lock pattern (d.7 § 3), including a reason exposed to screen readers (not only in a CSS `data-tip`).

   "Reports `firmwareCompatible: false`" here means the status the Modules page shows red, `FIRMWARE_INCOMPATIBLE` (up, with `firmwareCompatible: false`). A DOWN status also carries `false`, and a grey board is not blocked (QA case 16).

   **Amended 2026-12-15 (Jeff, from the per-commit review):** the reason shows as a notice under the slider (an `alert-warning` box, for contrast, in an always-present `role="status"` region), and Enable's `aria-describedby` points at it. There is no tooltip: DaisyUI's 20rem tooltip, centred on Enable, overflowed the 300 px modal and was clipped (it cut the controller's name), and a tooltip on a disabled button can't be reached by touch or keyboard.

   **Decided 2026-12-15 (Jeff, from the pre-push review):** on `/mobile` the warnings last 3 s, as the error toast they replace. The toast stack sits over **Stop All**, and 10 s warnings, one per low controller per press, covered it. Every other page keeps 10 s. The overlap itself is pre-existing and in the `PLAN.md` Backlog.
4. **Unit tests** for the helper, for each store's mapping, and for the modal's disabled state.
5. **QA plan.** Add the UI half to `.docs/qa/firmware-version-gating.md`, the same cases T-040 adds: the toasts each screen shows, and servo test disabled.

## Acceptance criteria

- [ ] A 409 `firmware_below_minimum` shows one warning toast per refused controller on each of these, and not the generic failure toast:
  - [ ] Scripts page Run;
  - [ ] Scripts page Upload;
  - [ ] Script Test modal Upload and Run;
  - [ ] Playlists Play;
  - [ ] the mobile remote;
  - [ ] the scripter's channel Test.
- [ ] The toast text equals ModulesView's sync text for the same controller, with the master shown by its role.
- [ ] Any other failure on those screens behaves as before.
- [ ] Servo test on a channel whose controller shows `FIRMWARE_INCOMPATIBLE` (red: up, with `firmwareCompatible: false`):
  - [ ] Enable Test is disabled;
  - [ ] the reason shows under the slider and is Enable's description for a screen reader (amended 2026-12-15, Task item 3);
  - [ ] no `SERVO_TEST` frame is sent.
- [ ] ModulesView's sync toasts are unchanged, and its existing tests still pass.
- [ ] `firmware-version-gating.md` has the UI cases.
- [ ] Bench, human-gated with T-040 at the RC.2 regression: each screen's toast names the padawan, and servo test on a core channel can't be enabled.

## Out of scope

- **The API gate:** T-040.
- **Disabling Run, Upload or Play ahead of time** while a controller is incompatible. The server refuses, and the toast explains. A pre-check is a separate UX decision.
- **New wording.** This task reuses the sync key; a separate "can't run" text would be a copy decision for Jeff.
- **Release notes** (decision B): `PLAN.md` § 1.3.0 RC.2 fixes.

## Verification

- `cd astros_vue && npm run test:unit -- --run` green (new and existing specs, including `stores/__tests__/scripts.spec.ts` and ModulesView's), and `npm run build` green.
- Mutation: map the 409 to the generic path in one store and confirm its spec fails.
- Bench, with T-040 at the RC.2 regression:
  1. With the padawan on 1.2.2, use each screen from the acceptance list.
  2. Each shows "Ashoka: firmware 1.2.2 is older than 1.3.0, update its firmware first" (or the master's role name, if the master is the low board).
  3. Servo test on a core channel can't be enabled.

## Implementation checklist

- [x] Shared module `utils/firmwareRefusal.ts`: `firmwareRefusedControllers(error)` (409 + `firmware_below_minimum` only; `playlist_cycle` is also a 409) and the skip formatter moved from ModulesView; `composables/useFirmwareRefusal.ts` shows one warning per controller (ModulesView's 10 s). ModulesView uses both, behaviour unchanged. Tests first.
- [x] Stores: `scriptsStore.runScript` / `uploadScript` and `playlistsStore.runPlaylist` add `refused` to the failure only when the list is non-empty; `useRemoteCommands` passes it through. Tests first.
- [x] Callers: ScriptsView Run and Upload, Script Test modal Upload and Run, PlaylistsView Play, MobileRemoteView, ScripterView channel Test warn per controller instead of the generic failure. View tests where a spec exists.
- [x] Servo test: `ServoTestEvent` gains the `location` (`AstrosEspModule` fills it, beside the address and name); the modal reads that location's status from the controller store and disables Enable Test, the slider and the number input while it is `FIRMWARE_INCOMPATIBLE`, with the reason in a notice under the slider that `aria-describedby` points at (amended, see Task item 3). Tests first.
- [x] The Vue `SkippedController` comments name the 409 as well as the sync skip.
- [x] QA plan: the UI cases in `.docs/qa/firmware-version-gating.md`.
- [x] Verification: unit tests, build, format, lint; mutation (one store's 409 mapped to the generic path fails its spec). 106 files / 2241 tests, both builds, prettier and lint clean (2026-12-15). Mutations caught: either store's `refusedField` dropped, the error-code check, the servo modal's watcher, Enable's and the slider's guards. The bench items run at the RC.2 regression.
- [x] Bench walk, driven with Playwright (2026-12-15; the padawan flashed to 1.2.2 and back to 1.3.0-RC.1): `firmware-version-gating.md` cases 15–17 pass. On 1.2.2, every refused path (channel Test, Scripts Run and Upload, the Script Test modal's Upload and Run, Playlists Play, `/remotecontrol`, `/mobile`) answered 409 with Ashoka's entry and showed "Ashoka: firmware 1.2.2 is older than 1.3.0, update its firmware first" (3.0 s on `/mobile`). Core's servo test disabled Enable, the slider and the number box, with the notice as Enable's description; body's servo test, a body channel's Test and Stop All went through. Case 16: 409 0.15 s after core went grey, one 200 4.5 s after it, 200 at 15 s, and 409 again once it came back red. Case 17: every path answered 200 with its success toast, and the runs loaded on both boards. Servo motion was read from the consoles, not watched.
