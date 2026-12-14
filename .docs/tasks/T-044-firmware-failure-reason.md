# T-044: Show why a firmware update failed

<!-- File: .docs/tasks/T-044-firmware-failure-reason.md. Branch: feature/T-044-firmware-failure-reason.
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

- **The reason on the row's pill,** and a reason per controller when several fail. The region shows one reason: the first known, else the first raw one.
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

<!-- Added when work starts. -->
