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
- [x] Mutations, each over `src/views` and `src/stores` (514 specs), each file restored byte-identical (`cmp` and an unchanged `git diff` hash):

  | Mutation | Specs that failed |
  | --- | --- |
  | M1 View: the old failed-phase rule back (`failedControllers.value.length === 0 \|\| flashError.value.detail != null`) | 2: the inverted spec and the `post_reboot_timeout` view spec |
  | M2 Store: the unknown-reason fallback dropped | 3: the store's `ESP_FAIL` and empty-error specs, the `ESP_FAIL` view spec |
  | M3 Store: the fallback outside the `flashError === null` guard (a later unknown reason overwrites) | 1: keep-existing with `ESP_FAIL` |
  | M4 Store: only the first error counts (an earlier unknown beats a known) | 1: known over an earlier unknown |
  | M5 Store: the non-empty check dropped | 1: the empty-error spec |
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
- [ ] Bench, at the RC.2 regression (Verification).
