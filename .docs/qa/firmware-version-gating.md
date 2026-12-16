# Firmware-version compatibility gating QA

Tests for the cross-repo feature that splits the previously combined "down" red-pulse state into two distinct states: `FIRMWARE_INCOMPATIBLE` (red, online but firmware too old) and `DOWN` (grey, not responding). Run after Phase 1 (firmware) and Phase 2 (server + Vue) have both merged.

From T-014 the minimum is **1.3.0**, and it also gates config sync: Sync skips any controller below the minimum, or whose version the server doesn't currently know (not polled since the API started, unreachable, silent for more than 10 s, or firmware older than 1.2.0, which reports none), and warns about each (cases 9–12 and 14). Firmware 1.2.x would overwrite its SD Maestro config with the 8-field entries the server now sends, then drop every one on parse. That keeps a 7-field config intact, but a board rolled back from a synced 1.3.0 can't read its config anyway (T-040, below). The warnings name body's controller "Master Controller" and stay up for 10 s.

From T-040 it also gates runs and commands (cases 15–17). A board rolled back to 1.2.x keeps the 8-field config it was synced while on 1.3.0, can't read it, and drives every Maestro channel a command reaches to 500 µs; a servo-test move to it is never released. So the API refuses script upload, script run, playlist run and remote-control runs with 409 `firmware_below_minimum` while any controller reports a version below the minimum: a run or upload messages every controller, so one low board blocks them all. It refuses a direct command (the scripter's channel Test), and drops a servo-test move, only when that command's own controller reports one. A low version outlives a missed poll (POLL_NAK) and a serial error, since the board may still answer; it goes when a newer POLL_ACK replaces it, or 10 s after the last one (case 16). Until then Sync skips that board as below the minimum, naming its version, rather than as unknown. A controller whose version is otherwise unknown is not refused: not polled since the API started, silent for more than 10 s, or on firmware older than 1.2.0 (which reports none, so a rollback past 1.2.0 isn't caught). Panic stop, Format SD, firmware flash and upload, and config sync (cases 9–14) are never refused by this gate. From T-041 each page whose request is refused shows a warning toast per refused controller in place of its error toast (the Script Test modal, which had none, shows it beside its `Failed` captions on Upload, and on Run, which showed nothing), worded as Sync's (`Ashoka: firmware 1.2.2 is older than 1.3.0, update its firmware first`, with body's controller named "Master Controller"), for 10 s (3 s on `/mobile`, where the toasts sit over **Stop All**). Servo test can't be enabled for a controller the Modules page shows red, and the same reason shows under its slider. A board older than 1.2.0 is red too, though the server doesn't drop its moves; servo test then gives Sync's text for an unknown version. Servo test sees only the red status, not the version the server keeps, so the server drops its moves unannounced for about 4 s after a low board goes grey (case 16), and after a page load until the first status arrives.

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

- **a. Bump the minimum.** Since T-040 this also refuses every run, upload, Test and servo test on every board until you restore it. Set `MINIMUM_FIRMWARE_VERSION = '1.4.0'` in both `astros_api/src/models/firmware_config.ts` and `astros_vue/src/constants/firmware.ts` (the Modules page's tooltip and the servo test notice read the Vue copy; the toasts quote the server's), and restart the server and the Vue dev server.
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

1. Flash one padawan (core, on the bench) with a 1.2.x release (1.2.2); leave the master and any other padawan on 1.3.0. Wait one poll cycle: core shows red on the Modules page (case 3).
2. Click **Sync**.
3. **Pass:**
   - one warning toast, `Ashoka: firmware 1.2.2 is older than 1.3.0, update its firmware first`, and **no** success toast;
   - the API log has `config sync: skipping core (Ashoka): firmware_below_minimum, firmware 1.2.2, minimum 1.3.0`;
   - the master's serial log shows a `DEPLOY_CONFIG` with no entry for core's MAC, and the other locations turn green within a poll cycle;
   - core stays red, and its serial log shows no config received.
4. **Fail:** a success toast, or a core entry in `DEPLOY_CONFIG`. (Its Maestro channels may already be unreadable: a board rolled back from a synced 1.3.0 can't read its config, which is why T-040 refuses commands to it in case 15.)

Restore: re-flash core with 1.3.0 and sync again.

### 10. Sync before the first poll after an API restart

1. Keep the Modules page open. Restart the API, and click **Sync** as soon as the page reconnects, before the first poll lands (a few seconds).
2. **Pass:** one warning toast per controller, `<name> hasn't reported its firmware version. Check that it's connected, then try again.`; no success toast; the API log has a `config sync: skipping … firmware_version_unknown` line per controller, and the master's log shows no `DEPLOY_CONFIG` received.
3. Wait about 10 s and click **Sync** again. **Pass:** the success toast, and the controllers sync.
4. If the first poll always beats the click, note it and move on: the case is pinned by `astros_api/src/api_server.config_sync.test.ts`.

### 11. Sync with every controller below the minimum

1. Edit `astros_api/src/models/firmware_config.ts`, set `MINIMUM_FIRMWARE_VERSION = '1.4.0'`, and restart the server (no re-flash needed). Since T-040 this also refuses every run and command until you restore it. Wait one poll cycle. The Modules page tooltips still say minimum 1.3.0, since they read the Vue copy; that's expected here (or change both constants, as in case 3a).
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

### 15. Runs and commands refused while a controller reports 1.2.2 (T-040)

Use the bench's padawan (core, controller **Ashoka**). The bench DB's `RC reg spans core` script has a core Maestro row, **RC Core Servo 1** (on the RC Core Maestro module), `RC ch1 single move` has only a body Maestro row, **Right Pan**, and the `Seq AB` playlist plays two body scripts. The `/mobile` remote's first page has a **Servo Test** script button and a **Seq Test** playlist button. Keep the browser's DevTools Network tab open, plus the API log, the master's serial console and the padawan's. Set `API` for the curl steps: `http://localhost:3000/api` in dev, `http://<host>:8080/api` on the container.

Each toast below is the warning toast (not the red error one) `Ashoka: firmware 1.2.2 is older than 1.3.0, update its firmware first`, once per click, and no error toast with it.

1. While both boards are still on 1.3.0, open a second tab on the scripter with `RC ch1 single move`, click **Test** (top right, beside **Save**), wait for `Upload Complete.`, and leave the modal open: step 4 runs it after the downgrade. Then stop anything playing: a looping playlist that's already queued keeps sending runs after the downgrade (`PLAN.md` Backlog, "A queued run isn't re-checked"). On `/mobile` hold **Stop All**, then hold **Clear Panic**. Then, on the Firmware page, pick the v1.2.2 release, turn on **Allow downgrades**, tick the padawan, click **Flash firmware**, tick the downgrade acknowledgement in the confirm dialog, and click **Push firmware**. Wait for one poll cycle: core shows the red warning on the Modules page (case 3). Don't sync.
2. In the scripter, open `RC reg spans core`. In the **RC Core Servo 1** row's header, at the left of the timeline, click the play icon: the middle of its three icons, between the bin and the swap icon. Set a position in the dialog that opens, and click the dialog's **Test**. Not the **Test** button beside **Save** at the top right: that saves the script and uploads it to every controller, which the gate refuses as an upload (step 4's last bullet).
   - **Pass:** `POST /api/directcommand` answers **409**, with `error: "firmware_below_minimum"` and a `refused` entry for Ashoka (`location: "core"`, `firmwareVersion: "1.2.2"`, `minimum: "1.3.0"`).
   - **Pass:** the API log has `firmware gate: refusing direct command for core (Ashoka): firmware 1.2.2, minimum 1.3.0`.
   - **Pass:** the padawan's console shows no `Queueing servo command` or `Setting servo` line, and the channel doesn't move.
   - **Pass:** the toast, and no `Failed to send test command.`
3. Do the same in `RC ch1 single move` with its **Right Pan** row's play icon. **Pass:** `POST /api/directcommand` answers `200`: the gate lets a body channel through. Until the `PLAN.md` Backlog item "The scripter's channel Test never moves a Maestro channel" is fixed, the channel doesn't move and the master logs `Invalid channel -1`; once it is, the channel moves.
4. On the Scripts page, **Run** `RC ch1 single move`, then **Upload** it. It has no core lane, but a run or upload messages every controller.
   - **Pass:** `GET /api/scripts/run` and `GET /api/scripts/upload` each answer **409** with the same `refused` entry.
   - **Pass:** nothing plays on either board, and the master's console shows no `DEPLOY_SCRIPT` or run received.
   - **Pass:** the toast for each click, and neither `Error starting script. Check logs.` nor `Error requesting upload. Check logs.`
   - In the second tab (step 1), click the Script Test modal's **Run**. **Pass:** `GET /api/scripts/run` answers **409**, the toast shows, and the modal closes.
   - In the scripter (either tab), open `RC ch1 single move` and click **Test** beside **Save**. **Pass:** the modal shows `Body: Failed` and `Core: Failed`, **Run** stays disabled, and the toast shows.
5. On the Playlists page, **Play** `Seq AB`. **Pass:** `GET /api/playlists/run` answers **409**, nothing plays, and the toast shows, not `Error starting playlist. Check logs.`
6. Send remote-control runs. `/api/remotecontrol` takes the API key, not a login token: set `KEY` to the key shown on the Utility page (as in `panic-state.md`).
   ```bash
   curl -s -w ' [%{http_code}]\n' -H "x-token: $KEY" "$API/remotecontrol?id=s1797262RCb"
   curl -s -w ' [%{http_code}]\n' -H "x-token: $KEY" "$API/remotecontrol?id=p1790643LLb"
   ```
   **Pass:** both print the 409 body naming Ashoka.
   On `/mobile` (a window under 768 px with DevTools open, apart from the desktop tabs; a wider one redirects), press the **Servo Test** button, then the **Seq Test** button. Each press first shows the remote's own `Sent: <name>` toast, which only means it was pressed. **Pass:** `GET /api/scripts/run` and `GET /api/playlists/run` answer **409**, nothing plays, and each press shows the toast for about 3 s (not 10 s), not `Couldn't send "<name>" — check the connection.`
7. On the Modules page, open servo test on a core Maestro channel (RC Core Maestro).
   - **Pass:** **Enable** is disabled, and so are the slider and the number box.
   - **Pass:** under the slider, in a box the colour of the warning toasts, `Ashoka: firmware 1.2.2 is older than 1.3.0, update its firmware first`, whole, readable, and inside the dialog.
   - **Pass:** in DevTools' Accessibility pane, the **Enable** button's description is the same text.
8. Open servo test on a body channel, click **Enable** and move the slider. **Pass:** it moves, and no firmware line shows.
9. On `/mobile` (a mobile browser, or a window under 768 px), hold **Stop All** (about 600 ms). **Pass:** `POST /api/panicStop` answers `200`, and the master's console shows the stop sent to both controllers. Then hold **Clear Panic**, so the panic state doesn't block case 16.
10. **Fail:** any other answer than `409` from `POST /api/directcommand` in step 2, from `GET /api/scripts/run`, `/api/scripts/upload` or `/api/playlists/run` in steps 4–6, or from the curl requests in step 6; a padawan `Setting servo … to 500` line; or a generic error toast in place of the warning. Other requests on those pages (the scripter's Save, loading `/mobile`) answer `200` as usual.

### 16. A missed poll keeps the refusal; an offline board isn't refused

1. With core still on 1.2.2, put the Modules page and the Scripts page (on `RC ch1 single move`) side by side. Unplug the padawan. Core turns DOWN (grey) about 6 s after its last poll answer, when the master's POLL_NAK arrives, and its version goes stale 4 s after that. Click **Run** within about 3 s of core turning grey. **Pass:** `409`: the POLL_NAK didn't forget a version below the minimum; the toast still names Ashoka. Servo test on a core channel is enabled again while core is grey, and the server drops its moves until the version goes stale: expected, not a fail. A `200` more than about 4 s after the grey is expected, not a fail; retry the unplug if you were late. Without a second window, a loop shows the switch instead (`KEY` and `API` as in case 15):
   ```bash
   while :; do c=$(curl -s -o /dev/null -w '%{http_code}' -H "x-token: $KEY" "$API/remotecontrol?id=s1797263C1M"); echo "$(date +%T) $c"; [ "$c" = 200 ] && break; sleep 0.5; done
   ```
   Start it before the unplug. **Pass:** it prints `409` until about 4 s after core turns grey, then one `200` (which runs the script once), and stops.
2. Wait at least 10 s more, and **Run** it again. **Pass:** `200`, and body's channel moves.
3. Plug the padawan back in, and wait for its red warning (its first poll, a few seconds). **Run** again. **Pass:** `409`, as in case 15.

### 17. Recovery after updating the board

1. Flash the padawan back to the release under test (1.3.0 or the RC) and wait for core's green check. Leave the server running, and don't sync: the config 1.3.0 reads is still on the board.
2. Repeat case 15 steps 2 and 4–7, skipping step 4's second-tab bullet (that modal closed in case 15). **Pass:**
   - each HTTP request answers `200`;
   - **Test** beside **Save** shows `Body: Success` and `Core: Success`, and **Run** enables; click **Run**: its `GET /api/scripts/run` answers `200`, and the modal closes;
   - `RC ch1 single move` and `Seq AB` play on body, and the remote-control run of `RC reg spans core` plays on the padawan;
   - the channel Test's `200` reaches the padawan as a `RUN_COMMAND`; core's channel moves only once the `PLAN.md` Backlog item "The scripter's channel Test never moves a Maestro channel" is fixed;
   - servo test on core has **Enable** enabled, with no firmware line, and moves core's servo;
   - each page shows its usual success toast, and no warning toast.
3. **Fail:** any `409`, which would mean the server kept the old version.

Restore: turn **Allow downgrades** off.

## Notes

- Phase 1 firmware does not include the version in `REGISTRATION_SYNC_ACK`; only `POLL_ACK` carries it. There is therefore a brief window after a controller registers but before its first poll arrives where the version is unknown — during that window the controller will appear DOWN (correct: not yet confirmed responsive), and Sync skips it as version unknown (case 10).
