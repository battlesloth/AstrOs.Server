# QA — Firmware OTA Phase C (server-side)

Manual bench plan for the Finalizing state and 90 s `finalizeTimer` introduced by Phase C server-side work (its "Finalizing…" UI pill is not reachable today: see the note before S1). Mirrors the firmware-side C.1–C.3 test scenarios from the server viewpoint and adds server-specific cases (cancel during Finalizing, late-join mid-Finalizing, test-override observable in < 1 s). Run end-to-end against the bench rig before opening the Phase C server PR against `develop`.

## Preconditions

- **Spare master ESP32 required.** Use a lolin_d32_pro or metro_s3 reconfigured via `main.cpp` role-config as a spare master. NEVER test on the production master — Phase C exercises the master's self-flash path, which involves rebooting the master into new firmware.
- USB serial tether between the spare master and the server host.
- Server built from `feature/firmware-ota-phase-c-server` and running: `cd astros_api && npm run start:tsx`. Ports 3000 (API), 5000 (WebSocket).
- Vue app running: `cd astros_vue && npm run dev`. Browser at `http://localhost:5173`. Navigate to `/firmware`.
- At least one padawan (Body or Core) online and connected for multi-controller deploys (S1, S4, S5).
- Firmware binary available — either a GitHub release in the configured `FIRMWARE_REPO` or a pre-uploaded binary via `POST /api/firmware/upload`.
- Auth session active. Export a token once:
  ```bash
  TOKEN=$(curl -s -X POST http://localhost:3000/api/login \
    -H 'Content-Type: application/json' \
    -d '{"username":"admin","password":"<pw>"}' | jq -r .token)
  ```
- WebSocket inspector connected to `ws://localhost:5000`. Browser devtools console works (`new WebSocket('ws://localhost:5000')`, attach `onmessage` printing `JSON.parse(e.data)`), or use `wscat`.
- Devtools Network and Console tabs open for HTTP + WS observation.

## Test cases

> **What the page shows during Finalizing (RC.1 bench, 2026-12-14).** The server sends no live frame when the master enters Finalizing (`flash_orchestrator.ts`, by design). The operator's tab shows the master row as "Updating" with the **Reboot** stage for the whole window, and the "Finalizing…" pill never appears (regression issue 38; Jeff, 2026-12-14: Backlog). To see when the window starts:
> - `GET /api/firmware/flash` returns the job with the master's `stage: "FINALIZING"`.
> - The API log says `flash orchestrator: controllerId=00:00:00:00:00:00 entered Finalizing for job=…; awaiting post-reboot heartbeat`.
>
> **Debug builds (S2, S3).** Build them from the release tag with one throwaway commit (never pushed). `scripts/version_gen.py` then stamps `<VERSION>-dev.1`, which differs from the release. S3 needs that difference: with the release's own version, the rolled-back master's heartbeat would match and the job would end Done. Flash them with the Upload source, or over USB where a step says so.

### S1 — Master self-flash happy path (mirrors firmware C.1)

**Steps:**
1. Open `/firmware` in the browser.
2. Select the spare master plus one padawan (e.g., Body or Core) as deploy targets.
3. Pick a firmware source (GitHub release or uploaded binary).
4. Click "Flash firmware", confirm in the modal.
5. Observe the padawan row: `Queued → UploadingToMaster → Sending → Verifying → Flashing → Rebooting → VersionConfirmed`.
6. When the master emits DEPLOY_DONE (all padawan rows are terminal), observe the master row, and poll `GET /api/firmware/flash`.
7. After the master's post-reboot POLL_ACK arrives, observe the page.

**Expected:**
- Step 5: The padawan row's stages run Download → Transfer → Verify → Flash → Reboot and it lands on green "Done". The master row shows "Updating" with the Download, then Transfer, stage while the padawan flashes (the master holds the file).
- Step 6: The master row shows "Updating" with the Reboot stage. `GET /api/firmware/flash` shows the master `FINALIZING`. No job-complete banner yet: `flashJobDone` has NOT been emitted.
- Step 7: The master row flips to green "Done" (`flashControllerResult` VERSION_CONFIRMED with `finalVersion`), then `flashJobDone` and `lockStateChanged { locked: false }` arrive. The result bar reads all updated.
- `GET /api/firmware/flash` returns `null`; a new POST flash is accepted.
- Timing on the bench (metro_s3, 1.29 MB image): about 2.5 min to send the file to the master, 3.5 more min to the padawan, and a Finalizing window of about 4 s.

### S2 — Master self-flash failure (mirrors firmware C.2)

**Steps:**
1. Build a debug master that forces its self-flash to fail: in `lib/OtaWriter/src/OtaWriter.cpp`, `handleLocalFlashReq`, set `err = ESP_FAIL;` right after `err = esp_ota_end(otaHandle_);`. (`handleEnd` is the padawan wire path; editing it leaves the master's self-flash working.)
2. USB-flash it onto the spare master and check the master reports `<VERSION>-dev.1`.
3. Deploy any valid image to the spare master (a padawan may ride along).
4. Observe the master row after DEPLOY_DONE arrives.
5. Put the master back on the release over USB.

**Expected:**
- The master console logs `handleLocalFlashReq: esp_ota_end failed: ESP_FAIL`, and the server sends `flashControllerResult` FAILED `error: "ESP_FAIL"` at DEPLOY_DONE, then `flashJobDone`.
- The master row's pill turns **red "Failed"** at once. The pill shows only "Failed", not the reason.
- NO Finalizing: `GET /api/firmware/flash` never shows `FINALIZING`. The result bar reads "⚠ Body failed during Flash".
- The page's error region (red, above the topology and the controllers panel) reads "Flash failed: ESP_FAIL", with a Dismiss button. `ESP_FAIL` has no copy of its own, so the region shows it raw.
- `lockStateChanged { locked: false }` arrives 15 s after `flashJobDone` (the rebootTimer window, unchanged from Phase B).
- `GET /api/firmware/flash` returns `null` after lock release.

### S3 — Post-reboot timeout (mirrors firmware C.3 with auto-rollback)

**Steps:**
1. Build a debug image that crashes immediately on boot: `abort();` as the first line of `app_main` in `src/main.cpp`. Its version must differ from the master's (the `-dev.1` stamp does).
2. Deploy it to the spare master only (Upload source).
3. Observe the master row after DEPLOY_DONE arrives with `master=PENDING`.
4. Watch the master console and the API log as the master crashes and rolls back.
5. Wait out the full 90 s finalizeTimer window without taking any action.

**Expected:**
- Step 3: The master row shows "Updating" with the Reboot stage (see the note above); `GET /api/firmware/flash` shows `FINALIZING`.
- Step 4: The console shows the crash image's `abort() was called`, then the bootloader loading the other OTA slot (`Loaded app from partition at offset …`) on the old version, and `Master OTA rollback cancelled — running image is now valid`. The API logs `flash heartbeat: master POLL_ACK firmwareVersion=<old> does not match expected <new> … ignoring` every ~4 s; mismatched heartbeats don't resolve the window.
- Step 5: At 90 s after the master entered Finalizing, the API logs `finalizeTimer expired after 90000ms`, and the server sends `flashControllerResult` FAILED `error: "post_reboot_timeout"`, then `flashJobDone`. The master row's pill flips to **red "Failed"** (the pill shows only "Failed"), and the result bar reads "⚠ Body failed during Reboot". The page's error region (red, above the topology and the controllers panel) reads "Flash failed: Master controller did not report a matching firmware version within 90 seconds. The flash may have failed; verify the controller and retry.", with a Dismiss button.
- `lockStateChanged { locked: false }` follows at once (the timeout path releases the lock in `completePendingResolution`, with no 15 s rebootTimer). Master is still functional on the old image.
- `GET /api/firmware/flash` returns `null`.

### S4 — Cancel during Finalizing

The Firmware page has no Cancel during a flash (`firmware-ota-flash-ui.md` § Known limitations; regression issue 36, Backlog), so this case cancels through the API.

**Steps:**
1. Deploy the S3 crash-on-boot image to the spare master. Its Finalizing window lasts the full 90 s, so there is time to cancel.
2. Once `GET /api/firmware/flash` shows the master `FINALIZING`, cancel:
   ```bash
   curl -X DELETE http://localhost:3000/api/firmware/flash \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"reason":"qa-cancel"}'
   ```
   Without a body the reason is `http`.
3. After cancelling, wait past the original 90 s timeout window and observe the UI and server logs.

**Expected:**
- The DELETE answers 200 `{ jobId, cancelled: true }`, and `GET /api/firmware/flash` returns `null` right after it.
- The master row flips to red "Failed" (`flashControllerResult` FAILED `error: "aborted: qa-cancel"`), and `flashJobFailed { reason: "aborted", abortReason: "qa-cancel" }` arrives. The page's error region shows the abort reason. Lock released.
- The finalizeTimer is disposed and does **not** fire later. After waiting past the timeout window, there is no further `flashControllerResult`, `flashJobFailed` or `lockStateChanged` for the job, and no `finalizeTimer expired` line in the API log.

### S5 — Second tab during Finalizing

**Steps:**
1. Deploy to the spare master (S1's flow, or S3's image for a 90 s window).
2. Once `GET /api/firmware/flash` shows the master `FINALIZING`, open a **second browser tab** (or incognito window) on `/firmware`, logging in if prompted.
3. Observe the second tab's initial render.
4. Wait for the job to end.

**Expected:**
- Step 3: The second tab shows the lock-conflict notice ("Firmware update in progress / Another operator started a firmware update at {since}") and no controller rows, as `firmware-ota-flash-ui.md` case 5 designs. A tab opened by the same user gets the same notice (§ Known limitations: `ownJobId` isn't persisted). The in-flight snapshot is in `GET /api/firmware/flash` and the late-join `flashJobStarted` frame, not on screen.
- Step 4: When the job ends, the second tab's notice clears and both tabs show the same terminal state for the master (green "Done" for S1; red "Failed" for S3, with the page's error region showing the `post_reboot_timeout` message above the panel). The `flashControllerResult` broadcast reaches every client.
- No stale-snapshot artifacts (the second tab must not show all controllers as "Queued").

### S6 — Test override observable in < 1 s

**Steps:**
1. In the vitest unit-test harness, configure `FlashJobOrchestratorOpts.config.finalizeTimeoutMs = 500`.
2. Trigger the orchestrator's Finalizing path via the test fixture (inject a DEPLOY_DONE with `master=PENDING`; do not send a matching POLL_ACK).
3. Observe the timeout-resolution flow.

**Expected:**
- Within ~500 ms of the DEPLOY_DONE injection, the `post_reboot_timeout` outcome fires (the `flashControllerResult` event and the timer-fired assertion pass).
- The `finalizeTimer` observable value is `null` after resolution (timer is cleared).
- This confirms the test-override path works — the `finalizeTimeoutMs` option is honored at construction time and is not hard-coded at 90 000 ms.

> **Note:** This case validates the test infrastructure, not a user-visible UI behavior. The `finalizeTimeoutMs` override is not exposed to operators in production.

## Negative coverage notes

- **Server restart mid-Finalizing:** The `JobLock` and finalizeTimer are in-memory. On restart, all in-flight state is dropped. The master's post-restart POLL_ACK with the new version returns `no_active_job` from `decidePostDeployHeartbeat` (silent server log). Operator must verify the master version manually and retry if the flash actually failed. Acceptable for this PR; restart-recovery is out of scope.

- **Two heartbeats race during Finalizing:** First heartbeat fires, mutates rows, clears the finalizeTimer, and releases the lock. Second heartbeat hits `finalizeTimer === null && rebootTimer === null` and is a no-op. Covered by the orchestrator unit test "first-fire-wins" assertion. No manual bench action needed.

- **finalizeTimer fires while a heartbeat is in flight:** The JavaScript event loop is single-threaded, so the heartbeat handler and the timer callback can never truly interleave — whichever runs first resolves the job to completion. If the heartbeat runs first, it calls `clearTimeout(finalizeTimer)`, so the scheduled timer callback is cancelled and never executes. If the timer runs first, it resolves the job and releases the lock (`currentJob = null`); the later heartbeat then finds `finalizeTimer === null && rebootTimer === null` and returns a no-op, with `completePendingResolution`'s `currentJob === null` early-return as the backstop. Either way no double-resolution is possible. Covered by unit tests; no manual bench action needed.

- **DELETE /api/firmware/flash with no active job during Finalizing teardown:** If an operator cancels after the finalizeTimer has already fired and resolved the job, the lock is already released. Cancel returns 404 `no_active_job` — not 200 — and no further events are emitted. This is correct behavior; the job is already terminal.
