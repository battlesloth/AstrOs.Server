# T-044: Show why a firmware update failed

<!-- File: .docs/tasks/completed/T-044-firmware-failure-reason.md (completed 2026-12-15; PR #171). Branch: feature/T-044-firmware-failure-reason.
     PR title: "T-044: Show why a firmware update failed". -->

## Context

Found by the extra RC.1 bench pass on 2026-12-14 (issue 37 in the local `.data/regression-1.3.0-RC.1/ISSUES.md`; screenshots `st/shots/S3-terminal.png` and `S2b-terminal.png` there). Jeff, the same day: option A, an RC.2 task.

When a flash ends with a controller FAILED, the Firmware page says only "⚠ Body failed during Reboot" (or "during Flash"). It never says why:

1. **A known reason is saved but hidden.** Phase-C S3 (a crash-on-boot image; the master rolled back to RC.1):
   - The server sends `flashControllerResult` FAILED `error:"post_reboot_timeout"`, then `flashJobDone`.
   - `applyJobDone` (`stores/firmware.ts`, the scan after `collectFailedControllers`) sets `flashError = { reason: 'post_reboot_timeout' }`.
   - But `showFlashErrorRegion` (`views/FirmwareView.vue`) shows the region in the failed phase only when no controller FAILED or `flashError.detail` is set. Neither holds, so the written copy (`firmware_view.flash_errors.post_reboot_timeout`: "…did not report a matching firmware version within 90 seconds… verify the controller and retry") never shows.
2. **An unknown reason is dropped.** Phase-C S2 (the master's `esp_ota_end` forced to fail): the server sends FAILED `error:"ESP_FAIL"`, then `flashJobDone`. `ESP_FAIL` isn't in `KNOWN_FLASH_ERROR_REASONS`, so the scan sets nothing and the reason appears nowhere.

`applyJobFailed` (cancel, transfer errors) already sets `flashError` with the server's `detail`, so those paths show their reason today.

## Contract (pinned — do not change)

- **The WS frames and the server.** `flashControllerResult` and `flashJobDone` shapes, the per-controller `error` strings, and `FLASH_ERROR_REASONS` / `KNOWN_FLASH_ERROR_REASONS` are unchanged. No API change.
- **`FlashErrorEnvelope`** (`reason: FlashErrorReason`, `detail?`, `currentJobId?`), `setFlashError` as its single writer, and `dismissError`.
- **`flashErrorDetail`'s rule:** `detail ?? t('firmware_view.flash_errors.<reason>')`.
- **The region's markup and copy:** `data-test="mid-flash-error"`, the title keys from `flashErrorTitleKey`, the abort-reason line and Dismiss. No new i18n keys or text.
- **The result bar** (`failed_summary`, `failed_summary_multi`) and `FailedControllerSummary`.
- **`applyJobFailed`'s behaviour,** including its `internal_server_error` fallback for an unknown reason.

## Task

1. **Store, `applyJobDone`'s failure scan.** Keep the first FAILED entry whose `error` is a known reason → `setFlashError({ reason })`, as today. If no FAILED entry has a known reason, take the first FAILED entry with a non-empty `error` and call `setFlashError({ reason: 'internal_server_error', detail: error })`. This follows `applyJobFailed`'s fallback for unknown reasons, and the region then reads "Flash failed: ESP_FAIL". Leave `flashError` alone when it's already set (the existing `flashError.value === null` guard).
2. **View, `showFlashErrorRegion`.** In the `failed` phase, show the region whenever `flashError !== null`. Rewrite the comment above `flashErrorDetail` and inside `showFlashErrorRegion` to say so.
3. **Specs.**
   - **`views/__tests__/FirmwareView.spec.ts`:** "hides the region in failed phase when failedControllers has entries and flashError has no detail" pins today's hiding. Invert it deliberately: the region shows, with the reason's copy. Add a case where `post_reboot_timeout` renders its copy beside a FAILED row.
   - **`stores/__tests__/firmware.spec.ts`:**
     - an unknown `error` (`ESP_FAIL`) on a FAILED row, then job-done → `{ reason: 'internal_server_error', detail: 'ESP_FAIL' }`;
     - a known reason wins over an earlier unknown one;
     - an existing `flashError` isn't overwritten.
4. **QA plan, `.docs/qa/firmware-ota-phase-c-server.md`:**
   - S2's expected result: the page's error region reads "Flash failed: ESP_FAIL" under the "Body failed during Flash" result bar. The row pill shows only "Failed".
   - S3's expected result: the region shows the `post_reboot_timeout` copy.
   - The Finalizing steps stay as decision 3 (issue 38) leaves them.

**Amended by Jeff at the pre-push review (2026-12-15).** Step 1's "known reason" and its guard change:

- **Raw unless server-written.** Only a reason the orchestrator itself writes onto a FAILED row (`post_reboot_timeout`, the new `FAILED_ROW_REASONS` in `types/firmware.ts`) gets its copy. Every other row error shows raw as the detail under `internal_server_error`. The firmware's padawan errors `hash_mismatch` and `begin_rejected` share streamer codes' names, but those codes' copy blames the master's serial transfer (e.g. "Check that the master has free SD card space").
- **The job's reason wins.** The scan's reason replaces an earlier mid-job warning (e.g. `protocol_violation` from a malformed frame), as `applyJobFailed` already does, and the replaced one goes to `console.warn`. The warning stays only when no FAILED row has a usable reason. Step 3's "an existing `flashError` isn't overwritten" is inverted on purpose.

## Acceptance criteria

- [ ] A flash that ends with the master FAILED `post_reboot_timeout` shows the 90-second message in the page's error region.
- [ ] A flash that ends with a controller FAILED `ESP_FAIL` shows "Flash failed: ESP_FAIL".
- [ ] A cancel still shows its detail and abort reason, as before.
- [ ] A successful flash shows no error region.
- [ ] Mutations:
  - Restore the old failed-phase condition, and the inverted view spec fails.
  - Drop the unknown-reason fallback, and the `ESP_FAIL` store spec fails.
- [ ] `firmware-ota-phase-c-server.md` S2 and S3 updated.
- [ ] Bench, human-gated at the RC.2 regression: see Verification.

## Out of scope

- **The reason on the row's pill,** and a reason per controller when several fail. The region shows one reason: `post_reboot_timeout`, else the first raw one (amended 2026-12-15, above); the console gets every FAILED row.
- **Friendly copy for firmware error names** (`ESP_FAIL`, `ESP_ERR_…`). That's new copy for Jeff to word.
- **The "Finalizing…" pill and phase-C S5** (regression issue 38, its own decision).
- **A Cancel button** (regression issue 36, Backlog).
- **On a raw-API cancel, the region repeats the reason** ("Flash failed: http · Abort reason: http"). The UI sends `operator` as its reason, so this is cosmetic.

## Verification

- `cd astros_vue && npm run test:unit -- --run src/views src/stores` green, then the full `npm run test:unit -- --run` and `npm run build`.
- The two mutations above, each failing its spec.
- Bench, at the RC.2 regression. Use the throwaway master builds in the local `.data/regression-1.3.0-RC.1/fw/throwaway/` (from the RC.1 tag, stamped `1.3.0-dev.1`) and the Upload source:
  1. **S3:** flash `crash-on-boot-1.3.0-dev.1.bin` to the master. After 90 s the region shows the `post_reboot_timeout` message.
  2. **S2:** USB-flash `selfflash-fail-1.3.0-dev.1.bin` onto the master, then flash the release image to it. The region reads "Flash failed: ESP_FAIL".
  3. Put the master back on the release over USB.

## Implementation checklist

Test-first (`astros_vue/`). Baseline before any change: `npx vitest run src/views src/stores`, 21 files, 507 pass.

- [x] Store, `applyJobDone`'s failure scan (`stores/firmware.ts`): collect the non-blank `error` of each FAILED entry in `controllerStates`, in order. The first known reason → `setFlashError({ reason })`, else the first raw one → `setFlashError({ reason: 'internal_server_error', detail })`, all inside the existing `flashError.value === null` guard. The comment above the scan is rewritten (`flashJobDone` carries no reason; one reason, the first known else the first raw; an earlier `flashError` is kept). Specs in `stores/__tests__/firmware.spec.ts`, new describe "failure reason scan (the first known reason, else the first raw one)" under `applyJobDone`:
  - `ESP_FAIL` on Body's FAILED row, then job-done → `{ reason: 'internal_server_error', detail: 'ESP_FAIL' }`;
  - a known reason wins over an earlier unknown one (Body `ESP_FAIL`, then Core `post_reboot_timeout`; the spec checks the scan order is body, core) → `{ reason: 'post_reboot_timeout' }`;
  - a FAILED entry with an empty `error` is skipped (Body `''`, Core `ESP_FAIL` → `ESP_FAIL` as the detail); since the per-commit review, also a whitespace-only one (`it.each`);
  - since the per-commit review: of two unknown errors, the first is the detail (Body `ESP_FAIL`, Core `ESP_ERR_TIMEOUT` → `ESP_FAIL`);
  - an existing `flashError` (`protocol_violation`, as `useWebsocket`'s mid-stream catch sets it) is kept, with Body FAILED `ESP_FAIL` and with `post_reboot_timeout` (`it.each`).
  - RED: the `ESP_FAIL` and empty-error specs failed with `expected null to deeply equal { …(2) }`. The known-over-unknown spec and both keep-existing cases passed before the change: guards for the new fallback, caught by mutations M3, M4 and M6 below.
- [x] View, `showFlashErrorRegion` (`views/FirmwareView.vue`): in the failed phase the region shows whenever `flashError !== null`. The comment above `flashErrorDetail` and the one inside `showFlashErrorRegion` are rewritten to say so. Specs in `views/__tests__/FirmwareView.spec.ts`:
  - inverted on purpose: "hides the region in failed phase when failedControllers has entries and flashError has no detail" is now "shows the reason's copy in failed phase when failedControllers has entries and flashError has no detail" (title `Flash failed:`, detail the `internal_server_error` copy);
  - new: "shows the post_reboot_timeout copy after a FAILED row when the job ends", driven through the store's WS handlers (job started, Body's `flashControllerResult` FAILED `post_reboot_timeout`, `flashJobDone`): phase `failed`, failed `['Body']`, the region's detail the 90-second copy;
  - new: "shows an unknown reason raw after a FAILED row when the job ends", the same with `ESP_FAIL`: title `Flash failed:`, detail exactly `ESP_FAIL`.
  - RED: the inverted spec and the `post_reboot_timeout` spec failed at `region.exists()` (`expected false to be true`). The `ESP_FAIL` view spec passed once the store was fixed (a `detail` met the old rule); run against `HEAD`'s store it failed the same way (`expected false to be true`), and the fixed store was restored byte-identical (`cmp`).
- [x] Comments swept: the two in `FirmwareView.vue` and the store's scan comment above; in `types/firmware.ts`, the `post_reboot_timeout` entry said "the operator's per-row error renders" its copy (the page's error region does; the pill says only "Failed"), and the `FLASH_ERROR_REASONS` header now names a FAILED row's `error` at `flashJobDone` as a third path onto the envelope. Comments only: the tuple's values are unchanged.
- [x] Mutations, each over `src/views` and `src/stores` (514 specs; M7 and M8, added at the per-commit review, over 516), each file restored byte-identical (`cmp` and an unchanged `git diff` hash). The pre-push review corrected M2's and M5's counts, which predated the blank and first-of-two specs:

  | Mutation | Specs that failed |
  | --- | --- |
  | M1 View: the old failed-phase rule back (`failedControllers.value.length === 0 \|\| flashError.value.detail != null`) | 2: the inverted spec and the `post_reboot_timeout` view spec |
  | M2 Store: the unknown-reason fallback dropped | 5: the store's `ESP_FAIL` spec, both blank-error cases and the first-of-two spec, the `ESP_FAIL` view spec |
  | M3 Store: the fallback outside the `flashError === null` guard (a later unknown reason overwrites) | 1: keep-existing with `ESP_FAIL` |
  | M4 Store: only the first error counts (an earlier unknown beats a known) | 1: known over an earlier unknown |
  | M5 Store: the non-empty check dropped | 2: both blank-error cases |
  | M6 Store: the `flashError === null` guard dropped | 2: both keep-existing cases |
  | M7 Store: the last raw error instead of the first (per-commit review) | 1: the first of two unknown errors |
  | M8 Store: `.trim()` dropped from the blank check (per-commit review) | 1: the whitespace-only case |

QA and checks:

- [x] `firmware-ota-phase-c-server.md`: S2's expected result has the server send `flashJobDone` after the FAILED row, the pill shows only "Failed", the result bar reads "⚠ Body failed during Flash", and the page's error region reads "Flash failed: ESP_FAIL". S3's step 5 has the region read "Flash failed:" and the `post_reboot_timeout` copy, with "⚠ Body failed during Reboot" in the result bar. The region renders above the topology and the controllers panel (`FirmwareView.vue`'s template), so the plan says that rather than Task step 4's "under the result bar". The Finalizing note and S3's step 3 are unchanged (decision 3, issue 38).
- [x] Checks, after the last code edit (`astros_vue/`): `npm run format` and `npm run lint` exit 0 with no changes; `npx prettier --check --experimental-cli "src/**"`: "All matched files use Prettier code style!". `npm run build` (vue-tsc + vite): exit 0, with the usual DaisyUI `@property` CSS warning. `npx vitest run src/views src/stores`: 21 files, 516 pass; the full `npx vitest run`: 100 files, 2,176 pass, 1 todo. The API is untouched. Rerun after the review fixes.
- [x] Per-commit review (2026-12-15). Nothing Critical or Important. Fixed:
  - The "first raw error" rule wasn't pinned: taking the last one passed every spec. New spec with two unknown errors; M7 above.
  - A whitespace-only `error` would have shown "Flash failed:" with a blank detail (the server treats a blank detail as malformed). The scan checks `.trim() !== ''`; the blank spec runs `''` and `'   '`; M8 above.
  - "A successful flash shows no error region": the full-success `applyJobDone` spec now also checks `flashError` is null.
  - Comments: the store's scan comment said "applyJobFailed's fallback", but only the `internal_server_error` reason is shared (`applyJobFailed` keeps the server's detail), and it read as if every FAILED entry is scanned (entries still keyed by MAC aren't); the `types/firmware.ts` header named two paths onto the envelope where the first paragraph names three; the older `post_reboot_timeout` store spec's comment said the copy is reachable from the scan alone.
  - Wording: the two new view specs said "beside a FAILED row" (the region renders above the panel); this checklist said S3's region is "under" the result bar.
  - QA S5 step 4: with S3's image, both tabs also show the error region; the step now says so.
  - To the `PLAN.md` Backlog ("From the T-044 review"): the reason of a FAILED entry still keyed by MAC never reaches the page; the lock-release recovery replaces the scan's reason with `protocol_violation`.
- [x] Pre-push review (`/pr-review-toolkit:review-pr`, 5 agents, 2026-12-15). Nothing Critical. Jeff decided the two design findings (the amendment under Task). Fixed:
  - **Store scan** (`stores/firmware.ts`): matches `FAILED_ROW_REASONS`, not the full reason list; no `flashError === null` guard; one `[firmwareStore]` `console.warn` per failed job listing every FAILED row (`slot="error"`, and entries still keyed by MAC as `mac="error" (unmapped MAC)`, which are logged but not scanned), what it shows, and the warning it replaced, or "flashError unchanged: no slot has a FAILED row with a usable reason". The comment now says the scan order is the job snapshot's controller order, then slots first mapped later (not arrival order), and why firmware names show raw.
  - **View** (`FirmwareView.vue`): the region is hidden during a lock conflict, like the source strip and grid, so a tab that doesn't own the job shows only the lock notice during the 15 s window; the reason shows once the lock releases. The comment now says the result bar names the stage only for one controller.
  - **Specs, store:** a padawan's `hash_mismatch` and `begin_rejected` show raw (`it.each`); the keep-existing `it.each` is inverted (a row's `ESP_FAIL` or `post_reboot_timeout` replaces `protocol_violation`, and the warning names it); a warning is kept when the only row error is blank; `flashError` stays null with only blank errors or only a MAC-keyed FAILED entry, and the console says so; a FAILED row from a late-join snapshot supplies the reason; a FAILED row with no `error` doesn't throw; a second failed job shows its own reason. The older `post_reboot_timeout` spec now checks the whole envelope (no detail).
  - **Specs, view:** a pre-streamer abort (`release_not_found`, no FAILED rows) shows its copy; a cancel driven through the store shows its detail and abort reason (acceptance criterion 3); the lock-conflict gate; and, from the per-commit review of this pass, the operator who owns the job still sees the region (a mid-flash warning, then the job's reason) while the lock is held. One spec renamed to what it checks; the helper's comment says it calls the store's `apply*` actions (the WS composable is mocked).
  - **Comments and docs:** the `types/firmware.ts` header (copy vs detail; a fourth source, `completePendingResolution`'s `post_reboot_timeout`; `internal_server_error` is also the server's generic 500 body; the completed-plan path); `FlashErrorEnvelope`'s `detail` and `currentJobId` JSDoc; the flash-UI QA case 4 gains the error region, and its title and "`flashJobFailed` arrives" line now match a padawan's `data_retry_exceeded` ending with `flashJobDone`; `useWebsocket`'s comment on who replaces `flashError` now names `applyJobDone`; the header no longer says the select-phase banner always shows the reason's copy (`job_already_running_with_id`); phase-C S3's lock release follows at once (no 15 s window on the timeout path).
  - Mutations over `src/views` and `src/stores` (527 specs; N8, N9 and the M2 rerun over 528), each file restored byte-identical (`cmp` and an unchanged `git diff` hash):

    | Mutation | Specs that failed |
    | --- | --- |
    | N1 The scan matches `KNOWN_FLASH_ERROR_REASONS` again | 2: padawan `hash_mismatch` and `begin_rejected` |
    | N2 The old guard back (an earlier `flashError` is kept) | 2: both replace-the-warning cases |
    | N3 The region not gated on `lockConflict` | 1: the lock-conflict view spec |
    | N4 The raw fallback without its `firstRaw` check (a blank detail) | 4: keep-the-warning, both no-usable-reason cases, the missing-`error` spec |
    | N5 A snapshot FAILED row loses its `error` | 1: the late-join spec |
    | N6 The `typeof` guard dropped | 1: the missing-`error` spec |
    | N7 No `console.warn` | 4: both replace-the-warning cases, both no-usable-reason cases |
    | N8 The region gated on the lock itself, not the conflict | 1: the job-owner spec |
    | N9 MAC-keyed FAILED entries left out of the log | 1: the MAC-keyed no-usable-reason case |
    | M1 View: the old failed-phase rule back | 2 (as before) |
    | M2 Store: the raw fallback dropped | 11 |
    | M4 Store: only the first error counts | 1: `post_reboot_timeout` over an earlier raw error |
    | M5 Store: the non-blank check dropped | 4: both blank-error cases, keep-the-warning, only-blank-errors |
    | M7 Store: the last raw error instead of the first | 1: the first of two unknown errors |
    | M8 Store: `.trim()` dropped | 2: the whitespace-only case, only-blank-errors |

    M3 and M6 tested the removed guard; N2 replaces them.
  - Deferred to the `PLAN.md` Backlog ("From the T-044 review"): one slot for warning and reason; no region when no row has a usable reason; a raw firmware error under `internal_server_error`; an `isFlashErrorReason` guard; blank details through the single writer; `ControllerFlashState.error`'s shapes and English breadcrumbs; the malformed-`flashJobDone` catch; a refresh in the 15 s window; and three server-side items (no FAILED row's reason is logged except the FW_PROGRESS preview's, a `FW_DEPLOY_DONE` that stalls the job, a lost terminal event shown as success). The MAC-keyed item's wording now covers a second tab.
  - Checks after the fix pass (`astros_vue/`): `npm run format` (it reformatted two files) and `npm run lint` exit 0; `npx prettier --check --experimental-cli "src/**"`: "All matched files use Prettier code style!"; `npm run build`: exit 0 with the usual DaisyUI CSS warning; `npx vitest run src/views src/stores`: 21 files, 527 pass; the full `npx vitest run`: 100 files, 2,187 pass, 1 todo.
  - Per-commit review of this pass (2026-12-15). Nothing Critical. Important, fixed: nothing tested that the operator who owns the job still sees the region while the lock is held (gating on the lock itself passed every spec); the job-owner spec and N8 above. Minor, fixed: the log left out MAC-keyed FAILED entries while claiming every row (N9); the log's `[firmwareStore]` prefix; the stale `useWebsocket` comment; the scan-order comment; the server-logging wording in the Backlog note above; QA case 4's title and `flashJobFailed` line; the header's select-phase banner claim. Left as is: specs outside the scan's describe print the new warning to stderr.
  - Checks after the review fixes: `npm run format` and `npm run lint` exit 0; the prettier check passes; `npm run build` exit 0 (the DaisyUI CSS warning); `npx vitest run src/views src/stores`: 21 files, 528 pass; the full run: 100 files, 2,188 pass, 1 todo.
- [ ] Bench, at the RC.2 regression (Verification).
