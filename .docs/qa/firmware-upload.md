# Firmware upload — manual QA

Verifies the new POST `/api/firmware/upload` endpoint + UI handler. Before this work, the upload-mode flash flow couldn't complete because no HTTP route called `firmwareUploadStore.store()` and the UI's "Browse files" only stashed the filename locally.

## Preconditions

- AstrOs.Server running the build under test (the Vue dev server, browser at `http://localhost:5173`, or the release container on `:8080`).
- Run the plan once against the container image (`:8080`), not only the dev server. nginx's request-size limit and the bind-mounted data dir exist only there; both broke uploads in 1.3.0-RC.1 (regression issues 5 and 6). Run the image under podman with the ports, serial device and data dir `deployment/docker-compose.yml` maps: `podman run -d --name <container> --group-add keep-groups -p 8080:80 -p 3000:3000 -p 5000:5000 --device /dev/ttyUSB0:/dev/ttyS0 -v <data dir>:/root/.config/astrosserver <image>`. Under rootless podman `--group-add keep-groups` passes your `dialout` group into the container; without it the API logs `Permission denied, cannot open /dev/ttyS0` and no board answers. That publishes nginx as 8080, the API as 3000 and the WebSocket as 5000 (the Vue app opens `ws://<host>:5000/ws`), gives the API the master ESP as `/dev/ttyS0`, and bind-mounts the data dir. Leave out `--rm`, so case 11 can restart the same container. Cases 8–11 have the container steps.
- For the `curl` steps, a token from the server under test: `TOKEN=$(curl -s -X POST http://localhost:8080/api/login -H 'Content-Type: application/json' -d '{"username":"admin","password":"<password>"}' | jq -r .token)`.
- Operator logged in and on `/firmware`.
- A valid AstrOs.ESP firmware `.bin` available on disk (e.g., `.pio/build/lolin_d32_pro/firmware.bin` from a recent `pio run`).
- (Optional, for negative tests) a known-bad `.bin` — e.g., an ESP-IDF binary from a different project, or any non-firmware `.bin` file.

## Test cases

### 1. Happy path — pick a valid `.bin`, watch the upload + flash flow

1. On `/firmware`, click the `Upload` toggle in the source strip.
2. Source strip's right column shows `Browse files…`.
3. Click it and pick a valid AstrOs firmware `.bin`.
4. **Pass:** source strip middle column shows the operator's filename + `Uploading…` line (announced via `role="status"` so screen readers pick it up).
5. **Pass:** the `Browse files…` button changes to a `Remove` button. `Remove` is **disabled** while uploading (it should NOT be clickable).
6. After the upload completes (typically < 1 s on a local server):
   - **Pass:** middle column shows the **server-acknowledged** filename + version + size (e.g., `firmware.bin · v1.4.2 · 1.20 MB`).
   - **Pass:** `Remove` button becomes clickable.
7. The Flash button in the controllers panel was **disabled** during upload (gates on `canFlash` → `target` → `uploadedFile`). It now **enables** if at least one controller is selected.
8. Click `Flash firmware`, confirm in the modal, watch the flash proceed.
9. **Pass:** flash completes successfully end-to-end with the uploaded binary.
10. **Fail:** any of the above states doesn't render, OR the Flash button enables before the upload completes, OR the flash fails with `no_upload`.

### 2. Wrong project — pick an unrelated `.bin`

1. Reset (`Remove` the previous file if any). Click `Browse files…`. Pick a non-AstrOs ESP-IDF `.bin` (e.g., an ESP-IDF "hello world" example build).
2. The server's `parseEspAppDesc` reads the project name from the binary header and rejects on mismatch.
3. **Pass:** within a second or two, the panel's flash-error banner displays *"The selected file isn't a valid AstrOs firmware binary. Check the project name and version match an AstrOs build."*
4. **Pass:** source strip's middle column shows the picked filename (no "Uploading…" line; it returns to the picked-filename-only state).
5. **Pass:** `Remove` button is clickable (operator can retry with a different file).
6. **Pass:** the Flash button stays disabled — `uploadedFile` is null, `target` is null, `canFlash` is false.
7. **Fail:** flash banner doesn't appear, OR the operator can proceed to flash despite the error.

### 3. Unparseable version — corrupt or truncated `.bin`

1. Create a 16-byte file (`head -c 16 /dev/urandom > /tmp/bad.bin`) and pick it.
2. The server's `store()` reads the head buffer for `esp_app_desc`; a too-short / non-ESP-IDF binary fails the parse.
3. **Pass:** the flash-error banner displays *"The selected file isn't a valid AstrOs firmware binary…"* (same i18n key as the project-mismatch case — both surface as `invalid_firmware`).
4. **Fail:** silent acceptance, OR a 500-level error showing instead of the validation banner.

### 4. Replace an uploaded file

1. Complete test 1 (happy path) so an upload is staged on the server.
2. Click `Remove`. **Pass:** source strip resets to `No file selected`, Flash button disables.
3. Pick a different valid `.bin`. **Pass:** new upload completes, server-acknowledged metadata reflects the new file (different version or size).
4. **Pass:** server-side, the previous artifact has been wiped (only one slot — the `FirmwareUploadStore.store()` docstring guarantees atomic replace). Confirm via `ls ~/.config/astrosserver/firmware-cache/uploads/upload-*.bin` (in the container, the same folder under its bind-mounted data dir; `$FIRMWARE_CACHE_PATH/uploads/` if that is set) — only one upload-*.bin file present (regression 1.3.0-RC.1).

### 5. Page refresh mid-upload

1. Pick a valid `.bin`. While the `Uploading…` state is visible (use a slow connection or a large file to widen the window), press F5 / Cmd-R.
2. **Pass:** the page reloads. `uploadState` resets to `'idle'`. Source strip shows `No file selected` (the operator's pick is gone; they must re-pick to retry).
3. **Pass:** server-side, the in-flight upload either completed (the artifact is in the slot) or was aborted (no artifact). Either is acceptable — the operator's UX is the same: they have to re-pick on the new page load.

### 6. Server restart between upload and flash

1. Complete test 1's upload (server now has the artifact on disk).
2. Restart the server: `Ctrl-C` the API process, then `npm run start:tsx` again (release container: restart the container).
3. Back in the browser, the UI still shows the uploaded file in the source strip (UI state survives because it's local).
4. Try to flash.
5. **Pass:** the flash POST succeeds — the `FirmwareUploadStore` is filesystem-backed (`~/.config/astrosserver/firmware-cache/uploads/upload-*.bin` + sidecar `.meta.json`), so a server restart preserves the upload slot. `upload.latest()` finds it.
6. **Fail:** flash returns `no_upload` after server restart (would indicate the store isn't persisting through restarts as the design claims).

### 7. Cross-source-mode flips don't leak state

1. Pick a valid `.bin`, upload completes, source strip shows the metadata.
2. Click the `GitHub` toggle in the source strip.
3. **Pass:** source strip switches to release-picker mode. Pick a release.
4. **Pass:** the Flash button reflects the `selectedReleaseTag`-derived target, not the uploaded file. The previous upload state is preserved in the store (in case operator flips back) but doesn't bleed into the GitHub flow.
5. Click `Upload` toggle again.
6. **Pass:** the uploaded file's metadata is still shown (state preserved). The operator can flash without re-uploading.

### 8. Audio file uploads still work (regression smoke)

The existing `/audio/savefile` route (`file_controller.ts`) has its own path-scoped `express-fileupload` mount (route-scoped in `api_server.ts` so the firmware-typed JSON 413 body doesn't apply to audio). Verify the audio route still works: **Pass:** audio upload still completes. Oversize audio uploads (>50 MB) return HTTP 413 with the default `text/plain` body "File size limit has been reached" — distinct from the firmware route's typed JSON. (If you don't have audio-upload UX exposed, skip — the route is independent.)

**Container (`:8080`): a > 1 MB audio POST reaches the API.** No UI calls the route, so use `curl`:

1. `head -c 2000000 /dev/urandom > /tmp/big-audio.mp3`
2. `curl -s -w '\n%{http_code}\n' -H "Authorization: Bearer $TOKEN" -F 'file=@/tmp/big-audio.mp3;type=audio/mpeg' http://localhost:8080/api/audio/savefile`
3. **Pass:** the answer is the API's, not nginx's. Until regression issue 8 is fixed (`<data>/files/` is never created), that is `Internal server error` then `500`, and the API log shows the `ENOENT`. A successful save waits on issue 8.
4. **Fail:** `413` with nginx's HTML page (`413 Request Entity Too Large`): nginx refused the body before the API saw it (regression issue 5).

### 9. Oversize file rejected with actionable copy (>50 MB)

1. Generate a >50 MB binary (e.g., `dd if=/dev/urandom of=/tmp/big.bin bs=1M count=60`).
2. Pick the file in the source strip.
3. **Pass:** the panel banner reads *"The selected firmware file is larger than the server's 50 MB limit. Pick a smaller binary — check it isn't a combined app+partitions+spiffs image."* (i.e., the `payload_too_large` copy, NOT the generic `internal_server_error` "check the server logs" message).
4. **Fail:** banner reads "check the server logs" — indicates a regression where the 413 body lost its JSON shape and the Vue mapper fell through.
5. In the container, run steps 1–4 through `:8080`. nginx passes bodies up to 64 MB, so the 60 MB file reaches the API and gets its typed 413. Only a body over 64 MB gets nginx's own HTML 413 and the generic banner; that is accepted.

### 10. Container: upload a > 1 MB `app.bin` through `:8080` and flash Core from the Upload source

Regression 1.3.0-RC.1 issues 5 and 6: nginx refused any upload over 1 MB with an HTML 413, and past nginx the API answered `upload_persist_failed` (`EXDEV`) because it staged the file on the container's overlay `/tmp`.

Needs: the container precondition above; Core (the padawan) online; an AstrOs `app.bin` over 1 MB for Core's variant (metro_s3) whose version differs from what Core runs, so the new build is visible after the flash. Use the current RC's `astros-esp-<RC>-metro_s3-app.bin` from the ESP pre-release (1.29 MB at RC.1) if Core runs an older build; otherwise a `-dev.1` debug build from the RC tag (see the Debug builds note in `firmware-ota-phase-c-server.md`). The RC's own `app.bin` again also works when nothing else is to hand: Core's version doesn't change, so step 6's proof is the padawan's console instead (an OTA begin with the file's size, the boot partition switching between `ota_0` and `ota_1`, the reboot).

1. In a browser at `http://localhost:8080`, log in and open `/firmware`. Open devtools' Network tab.
2. Click the `Upload` toggle, then `Browse files…`, and pick the `app.bin`.
3. **Pass:** the source strip's middle column shows the server-acknowledged filename, version and size (e.g. `astros-esp-…-metro_s3-app.bin · v… · 1.29 MB`). The Network tab shows `POST /api/firmware/upload` → `200` with a JSON body (`sha256`, `sizeBytes`, `meta`).
4. **Fail:** the banner reads "The server hit an unexpected error…" with a `413` `text/html` response (nginx's limit, issue 5), or "The server couldn't save the uploaded firmware…" with `upload_persist_failed` and `EXDEV` in the API log (issue 6).
5. Tick Core's row only, click `Flash firmware`, then `Push firmware` in the confirm modal.
6. **Pass:** Core's row runs Download → Transfer → Verify → Flash → Reboot and lands on green "Done"; the result bar reads "✓ All 1 controller(s) updated"; Core's row then shows the uploaded version. On the bench this takes about 6 min (2.5 to the master, 3.5 to the padawan).
7. Send the same file straight to the API, past nginx: `curl -s -w '\n%{http_code}\n' -H "Authorization: Bearer $TOKEN" -F 'file=@<path to app.bin>' http://localhost:3000/api/firmware/upload`
8. **Pass:** a JSON body with `sha256`, `sizeBytes` and `meta`, then `200`. **Fail:** `upload_persist_failed` with `EXDEV`, then `500`.
9. On the host, list the store: `ls -A <data dir>/firmware-cache/staging <data dir>/firmware-cache/uploads`
10. **Pass:** `staging/` is empty (each upload's staged file was moved into the slot); `uploads/` holds exactly one `upload-<uuid>.bin` with its `.bin.sha256` and `.meta.json` (step 7's upload replaced step 2's).
11. If Core now runs a debug build, flash it back to the RC (GitHub source; turn on `Allow downgrades` if its row reads Downgrade).

### 11. Container: an upload killed mid-flight is swept at the next start

At boot the API deletes whatever a killed process left in `<data dir>/firmware-cache/staging/`, before it accepts requests. Kill the container from the host with `podman kill`; `podman exec <container> kill -9 1` doesn't work. The API is the container's PID 1 (`/start.sh` `exec`s node), and the kernel ignores a SIGKILL sent to a namespace's init from inside it, so that command returns 0 and node keeps running.

Needs: the container precondition above, run without `--rm`; case 10's `app.bin` (any file over about 300 KB works); `TOKEN`.

1. On the host, note what the upload slot holds: `ls -l <data dir>/firmware-cache/uploads`
2. Start a throttled upload straight to the API, past nginx (which would buffer the whole body before passing it on): `curl --limit-rate 50k -H "Authorization: Bearer $TOKEN" -F 'file=@<path to app.bin>' http://localhost:3000/api/firmware/upload &`
3. After a few seconds (at 50 KB/s a 1.29 MB file takes about 25 s), kill the container from the host: `podman kill <container>` (SIGKILL is the default).
4. On the host: `ls -A <data dir>/firmware-cache/staging`. **Pass:** it holds a `tmp-*` file, the partial upload, so the next start has something to sweep. If it holds nothing, the upload had finished or not started: `podman start` the container, wait for the 401 as in step 5, and repeat from step 1.
5. `podman start <container>`, then wait until `curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/check-session` prints `401` (about 12 s for the arm64 image under emulation).
6. **Pass:** `ls -A <data dir>/firmware-cache/staging` prints nothing; `ls -l <data dir>/firmware-cache/uploads` matches step 1; and `podman logs <container> 2>&1 | grep 'staging sweep'` shows `firmware upload staging sweep: removed leftover files` with `"removed":1`.
7. **Fail:** the `tmp-*` file is still in `staging/` after the restart, or `uploads/` changed.

## Notes

- Server-side `FirmwareUploadStore` is single-slot by design; uploading a second file atomically replaces the first. No history is kept.
- Error envelope routing: the server's four distinct errors (`invalid_firmware`, `upload_io_failed`, `upload_persist_failed`, `payload_too_large`) all surface through the existing `flashError` panel banner — `invalid_firmware` carries the most actionable detail and is the operator's typical encounter.
- This work specifically does NOT include a progress indicator beyond the binary `Uploading…` flag. Files are ~1-2 MB, typically < 1 s on local. If a slower link makes the lack of progress feedback annoying, ask and we'll add an XHR + `progress` event wiring.
