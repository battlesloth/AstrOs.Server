# Firmware-version compatibility gating QA

Tests for the cross-repo feature that splits the previously combined "down" red-pulse state into two distinct states: `FIRMWARE_INCOMPATIBLE` (red, online but firmware too old) and `DOWN` (grey, not responding). Run after Phase 1 (firmware) and Phase 2 (server + Vue) have both merged.

From T-014 the minimum is **1.3.0**, and it also gates config sync: Sync skips any controller below the minimum, or whose version the server doesn't currently know (not polled since the API started, unreachable, silent for more than 10 s, or firmware older than 1.2.0, which reports none), and warns about each (cases 9–12 and 14). Firmware 1.2.x would overwrite its SD Maestro config with the 8-field entries the server now sends, then drop every one on parse. The warnings name body's controller "Master Controller" and stay up for 10 s.

## Preconditions

- AstrOs.ESP firmware **1.3.0** (or a `1.3.0-dev.N` build that contains ESP T-010, PR #66) flashed to the bench rig — both master and at least one peer. A `1.3.0-dev` build from before ESP T-010 passes the gate but drops every Maestro channel, so check the build first.
- AstrOs.Server running: `cd astros_api && npm run start:tsx`.
- Vue app running: `cd astros_vue && npm run dev`. Browser at `http://localhost:5173`.
- User logged in and on a page that subscribes to the `LOCATION_STATUS` WebSocket (Status page or Modules page).
- Server `MINIMUM_FIRMWARE_VERSION` is `1.3.0` (default in `astros_api/src/models/firmware_config.ts`).

## Test cases

### 1. Happy path — firmware compatible and synced

1. Bench rig powered up, both controllers booted and registered.
2. Wait for one full poll cycle (~5s).
3. **Status page:** no overlays on body / dome / core. Just the base R2 image.
4. **Modules page:** body and dome (and core, if used) headers each show the green checkmark icon.
5. Hover the green checkmark on the body header.
6. **Pass:** tooltip reads `Firmware 1.3.0` (or `Firmware 1.3.0-dev.N` for a local dev build). The icon's `aria-label` matches.
7. **Fail:** tooltip absent, says `Firmware unknown`, or the icon is the wrong color.

### 2. Sync needed — firmware OK, config stale

1. With both controllers happy, modify the body controller's module config in the UI but do NOT click Sync.
2. **Status page:** body location overlays with the **yellow** `_yellow.png` and pulses.
3. **Modules page:** body header shows the yellow warning icon. Hovering: tooltip still shows `Firmware 1.3.0`.
4. Click Sync. After ~1 poll cycle, body returns to UP visuals (no overlay, green check).

### 3. Firmware incompatible — connected but old version

Two ways to reproduce; pick whichever is easier:

- **a. Bump the minimum.** Set `MINIMUM_FIRMWARE_VERSION = '1.4.0'` in both `astros_api/src/models/firmware_config.ts` and `astros_vue/src/constants/firmware.ts` (the tooltip's minimum comes from the Vue copy), and restart the server and the Vue dev server.
- **b. Flash older firmware.** Re-flash an ESP from before the Phase 1 merge (3-field POLL_ACK, no version reported). A 1.2.x release (e.g. 1.2.2) also works and shows `Firmware 1.2.2 (minimum 1.3.0 required)`.

Then:

1. Wait for one poll cycle.
2. **Status page:** the affected location overlays with the **red** `_red.png` and pulses (same visual as today's "down" used to be — but now it specifically means firmware out of date).
3. **Modules page:** the affected location header shows the **red** warning icon (`io-warning`, `text-red-500`).
4. Hover the red icon.
5. **Pass:** tooltip reads `Firmware 1.3.0 (minimum 1.4.0 required)` (or `Firmware 1.3.0-dev.N (minimum 1.4.0 required)`) for case (a), or `Firmware unknown (minimum 1.3.0 required)` for case (b).
6. **Fail:** tooltip says just `Firmware {version}` (the OK variant), or shows no minimum, or is missing.

7. **Case b only, with a padawan re-flashed and the server left running:** click **Sync**. **Pass:** a warning toast, `<name> hasn't reported its firmware version. Check that it's connected, then try again.`, and no `DEPLOY_CONFIG` entry for that controller's MAC in the master's log, even though the controller reported 1.3.0 before the re-flash. (For a 1.2.x flash the warning is instead `… is older than 1.3.0, update its firmware first`. If the master is the one re-flashed to pre-Phase-1 firmware, every controller is refused, since that master relays padawan POLL_ACKs without versions; that's expected, not a failure.)

Restore: revert both `MINIMUM_FIRMWARE_VERSION` changes (case a) or re-flash 1.3.0+ firmware (case b). Server picks up the change on poll.

### 4. Disconnected — controller not responding

1. With the rig running and showing UP, **physically disconnect** one controller (pull power or USB).
2. Wait one poll cycle (the server's poll-NAK / timeout takes a few seconds).
3. **Status page:** the affected location overlays with the new **grey** `_grey.png` and is **static — no pulse**.
4. **Modules page:** the affected location header shows the **dark-grey question circle** (`io-help-circle-outline`, `text-gray-600`).
5. Hover the question icon.
6. **Pass:** tooltip reads `Module not connected`. The other locations are unchanged.
7. **Fail:** the controller flashes red (regression to old behavior), no overlay shown, or wrong icon.

### 5. Recovery from disconnected → up

1. From state 4, plug the controller back in.
2. Wait one poll cycle.
3. **Pass:** the location returns to UP visuals (no overlay on status, green check on modules) and the tooltip again shows `Firmware 1.3.0`.
4. **Fail:** stays in DOWN visual, or transitions through an unexpected intermediate state.

### 6. Mixed states across locations

1. Cause the body to be DOWN (unplug it) and the dome to be NEEDS_SYNCED (modify its config without syncing).
2. **Pass:** Status page shows body grey-static, dome yellow-pulse, core green (no overlay) simultaneously. Modules page shows the matching three icons.

### 7. Accessibility

1. With the modules page open, press `Tab` to focus the body location's status icon (within the header row).
2. **Pass:** focus indicator is visible on the icon, and a screen reader announces the same text shown in the tooltip (because we mirror the tooltip into `aria-label`).
3. With the icon focused, press `Enter` or `Space`. **Pass:** the body accordion does **not** toggle open/closed (the indicator button stops click propagation so it can't trigger the parent header's accordion toggle).
4. Image alt text on the status page (`<img>` `alt` attribute) is descriptive — e.g., `Body Module disconnected` for DOWN, `Dome Module firmware out of date` for FIRMWARE_INCOMPATIBLE — verifiable via devtools or by toggling images off in the browser.

### 8. Dev-build version is accepted

1. Build firmware locally without a release tag — the version comes out as `1.3.0-dev.N`.
2. Flash and let it register + poll.
3. **Pass:** Modules page tooltip shows `Firmware 1.3.0-dev.N` and the icon is green (or yellow if config differs) — **not red**. Confirms `meetsMinimum` strips prerelease suffixes.
4. **Fail:** dev build is treated as incompatible (red exclamation).

### 9. Sync skips a controller below the minimum

1. Flash one padawan (e.g. dome) with a 1.2.x release (1.2.2); leave the master and any other padawan on 1.3.0. Wait one poll cycle: the dome shows red on the Modules page (case 3).
2. Click **Sync**.
3. **Pass:**
   - one warning toast, `<dome controller name>: firmware 1.2.2 is older than 1.3.0, update its firmware first`, and **no** success toast;
   - the API log has `config sync: skipping dome (<name>): firmware_below_minimum, firmware 1.2.2, minimum 1.3.0`;
   - the master's serial log shows a `DEPLOY_CONFIG` with no entry for the dome's MAC, and the other locations turn green within a poll cycle;
   - the dome stays red, and its serial log shows no config received: its saved config is untouched (its servos still answer the servo test with their old settings).
4. **Fail:** a success toast, a dome entry in `DEPLOY_CONFIG`, or the dome's Maestro channels missing after a reboot.

Restore: re-flash the dome with 1.3.0 and sync again.

### 10. Sync before the first poll after an API restart

1. Keep the Modules page open. Restart the API, and click **Sync** as soon as the page reconnects, before the first poll lands (a few seconds).
2. **Pass:** one warning toast per controller, `<name> hasn't reported its firmware version. Check that it's connected, then try again.`; no success toast; the API log has a `config sync: skipping … firmware_version_unknown` line per controller, and the master's log shows no `DEPLOY_CONFIG` received.
3. Wait about 10 s and click **Sync** again. **Pass:** the success toast, and the controllers sync.
4. If the first poll always beats the click, note it and move on: the case is pinned by `astros_api/src/api_server.config_sync.test.ts`.

### 11. Sync with every controller below the minimum

1. Edit `astros_api/src/models/firmware_config.ts`, set `MINIMUM_FIRMWARE_VERSION = '1.4.0'`, and restart the server (no re-flash needed). Wait one poll cycle. The Modules page tooltips still say minimum 1.3.0, since they read the Vue copy; that's expected here (or change both constants, as in case 3a).
2. Click **Sync**.
3. **Pass:** one warning toast per location that has a controller (`… is older than 1.4.0, update its firmware first`); no success or error toast; the API log has a `config sync: skipping …` line per controller, and the master's log shows no `DEPLOY_CONFIG` received.

Restore: revert the minimum and restart the server.

### 12. Sync with a controller unplugged

1. With every controller green, unplug one padawan (pull its power or USB). Wait until the Modules page shows it DOWN (grey; the master's POLL_NAK, a few seconds).
2. Click **Sync**.
3. **Pass:** one warning toast, `<name> hasn't reported its firmware version. Check that it's connected, then try again.`, and no success toast; the master's `DEPLOY_CONFIG` has no entry for that padawan's MAC; the other controllers sync.
4. **Fail:** the success toast ("Controllers sync queued!") with the padawan included, which then times out.

Restore: plug it back in, wait for its green check, and sync.

### 13. Sync fails

1. Stop the API (leave the Vue dev server running and the Modules page open), and click **Sync**.
2. **Pass:** the error toast `Controllers sync failed.`, and no success toast.

### 14. Sync with the master in discovery mode

Discovery mode stops all polling: the master sends no POLL_ACK of its own and no POLL_NAK for its padawans, so the server stops hearing from every controller without being told why. Sync must refuse each one once its last version is more than 10 s old, including a padawan whose last polls came while it had no location.

1. With every controller green, set core's controller to **Disabled** on the Modules page and click **Save**. The master keeps polling the padawan (its peer list doesn't change), but its polls no longer reach the watchdog, which marks it DOWN once about 10 s later and then stops watching it. Wait about 15 s, so that happens before step 2: the server code before this fix forgot the version only at that DOWN, and the polls after it cached the version again. While core has no controller, the API logs two errors per poll (`getLocationByController` and "Error handling poll response"); that's expected.
2. Hold the master's button for 3–10 s, then release it. Its display shows "Discovery / Mode On". Release before 10 s: a longer hold clears the master's ESP-NOW pairings and reboots it.
3. Wait about 15 s, until the Modules page shows body DOWN (grey).
4. Set core's controller back to the padawan and click **Save**.
5. Click **Sync**.
6. **Pass:** one warning toast per location with a controller (on the bench, `Master Controller hasn't reported its firmware version. …` and `<padawan> hasn't reported its firmware version. …`), and no success toast; the API log has a `config sync: skipping … firmware_version_unknown` line for each, and the master's log shows no `DEPLOY_CONFIG` received.
7. **Fail:** a `DEPLOY_CONFIG` reaching the master with the padawan's MAC: the version it reported before discovery mode was trusted.

Restore: hold the master's button for 3–10 s again (not longer) to leave discovery mode, wait for the green checks, and sync.

## Notes

- Phase 1 firmware does not include the version in `REGISTRATION_SYNC_ACK`; only `POLL_ACK` carries it. There is therefore a brief window after a controller registers but before its first poll arrives where the version is unknown — during that window the controller will appear DOWN (correct: not yet confirmed responsive), and Sync skips it as version unknown (case 10).
