# T-042: Make firmware upload work in the container

<!-- File: .docs/tasks/T-042-firmware-upload-in-container.md. Branch: feature/T-042-firmware-upload-in-container.
     PR title: "T-042: Make firmware upload work in the container". -->

## Context

Found by the 1.3.0-RC.1 release regression on 2026-12-14 (issues 5 and 6 in the local `.data/regression-1.3.0-RC.1/ISSUES.md`). Jeff, the same day: fix for RC.2.

Flashing from the Firmware page's **Upload** source (a local `.bin` instead of a GitHub release) can't work in the shipped container. It fails twice, one failure behind the other:

1. **nginx refuses the upload (issue 5).**
   - `container_files/nginx.conf`'s `location /api/` has no `client_max_body_size`, so nginx's 1 MB default applies. The RC.1 `app.bin` is 1.29 MB.
   - nginx answers with its own **413 HTML page** before the API sees the request.
   - The Vue mapper (`utils/firmwareFlashError.ts` `mapHttpErrorToFlashEnvelope`) reads only the JSON body's `error`. An HTML 413 therefore shows as `internal_server_error` ("The server hit an unexpected error…").
   - Audio uploads over 1 MB are refused the same way.
   - Bench: `curl -F file=@app_0x10000.bin :8080/api/firmware/upload` → `413 text/html`.
2. **The API can't store the file (issue 6).** Going straight to `:3000` gets past nginx, but every valid upload then answers 500 `upload_persist_failed: EXDEV: cross-device link not permitted`.
   - The firmware route stages the file under `os.tmpdir()`, in two places:
     - express-fileupload's `tempFileDir` (`api_server.ts` `configApi`);
     - the controller's `tempPath` (`firmware_upload_controller.ts:104`).
   - In the container, `/tmp` is on the overlay filesystem.
   - `FirmwareUploadStore.doStore` then calls `fsp.rename(tempPath, p.bin)` into `<rootDir>/uploads/`. `rootDir` is `~/.config/astrosserver/firmware-cache`, which is on the bind mount (`deployment/docker-compose.yml`).
   - A rename can't cross filesystems. The store's comment already calls EXDEV a configuration error: the design assumes the temp file and the store share a filesystem. On a dev machine and in vitest they do; in the container they never do.
   - Audio doesn't hit this, because express-fileupload's `.mv()` falls back to copy and delete. (Audio uploads fail anyway, with 500 `ENOENT`, because `<data>/files/` is never created. That is regression issue 8, in the Backlog; no UI calls the route.)

**Since:** upload-source flashing shipped in 1.0.2 (`f593473e`). It has never worked in the container. This is not an RC regression.

## Contract (pinned — do not change)

- **`FirmwareUploadStore.store(tempPath, originalFilename)`:** its signature, its validation and its "unconditionally consumes `tempPath`" contract.
- **The store's on-disk layout:** `<rootDir>/uploads/upload-<uuid>.{bin,bin.sha256,meta.json}`, single-slot.
- **The store's promote order and its atomic `rename` into `uploads/`.** This task fixes where the temp file lives. It does not add a copy fallback, because a copy isn't atomic, and the store's crash-safety matrix relies on the rename.
- **The upload endpoint's wire shape:** 200 `{ sha256, sizeBytes, meta }`; 400 `invalid_firmware`; 500 `upload_io_failed` / `upload_persist_failed`; 413 `payload_too_large` JSON from `firmwareUploadLimitHandler`.
- **`FIRMWARE_UPLOAD_SIZE_LIMIT_BYTES`** (50 MB).
- **The audio route's behaviour**, including its plain-text 413.

## Task

1. **nginx.** In `container_files/nginx.conf`'s `location /api/`, add `client_max_body_size 64m;` with a comment saying why it sits above the API's 50 MB:
   - The API's typed `payload_too_large` JSON decides every upload up to 64 MB, including the multipart overhead.
   - Only a request over 64 MB gets nginx's HTML 413, which shows as the generic banner. That is accepted.
2. **A staging directory on the store's filesystem.**
   - **The directory.** `FirmwareUploadStore` gains a read-only `stagingDir`, `<rootDir>/staging/`, created on demand. It's a sibling of `uploads/`, so `wipePriorUploads` never sees it.
   - **The firmware route.** It stages there in both places: express-fileupload's `tempFileDir` and the controller's `tempPath`, which `handleFirmwareUpload` takes from the store, not `tmpdir()`.
   - **Construction order.** In `configApi`, construct the store before the `/api/firmware/upload` middleware. Today it is built after.
   - **The audio route** keeps `tmpdir()`.
3. **Startup sweep.** At boot, before the server accepts requests, delete every file in `stagingDir`. A file there can only be an upload a crashed or killed process left mid-flight.
   - A missing directory is fine.
   - Any other error is logged as a warning and doesn't block boot.
   - Never sweep during a request: a concurrent upload's staged file lives there.
4. **Tests.**
   - **Store:** `stagingDir` is under `rootDir` and is not `uploads/`; the sweep removes leftovers and tolerates a missing dir.
   - **Controller:** the staged `tempPath` is inside `store.stagingDir`.
   - **`api_server`:** the firmware route's `tempFileDir` is the store's `stagingDir`.
   - **Mutation:** point either staging path back at `tmpdir()` and confirm a test fails.
   - **nginx:** no automated test; the bench covers it.
5. **QA plan.**
   - In `.docs/qa/firmware-upload.md`, add a precondition line, "run once against the container image (`:8080`), not only the dev server".
   - Add a case: upload `app.bin` (> 1 MB) through `:8080` and flash from the Upload source.
   - Extend case 8 (audio) with "through `:8080`, a > 1 MB audio POST reaches the API (no nginx HTML 413)". A successful save waits on Backlog issue 8.

## Failure-mode inventory

**External calls**

| Call | Error / condition | Response |
|------|-------------------|----------|
| `mkdir(stagingDir)` before staging | EACCES / ENOSPC / EROFS | the controller's stage catch → 500 `upload_io_failed` (as today for a temp write) |
| express-fileupload temp write into `stagingDir` | ENOSPC on the data volume | as today for `tmpdir()` (the lib's error path); the temp file is now on the SD card, not the overlay. Each upload is capped at 50 MB |
| `file.mv(tempPath)` | rename within `stagingDir` | same filesystem, so atomic; EXDEV is no longer possible |
| store `rename(tempPath, p.bin)` | `staging/` → `uploads/`, same `rootDir` | same filesystem, so atomic; EXDEV is no longer possible unless an operator mounts `staging/` or `uploads/` separately, which is unsupported, and the existing comment stays |
| startup sweep `readdir` / `unlink` | ENOENT | nothing to sweep |
| startup sweep `readdir` / `unlink` | EACCES / EBUSY | warn and continue; boot is not blocked |
| nginx | body > 64 MB | nginx's HTML 413 → generic banner (accepted, see Task 1) |

**Crash recovery**

| Process dies after | Left on disk | Effect / recovery |
|---|---|---|
| express-fileupload's temp write | `staging/tmp-*` | removed by the next startup sweep; the slot is unchanged |
| the controller's `mv` to `tempPath` | `staging/astros-firmware-upload-<uuid>.bin` | removed by the next startup sweep; the slot is unchanged |
| the store's rename into `uploads/` | as the store's existing matrix (`.bin` without sidecars → `latest()` misses) | unchanged by this task |

## Acceptance criteria

- [ ] In the container (`:8080`), a valid `app.bin` (> 1 MB) uploads with 200, and a board flashes from the Upload source.
- [ ] The same file sent straight to `:3000` in the container uploads with 200 (no EXDEV).
- [ ] A > 1 MB audio POST through `:8080` reaches the API, not nginx's HTML 413. The API's 500 `ENOENT` is Backlog issue 8 and doesn't fail this check.
- [ ] A 60 MB file through `:8080` shows the typed "larger than the server's 50 MB limit" banner (QA case 9), not the generic one.
- [ ] After `kill -9` of the API mid-upload, the next start leaves `staging/` empty, and the upload slot is unchanged.
- [ ] The store, controller and `api_server` tests pin the staging location. Each mutation in Task 4 fails a test.
- [ ] `firmware-upload.md` has the container precondition and cases.

## Out of scope

- **A copy fallback in the store** (see Contract).
- **Moving the audio route's staging:** its `.mv()` already copes with EXDEV.
- **A JSON body for nginx's own 413** (`error_page 413`), or a client-side size check before upload.
- **The flash orchestrator's late-join and lock issues** (regression issues 12, 29 and 33): their own decisions.

## Verification

- `cd astros_api && npx vitest run src/firmware/firmware_upload_store.test.ts src/controllers/firmware_upload_controller.test.ts` green, then the full `npx vitest run` and `npm run build`.
- Mutations from Task 4, each failing a test.
- Container, on the bench:
  1. Build the image from the branch and run it under podman with the data dir bind-mounted, as `deployment/docker-compose.yml` does.
  2. Upload `app.bin` through the UI on `:8080`. Expect 200 and the uploaded file's metadata.
  3. Flash the padawan from the Upload source. Expect it to boot that build.
  4. `curl` a > 1 MB audio file to `:8080/api/audio/savefile`. Expect the API's answer (500 `ENOENT` until Backlog issue 8 is fixed), not nginx's HTML 413.
  5. Run QA case 9 with a 60 MB file.
  6. `podman exec` a `kill -9` of the API during a slow upload, restart, and check `staging/` is empty.

## Implementation checklist

<!-- Added when work starts. -->
