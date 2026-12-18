# Firmware OTA — Vue UI QA

Manual operator-flow QA for the `/firmware` view shipped across phase D (PRs d.1–d.6). Run end-to-end after d.6 merges. Unit-level coverage of the WS dispatcher, store handlers, type mapping, and lock-aware components lives in vitest (see latest `cd astros_vue && npx vitest run` for current count).

## Preconditions

- AstrOs.Server running with a working `~/.config/astrosserver/database.sqlite3` and a connected ESP fleet. The bench rig (see `project_bench_servo_geometry`) is sufficient for visual flow tests; real flash tests need an actual fleet.
- Today's bench, which cases 1 and 13–15 are written against: Body is the master (`00:00:00:00:00:00`) and Core the padawan "Ashoka", both synced (green dot) and on the same release (at the RC.1 regression, `1.3.0-RC.1`). Dome has no controller.
- Vue app running: `cd astros_vue && npm run dev`. Browser at `http://localhost:5173`.
- Devtools open with the Network and Console tabs visible.
- Login credentials handy.
- For tests that simulate a second operator: a second browser (or incognito window) ready.

## Test cases

### 1. Cold-load with no flash in flight

Bench as in Preconditions: Body (master) and Core ("Ashoka") synced and on the release the fleet runs; no controller on Dome.

1. Stop and restart the server (clean state).
2. Log in and navigate to `/firmware`.
3. Wait until the releases have loaded (the release dropdown, at the right of the source strip, is enabled) and Body and Core show green dots.
4. **Pass:** the page chrome renders: the "Firmware" header and the "Push firmware…" subtitle.
5. **Pass:** the SourceStrip shows the GitHub/Upload toggle and "No release selected".
6. **Pass:** the Topology card and the Controllers panel render below it.
7. **Pass:** the Controllers panel lists Body, Core and Dome. Body and Core show the fleet's version bare, with no `v` (on today's bench, `1.3.0-RC.1`), a green (online) dot and no pill. Dome shows `—` with the "Offline" pill.
8. **Pass:** no row says "up to date", shows an arrow (→) or shows the "Up to date" pill.
9. **Pass:** the action bar reads "Pick a source", and "Flash firmware" is disabled.
10. **Pass:** the DevTools console shows no warnings.
11. **Fail:** a row reads "· up to date" before a release is picked (for example `1.3.0-RC.1 · up to date` or `— · up to date`), as before T-043.

### 2. Happy-path flash (select → confirm → flashing → done)

**Steps:**
1. From `/firmware`, pick a GitHub release that's a valid upgrade from current.
2. Tick Body and Core.
3. Click "Flash firmware".
4. Confirm modal opens; click "Push firmware".

**Expected:**
- Modal lists source tag + target controllers with version deltas + power warning.
- After confirm: phase transitions to `flashing`. Topology shows animated dashed lines on connected segments; the STAGES board appears below, one column per controller, with Body's Download row highlighted once the upload starts.
- ControllerRow on the right switches from checkbox mode to status pill ("Updating" for active, "Queued" otherwise).
- Each row keeps its version delta beside the status pill. Once a controller reports the new version, its Done row reads `<new version> · up to date`; a same-release re-flash reads `<version> · up to date` beside Updating or Queued from the start. Neither is a defect.
- WebSocket events `flashControllerUpdate` flow in as stages progress: `UPLOADING_TO_MASTER → SENDING → VERIFYING → FLASHING → REBOOTING → VERSION_CONFIRMED`.
- On completion: phase → `done`. Result bar shows "✓ All N controller(s) updated" on green background. Done button.
- Click Done → returns to `select` phase, panel resets, controllerStates cleared.

### 3. Failure path — server returns 4xx synchronously

**Steps:**
1. Make the GitHub fetch fail (e.g., disconnect network temporarily, or pick a release tag that doesn't exist on disk).
2. Pick a release, tick controllers, click Flash, confirm.

**Expected:**
- POST `/api/firmware/flash` returns 4xx (e.g., 400 `release_not_found` or 502 `release_lookup_failed`).
- Phase rolls back to `select`.
- Inline error banner appears above the action bar with the localized error copy.
- Banner has "Try again" and "Dismiss" buttons. Try again is disabled until the underlying issue is fixed (e.g., source still missing); Dismiss clears the banner.

### 4. Failure path — a padawan fails mid-flash

**Steps:**
1. Pick a release with a real download.
2. Start the flash.
3. Wait until Core's row shows transfer progress above 0 (stage SENDING), then pull Core's power. Leave it off until the job ends, so the master's data retries run out. (Pulled before any progress, the master gives up with `begin_ack_timeout` instead; powered back on mid-retry, the outcome isn't certain.)

**Expected:**
- No `flashControllerUpdate` with stage `FAILED` for Core: the master records the abandoned transfer (`data_retry_exceeded`) only in its deploy result. The WS emits `flashControllerResult` with Core's `FAILED` row, then `flashJobDone`, not `flashJobFailed`.
- Phase → `failed`. Result bar shows "⚠ Core failed during transfer" (or matching stage) on red background.
- The failed controller's row shows the red `!` glyph on the topology, red status pill on the panel.
- The page's error region (red, above the topology and the controllers panel) reads "Flash failed: data_retry_exceeded", with a Dismiss button. (A job that ends with `flashJobFailed` instead shows the server's detail, else the reason's copy.)
- Click Done → resetToSelect clears terminal state.

### 5. Late-join — open page during another operator's flash

**Steps:**
1. Operator A: start a flash from one browser. Wait for it to be mid-flight (stage SENDING or VERIFYING).
2. Operator B: open a second browser, log in, navigate to `/firmware`.

**Expected:**
- Operator B sees a lock-conflict alert above the SourceStrip ("Firmware update in progress / Another operator started a firmware update at {since}").
- SourceStrip + Topology + Controllers panel are NOT rendered for Operator B (lock conflict suppresses the working UI).
- The global `AstrosLockStateBanner` also appears at the top of Operator B's page.
- When Operator A's flash completes, Operator B's lock-conflict alert clears automatically (WS `flashJobDone` triggers store update, lock releases).

### 6. Cold-load while own flash is in flight

**Steps:**
1. Start a flash.
2. While flashing, refresh the page (F5).

**Expected:**
- `firmwareStore.fetchCurrentJob()` runs on mount; HTTP GET `/api/firmware/flash` returns the active job.
- WS late-join also delivers `flashJobStarted`; both paths converge on the same state via the store's idempotency.
- The page shows the in-flight UI (flashing phase). `isOwnJob` is `true` since `ownJobId` was captured from the earlier POST response — **but** this state is lost across a page refresh, so the user effectively sees the in-flight state without "ownership." **Known limitation:** post-refresh, the lock-conflict alert WILL appear because `ownJobId` is no longer set. The flash continues server-side regardless. The QA expectation: page shows flashing UI either way; the conflict alert vs. flashing UI distinction is acceptable in either direction post-refresh.

### 7. Lock-aware write button — global enforcement

**Steps:**
1. Start a flash from `/firmware`.
2. While flashing, navigate to other write surfaces: `/modules`, `/scripts`, `/playlists`, `/utility`.

**Expected:**
- Every `AstrosWriteButton` instance (Save module, Save script, etc.) is disabled.
- Hovering the disabled button shows the lock-active tooltip ("A firmware update is in progress — write actions are disabled until it completes.").
- When the flash completes, write buttons re-enable automatically.

### 8. Tab-close mid-flash

**Steps:**
1. Start a flash.
2. While flashing, close the tab (the page has no Cancel during a flash; don't click Done).

**Expected:**
- The flash continues server-side (verify via server logs or by reopening `/firmware` and confirming the lock-conflict alert).
- No `beforeunload` cancel signal is sent.
- After re-opening `/firmware`: the in-flight UI (or lock-conflict alert per #6) renders.

### 9. Network failure during flash POST

**Steps:**
1. Pick a release, tick controllers.
2. Disconnect network or stop the server.
3. Click Flash → Confirm.

**Expected:**
- POST hangs up to the 30s timeout.
- Phase rolls back to `select`.
- Error banner shows `network_error` copy ("Couldn't reach the server...").
- DevTools console shows the underlying axios error (the `console.error` breadcrumb in `startFlash`'s catch).

### 10. WS reconnect during flash

**Steps:**
1. Start a flash.
2. During flashing, kill the WS connection (e.g., briefly disconnect network).
3. Wait 3s+ for `useWebsocket`'s reconnect.

**Expected:**
- Vue reconnects; server emits a fresh `flashJobStarted` snapshot.
- The store's `applyJobStarted` replaces (not merges) controllerStates from the snapshot.
- UI remains coherent — no stale per-controller stages from before the disconnect.

### 11. `prefers-reduced-motion`

**Steps:**
1. DevTools → Rendering → Emulate CSS media → `prefers-reduced-motion: reduce`.
2. Start a flash (or view the d.3 Storybook `Flashing` story).

**Expected:**
- Topology dashed-line animation halts (lines still dashed but not flowing).
- All other UI behavior unchanged.

### 12. Dev-mode invariant warnings

**Steps:**
1. With `npm run dev`, navigate to `/firmware`.
2. Open the DevTools console.
3. Force fleet states to trigger each dev warning:
   - Set all three controllers to non-master via a manual controllerStore mutation in the console (or a temporary code edit): expect `[FirmwareView] no controller is flagged isMaster — topology will not render.` warn.
   - With `phase=flashing` but no controllerStates yet (visible briefly between POST and WS): expect `[AstrosFirmwareControllersPanel] progressByControllerId is undefined during phase="flashing"` warn (if the panel renders before the WS event lands).

**Expected:**
- Warns fire only in dev. Production build (`npm run build`) strips them via `import.meta.env.DEV`.

### 13. Pick the release the fleet already runs

Bench as in case 1: Body (master) and Core ("Ashoka") synced and on the release the fleet runs; no controller on Dome.

1. Open `/firmware` with the GitHub source.
2. In the release dropdown at the right of the source strip (it shows — until a release is picked), pick the release the fleet runs (on today's bench, `v1.3.0-RC.1`).
3. **Pass:** Body and Core each read `<the fleet's version> · up to date` (for example `1.3.0-RC.1 · up to date`), with no arrow (→) and no target version after it.
4. **Pass:** Body and Core each show the "Up to date" pill on the right.
5. **Pass:** Dome reads `— → <the picked release>` (for example `— → v1.3.0-RC.1`) with the "Offline" pill, and its checkbox is disabled.
6. Tick Core, then click "Flash firmware".
7. **Pass:** the confirm modal's Core line reads `<the fleet's version> · up to date`, with no arrow.
8. Click "Cancel". Don't flash.
9. **Fail:** a row or the modal line reads `<version> → v<the same version>` (for example `1.3.0-RC.1 → v1.3.0-RC.1`), or Body or Core has no pill, as before T-043.

### 14. A board below the minimum shows an upgrade, never "up to date"

Bench as in case 1, with Core rolled back to 1.2.2 for this case (the T-040 bench setup) and restored at the end. Needs the real fleet: steps 1 and 8 flash Core.

1. Stop anything playing first, as in `firmware-version-gating.md` case 15, step 2: on `/mobile`, hold **Stop All**, then hold **Clear Panic**. A queued looping playlist keeps sending runs, and on 1.2.2 those runs drive Core's Maestro channels to 500 µs and hold them, so don't run any script (a run messages every controller), or Test or servo-test Core, until step 9. Then roll Core back: on `/firmware`, pick `v1.2.2` in the release dropdown, turn on "Allow downgrades", tick Core and click "Flash firmware". In the modal, tick "I understand this will install OLDER firmware…" and click "Push firmware". Wait for the result bar, then click "Done".
2. Reload `/firmware`, so no release is picked.
3. **Pass:** Core reads `1.2.2` alone, with an amber (needs sync) dot: no "up to date", no arrow and no pill.
4. In the release dropdown at the right of the source strip (it shows — until a release is picked), pick the release the fleet runs (on today's bench, `v1.3.0-RC.1`).
5. **Pass:** Core reads `1.2.2 → <the picked release>` (for example `1.2.2 → v1.3.0-RC.1`), with no "up to date" and no "Up to date" pill. Its checkbox is enabled.
6. **Pass:** Body still reads `<the fleet's version> · up to date` with the "Up to date" pill.
7. **Fail:** Core reads `1.2.2 · up to date`, before or after the release is picked, as before T-043.
8. Restore Core: with the release still picked, tick Core, click "Flash firmware", then "Push firmware". Wait for the result bar and click "Done".
9. **Pass:** once Core reboots and reports in, it reads `<the fleet's version> · up to date` with the "Up to date" pill, and its dot is green again.

### 15. Flash Core without Body

Bench as in case 1: Body (master) and Core ("Ashoka") synced and on the release the fleet runs; no controller on Dome. This re-flashes Core with the release it already runs.

1. Open `/firmware` with the GitHub source and pick the release the fleet runs.
2. Tick Core only; leave Body unticked. Click "Flash firmware", then "Push firmware".
3. Wait until Core's row in the Controllers panel shows the "Updating" pill. Until then every column reads "NOT IN UPDATE", or nothing is highlighted, while the server fetches the release and the master accepts the file; that isn't a defect. Then look at the STAGES board while the file uploads (about 2.5 minutes on the bench).
4. **Pass:** Body's column isn't dimmed and reads "MASTER · RELAY ONLY". Its Download row is highlighted, with a percentage that climbs.
5. **Pass:** Body's Verify, Flash and Reboot rows show `—` and "Not being flashed", and stay that way to the end.
6. **Pass:** Dome's column is dimmed and reads "NOT IN UPDATE".
7. Wait for the upload to finish.
8. **Pass:** Body's Download shows ✓ and 100%, and its Transfer row is highlighted with "IN PROGRESS", while Core's Receive percentage climbs.
9. Wait until Core moves on to Verify.
10. **Pass:** Body's Transfer shows ✓. Download and Transfer keep their ✓ until the result bar appears and after it.
11. Click "Done".
12. **Fail:** once Core's pill reads "Updating", Body's column is dimmed and reads "NOT IN UPDATE" and no row on the board is highlighted, as before T-046.

## Regression check

- All d.3 / d.4 / d.5 storybook stories still render correctly.
- All vitest tests still pass: `cd astros_vue && npx vitest run`.
- The smoke e2e spec passes locally: `npx playwright test e2e/C_01_firmware-page.spec.ts` (requires a running server).

## 6.5 Refresh during the 15s reboot-wait window (round-7 CR-1 regression check)

**Preconditions:** A flash has just completed; the result bar shows "✓ all updated"; the server is in the reboot-wait window (lock still held — typically the ~15s after a successful flash).

**Steps:**
1. Refresh the browser tab during this window.

**Expected (post-round-7):**
- Page shows phase='idle' / Select panel.
- Lock-conflict banner may briefly appear if the lock hasn't released yet; it disappears within ~15s as the server releases the lock.
- No UI wedge at phase='flashing'.

**Regression signal (pre-fix):** Page rendered phase='flashing' indefinitely until a second refresh after the lock released. Round-7 CR-1a (fetchCurrentJob endedAt filter) + CR-1b (handleLockStateChanged defense) close this.

## Known limitations (documented, not blockers)

- **`ownJobId` not persisted across refresh.** Post-refresh, a flash that was "ours" appears as another operator's job until it completes. The flash itself is unaffected. d.7 (if ever) could persist `ownJobId` in `sessionStorage`.
- **No in-UI cancel during flash.** The design handoff doesn't include a Cancel button mid-flash. Operators must let the flash complete (or kill the server) to abort.
- **`network_error` and `timeout_error` collapse to one envelope.** A 30s+ hung POST and a never-reached server both surface the same banner copy. The `console.error` breadcrumb in `startFlash`'s catch carries the underlying axios `code` (`ECONNABORTED` vs network failure) for debugging.
