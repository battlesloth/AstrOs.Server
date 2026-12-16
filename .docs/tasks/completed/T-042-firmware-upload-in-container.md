# T-042: Make firmware upload work in the container

<!-- File: .docs/tasks/completed/T-042-firmware-upload-in-container.md (completed 2026-12-14; PR #169). Branch: feature/T-042-firmware-upload-in-container.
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
   - Extend case 8 (audio) with "through `:8080`, a > 1 MB audio POST reaches the API (no nginx HTML 413)". A successful save waits on regression issue 8.

## Failure-mode inventory

**External calls**

| Call | Error / condition | Response |
|------|-------------------|----------|
| `mkdir(stagingDir)` in `ensureFirmwareStagingDir`, mounted before the firmware `fileUpload` | EACCES / ENOSPC / EROFS / ENOTDIR | logged; 500 `upload_io_failed` (the controller's body), and the request goes no further. Without it, express-fileupload creates a missing `tempFileDir` itself with a synchronous `mkdirSync` inside busboy's `'file'` event; a throw there is unhandled and exits the process, before auth runs (found by the per-commit review) |
| express-fileupload temp write into an existing `stagingDir` | ENOSPC / EROFS / EACCES on the data volume | the lib calls `next(err)`. `firmwareStagingWriteErrorHandler`, mounted right after the firmware `fileUpload`, logs `{ err, stagingDir }` and answers 500 `upload_io_failed` naming the errno, no path (the route runs before auth). `endChainIfAnswered` then stops the lib's second `next()` (busboy finishing, or the lib's 60 s upload timer after a mid-file failure) short of the route handler, whose second response would be an unhandled rejection (pre-push review). The temp file is on the SD card, not the overlay; each file is capped at 50 MB |
| express-fileupload temp files of a refused upload | 401 / 423 / 503, or 400 `invalid_body` | left in `staging/` until the next boot's sweep. Backlog (the T-006 item: `limits.files: 1` and a `res.on('close')` cleanup) |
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
- [ ] A > 1 MB audio POST through `:8080` reaches the API, not nginx's HTML 413. The API's 500 `ENOENT` is regression issue 8 and doesn't fail this check.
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
  1. Build the image from the branch and run it under podman with what `deployment/docker-compose.yml` maps, and without `--rm`: `--group-add keep-groups -p 8080:80 -p 3000:3000 -p 5000:5000 --device /dev/ttyUSB0:/dev/ttyS0 -v <data dir>:/root/.config/astrosserver` (5000 is the WebSocket; the Vue app opens `ws://<host>:5000/ws`; rootless podman needs `keep-groups` for the serial device).
  2. Upload `app.bin` through the UI on `:8080`. Expect 200 and the uploaded file's metadata.
  3. Flash the padawan from the Upload source. Expect it to boot that build.
  4. `curl` a > 1 MB audio file to `:8080/api/audio/savefile`. Expect the API's answer (500 `ENOENT` until regression issue 8 is fixed), not nginx's HTML 413.
  5. Run QA case 9 with a 60 MB file.
  6. Kill the container mid-upload and restart it: QA case 11. Run the container without `--rm`, start a throttled `curl` upload to `:3000`, and `podman kill` the container from the host (SIGKILL). Check `staging/` holds a `tmp-*` file, `podman start` it, and check `staging/` is empty and `uploads/` unchanged. (`podman exec … kill -9` can't do this: `/start.sh` `exec`s node, so the API is PID 1, and the kernel ignores a SIGKILL sent to a namespace's init from inside it.)

## Implementation checklist

nginx (`container_files/`):

- [x] `location /api/` gets `client_max_body_size 64m;`, with a comment: above the API's 50 MB, so the API decides every upload up to 64 MB (its typed `payload_too_large` JSON over 50 MB); only a body over 64 MB gets nginx's HTML 413 and the generic banner. Not syntax-checked here (no nginx on this host; images are built at the bench). The Dockerfile copies this file in as the site config.

API, test-first (`astros_api/`):

- [x] `FirmwareUploadStore.stagingDir` (public, read-only): `<rootDir>/staging`, from the resolved `rootDir`, so `FIRMWARE_CACHE_PATH` or the default applies too. A sibling of `uploads/`. Not created at construction: `ensureFirmwareStagingDir` creates it before each upload (per-commit review, below). `store()` is unchanged (signature, validation, consume contract, promote order, rename, and the EXDEV comment).
- [x] `FirmwareUploadStore.sweepStagingAtBoot()`: unlinks every entry in `stagingDir`, all at once. It never rejects: a missing dir is a no-op, a failed readdir is one warning, and each failed unlink (other than ENOENT) warns and the rest go on. Its comment says boot-time only, and why.
- [x] `handleFirmwareUpload` stages at `join(uploadStore.stagingDir, 'astros-firmware-upload-<uuid>.bin')`, not `tmpdir()`. (The first pass also ran a `mkdir(stagingDir)` there; the per-commit review removed it, because express-fileupload has already written into that folder before the handler runs.)
- [x] `configApi`: the upload store is constructed before the `fileUpload` mounts (it was after the JWT check), and `await sweepStagingAtBoot()` runs right there: before `runWebServices()` listens, and never again. The firmware mount's `tempFileDir` is `this.firmwareUploadStore.stagingDir`; the audio mount keeps `tmpdir()`. The mount comment says where each route stages and why.
- [x] Specs:
  - Store (`firmware_upload_store.test.ts`, 10 new in the first pass):
    - `stagingDir` is `<rootDir>/staging`, follows `FIRMWARE_CACHE_PATH`, and isn't created at construction.
    - `store()` promotes a file staged there and leaves the dir empty, and it leaves another request's staged file and the lib's `tmp-*` file alone.
    - The sweep: removes leftovers and leaves the slot as `latest()` returned it; tolerates a missing dir with no warning; warns and resolves on a readdir EACCES; keeps going after an EBUSY unlink, with one warning naming that file; no warning on ENOENT. The logger is spied through `../logger.js`, the store's specifier.
    - RED: 9 of the 10 failed (`stagingDir` undefined, `sweepStagingAtBoot` not a function). "Not created at construction" passed vacuously (`existsSync(undefined)`), so its proof is mutation M9 below. GREEN: 50/50.
  - Controller (`firmware_upload_controller.test.ts`, 3 new in the first pass):
    - The path given to `mv` and to `store()` is in `stagingDir`.
    - A missing `stagingDir` exists when `mv` runs, and an uncreatable one answers 500 `upload_io_failed`. The per-commit review retargeted these two at `ensureFirmwareStagingDir`, and the handler's fake store now has a fixed path it never touches.
    - RED: 3/3 failed (staged in `/tmp`; no mkdir; an `upload_persist_failed` instead). GREEN: 15/15.
  - `api_server.firmware_staging.test.ts` (new, 2): a pass-through `vi.mock('express-fileupload')` records each mount's options, and the server boots with a temp `firmwareCachePath`.
    - The mount whose `limitHandler` is `firmwareUploadLimitHandler` has `tempFileDir` equal to the store's `stagingDir` (`<cache>/staging`); the other mount has `os.tmpdir()`.
    - Boot sweeps planted leftovers before any `net.Server.prototype.listen` call, and leaves a file in `uploads/` alone.
    - RED: 2/2 failed (`tempFileDir` `/tmp`; `sweepStagingAtBoot` never called). GREEN: 2/2.
- [x] Mutations, each run for real: edit, run the spec files, restore, `cmp` against a scratchpad copy (byte-identical each time). All eleven are killed (M6 later retired, with the code it mutated):
  - M1 (Task 4): the controller's `tempPath` back to `join(tmpdir(), …)`. Killed by the controller's "stages the upload in the store's stagingDir and hands store() that same path" (`expected '/tmp' to be '…/staging'`).
  - M2 (Task 4): the firmware mount's `tempFileDir: tmpdir()`. Killed by "mounts the firmware route's fileUpload with the store's stagingDir; audio keeps tmpdir()".
  - M3: the boot `sweepStagingAtBoot()` call removed. Killed by "sweeps staging/ during boot, before the HTTP server listens, …" (called 0 times).
  - M4: the sweep not awaited (`void …`). Killed by the same test (staging not empty when `bootstrap()` resolves).
  - M5: `stagingDir` = `<rootDir>/uploads`. Killed by 4 store specs: the `<rootDir>/staging` pin, the `FIRMWARE_CACHE_PATH` one, "promotes … leaves stagingDir empty", and the sweep's "leaves the upload slot unchanged" (`latest()` null, because the sweep deleted the slot). "store() leaves other files in stagingDir alone" survives M5: the wipe regex only matches `upload-*`, so the sibling layout guards against future names, not today's.
  - M6: the controller's mkdir removed. Killed by "creates a missing stagingDir before staging" and "returns 500 upload_io_failed … cannot be created". Retired: the per-commit review removed that mkdir and retargeted both tests.
  - M7: the sweep rethrows a non-ENOENT readdir error. Killed by "logs a warning and resolves when stagingDir cannot be read".
  - M8: the sweep unlinks one by one and stops at the first failure. Killed by "keeps sweeping after one unlink fails …". Until the pre-push review pinned that test's readdir order (the failing file first), the kill depended on the filesystem's order, and the ENOENT test never killed it: with one file, there is nothing to stop before.
  - M9: `mkdirSync(stagingDir)` in the constructor. Killed by "is not created at construction" and "resolves without a warning when stagingDir does not exist".
  - M10: `stagingDir` from `opts.rootDir ?? ''`. Killed by "follows the default rootDir (FIRMWARE_CACHE_PATH)".
  - M11: the sweep warns on ENOENT too. Killed by the same ENOENT test.

QA (`.docs/qa/firmware-upload.md`):

- [x] Preconditions: run the plan once against the container image (`:8080`), not only the dev server, with how to run it under podman (the data dir bind-mounted as in `deployment/docker-compose.yml`, 8080 and 3000 published), and a `curl` login for `TOKEN`.
- [x] Case 8 (audio): a container step. A 2 MB `curl` POST through `:8080` gets the API's answer (500 `Internal server error`, `ENOENT` in the log, until regression issue 8), not nginx's HTML 413.
- [x] Case 9: a step to run it through `:8080` too (the 60 MB body passes nginx's 64 MB and gets the typed 413). Acceptance and Verification step 5 run case 9 there.
- [x] New case 10: upload a > 1 MB metro_s3 `app.bin` through `:8080` in the UI, flash Core from the Upload source, send the same file to `:3000` with `curl` (200, no EXDEV), and check `staging/` is empty and `uploads/` holds one triple.
- [x] New case 11 (per-commit review): kill the container from the host mid-upload, see the `tmp-*` file in `staging/`, restart, and check `staging/` is empty, `uploads/` unchanged and the sweep's info line logged.

Verification:

- [x] `npx vitest run src/firmware/firmware_upload_store.test.ts src/controllers/firmware_upload_controller.test.ts src/api_server.firmware_staging.test.ts src/api_server.test.ts`: 4 files, 76 tests pass (store 52, controller 15, staging 4, `api_server.test.ts` 5), after the per-commit review fixes. After the pre-push fixes: 90 tests (store 54, controller 24, staging 7, `api_server.test.ts` 5).
- [x] Full `npx vitest run`, after the fixes: 98 files, 1,736 tests pass. The run before it failed one test, `chunk_streamer.test.ts` "post-rejection invariants hold for chunk_retry_exhausted (mid-chunk path)" (`vi.getTimerCount()` 1, not 0). That is the known full-suite fake-timer flake in the Backlog; the file passed 5/5 alone and the next full run was green. Then `npm run build` passes (lint 0 errors; the 11 warnings are all in `flash_orchestrator.test.ts`, which this task doesn't touch), and `npm run prettier:check` and `npx prettier --check vitest.config.ts` are clean. `astros_smoke_test` imports nothing this task changes. After the pre-push fixes: 98 files, 1,750 tests, green on the first run; then `npm run build`, `npm run prettier:check` and the `vitest.config.ts` check pass again (lint 0 errors, the same 11 warnings).
- [x] Container bench steps 1–6: run in the QA walk below (2026-12-14), on the RC.1 image overlaid with this branch's build; the RC.2 regression reruns them on the RC.2 image. QA cases 8–11 carry the steps. Step 6's method was corrected in the per-commit review: as first written (`podman exec` a `kill -9`), it couldn't kill the API, which is the container's PID 1. Its intent is unchanged.
- [x] Per-commit review (2026-12-14). Nothing Critical. Fixed:
  - **Important: a missing staging dir could crash the API before auth.**
    - The cause: express-fileupload 1.5.2 creates a missing `tempFileDir` with a synchronous `mkdirSync` inside busboy's `'file'` event. A throw there (ENOTDIR, EACCES, EROFS, ENOSPC) is unhandled and exits the process. Before T-042 the folder was `tmpdir()`, which always exists. Now `staging/` doesn't exist until the first upload, so on a broken data volume any multipart POST, even without a token, killed the API.
    - The fix: `ensureFirmwareStagingDir(store)` (`firmware_upload_controller.ts`) is mounted on `/api/firmware/upload` before its `fileUpload`. It runs `mkdir(stagingDir, { recursive: true })`. On failure it logs object-first (`{ err, stagingDir }`), answers 500 with the controller's `upload_io_failed` body, and doesn't call `next`.
    - The controller's own mkdir is removed: the lib has already written into the folder before the handler runs. Its two tests are retargeted at the middleware.
    - Not added: a mkdir at the end of `sweepStagingAtBoot()` (option b). The middleware runs before every upload, so it adds nothing; the sweep stays delete-only and "not created at construction" holds.
    - The `stagingDir` comment, the `api_server.ts` mount comment, the store test's name, the failure-mode inventory's first row and the checklist lines that claimed the controller's mkdir are all updated.
  - Tests for the crash fix:
    - Middleware unit tests: it creates a missing folder and calls `next()`. When the folder can't be created (ENOTDIR) it answers 500 `upload_io_failed`, logs once with `stagingDir`, and doesn't call `next`. RED: both failed, `ensureFirmwareStagingDir` not a function.
    - `api_server.firmware_staging.test.ts`: a real multipart `fetch` POST, without a token, to a booted server whose `firmwareCachePath` sits under a regular file. Expected: 500 `upload_io_failed` (ENOTDIR), then `GET /api/check-session` still answers 401, and no `uncaughtException` reached a listener the test adds. RED: Express's generic `{ message }` 500, and vitest reported the unhandled `ENOTDIR`, the crash a real process dies of.
  - **Important: Verification step 6 couldn't run as written.** `/start.sh` `exec`s node, so the API is PID 1, and the kernel ignores a SIGKILL sent to a namespace's init from inside: `podman exec <ctr> kill -9 1` returns 0 and node keeps running. Step 6 now uses `podman kill` from the host on a container run without `--rm`. New QA case 11 has the steps, including a check that `staging/` held a `tmp-*` file before the restart.
  - **Minor: tests swept the real staging folder.** `vitest.config.ts` sets `test.env.FIRMWARE_CACHE_PATH` to `<tmpdir>/astros-api-vitest-firmware-cache`, so no test boot reads or sweeps `~/.config/astrosserver/firmware-cache/staging/`. Pinned by "points FIRMWARE_CACHE_PATH at a temp dir for every test" (RED: `undefined`, which is the config without `env`). The store test that sets the variable restores it, and the `resolveFirmwareCacheDir` tests pass their argument explicitly.
  - **Minor: Backlog drift.** The T-006 item ("Uploads stream to disk before the guard rejects them", renamed) now names both paths (audio `tmpdir()`, firmware `<data>/firmware-cache/staging/` until the next boot's sweep). "No `file` field" became a file under another field name, and the item gains the cheap `res.on('finish')` fix. T-042's own Backlog group was folded in before commit: one item merged into T-006's, the other fixed by the config change.
  - **Minor: a successful sweep logged nothing.** It now logs `logger.info({ stagingDir, removed }, 'firmware upload staging sweep: removed leftover files')` when it removed at least one file, counting successful unlinks only. Tests:
    - the count with two files;
    - no info line for an empty or missing folder;
    - `removed: 1` when one of two unlinks fails;
    - no info line when the only file vanishes (ENOENT).

    RED: the two counting tests failed (no call).
  - Mutations, run as before (restore + `cmp`, byte-identical each time). The crash mutations ran one test file alone under `timeout 240`, so a dying worker couldn't take down the full suite or hang it. All killed:
    - M14: the middleware not mounted. Killed by the `api_server` crash test: the generic `{ message }` 500. A probe of the same mutation, with the listener assertion moved first, saw the test's `uncaughtException` listener record the `ENOTDIR`, so the test names the crash itself.
    - M15: the middleware mounted after `fileUpload`. Killed by the same test.
    - M16: `next()` called after a failed mkdir. Killed by "answers 500 upload_io_failed, logs, and stops the chain …" (`next` called).
    - M17: the failure not logged. Killed by the same test.
    - M12: the info line even when nothing was removed. Killed by "logs no info line when stagingDir is empty" and the ENOENT test.
    - M13: counting entries, not successful unlinks. Killed by "… counts only the removed one" and the ENOENT test.
    - M1, re-run against the new controller fixture, is still killed (`expected '/tmp' to be '/srv/astros/firmware-cache/staging'`).
- [x] Pre-push review (`/pr-review-toolkit:review-pr`, 5 agents, 2026-12-14). Nothing Critical. Fixed:
  - **A failed temp write inside an existing `staging/`** (ENOSPC, EROFS, EACCES). express-fileupload calls `next(err)`, and the generic handler answered `{ message }` with the absolute path, before auth, and logged nothing. `firmwareStagingWriteErrorHandler(store)`, mounted right after the firmware `fileUpload`, takes errno-coded errors (`/^E[A-Z]+$/`): it logs `{ err, stagingDir }` and answers 500 `upload_io_failed` naming the errno, or passes the error on if a response is already out. Anything else goes on unchanged.
  - **Found while testing that: the lib's second `next()`.** After `next(err)` the lib calls `next()` again, and Express resumes it after the new handler. That second call comes when busboy finishes the body or, when the write failed mid-file and the lib unpiped busboy (any real firmware on a full or read-only volume), when the lib's 60 s upload timer fires; the per-commit review saw the unhandled rejection about 60 s after the 500 with the gate removed, and none with it. With a token it reached the route handler, whose second response threw `ERR_HTTP_HEADERS_SENT` in an async function: an unhandled rejection, which exits the process (seen in a probe). Before, that call landed after the generic handler, the last layer, and did nothing. `endChainIfAnswered`, mounted after the error handler, stops a request whose response is already sent. Not in the review's list: without it, the error handler as specified opens a crash.
  - **No paths before auth.** `ensureFirmwareStagingDir`'s detail is `cannot create the firmware staging dir (<errno>)`; the full error is still logged.
  - **Narrow store types.** `handleFirmwareUpload` and `registerFirmwareUploadRoutes` take `Pick<FirmwareUploadStore, 'stagingDir' | 'store'>`, the two middlewares `Pick<…, 'stagingDir'>`. The controller test's casts are gone; the three edited test files type-check under a scratch tsconfig (the build's `tsc` excludes tests).
  - **`ensureFirmwareStagingDir` is an Express `RequestHandler`** that never rejects: a throw after the mkdir goes to `next(err)`.
  - `sweepStaging()` is renamed `sweepStagingAtBoot()`.
  - Tests:
    - The write failure: a real multipart POST with a token to a booted server whose `staging/` has mode `0o555` (skipped as root, which ignores mode bits). Expected: 500 `upload_io_failed` with `EACCES` and no path, the error logged (spied through `./logger.js`) and no other error line (the route handler never ran), `/api/check-session` still 401, nothing reaching an `uncaughtException` or `unhandledRejection` listener. RED: the generic `{ message }` with the path. With the error handler alone: the route handler's second log line and an unhandled `ERR_HTTP_HEADERS_SENT`.
    - No path: the controller's and the `api_server` ENOTDIR tests assert the body holds no path (RED: it did).
    - Unit tests: the handler's errno answer, its already-sent case, and pass-through for a busboy error, an `ERR_*` code and a non-Error; the gate both ways; the guard with `staging/` already there (`next()`, no answer); the guard handing a throw (a failing logger) to `next(err)`.
    - One happy path through a running server: a valid 1.3.0 app image POSTed twice with a Bearer token, 200 both times, then `staging/` empty and one triple in `uploads/`. A file planted in `staging/` after boot survives an upload.
    - The sweep: "keeps sweeping after one unlink fails …" pins readdir's order (the failing file first). It leaves the store root, its other folders and other temp dirs alone. It removes files only: a folder in `staging/` and its file stay, with one warning.
  - Mutations, run as before (restore and `cmp`, byte-identical each time). All killed:
    - RA: the error handler not mounted. Killed by the `api_server` write-failure test (the generic `{ message }`).
    - RB: the gate not mounted. Killed by the same test in 3 of 3 runs (the route handler's second log line).
    - RC: the guard's detail back to `err.message`. Killed by the controller and `api_server` ENOTDIR tests.
    - RD: the handler's detail is `err.message`. Killed by its unit test and the write-failure test.
    - RE: no errno filter. Killed by the three pass-through tests.
    - RF: no `headersSent` check. Killed by "logs and passes the error on when a response was already sent".
    - RG: no `.catch(next)`. Killed by "hands a throw from its failure path to next(err)".
    - R14: a non-recursive mkdir with an ENOENT fallback. Killed by "calls next() when stagingDir already exists", the twice-upload test, the planted-file test and the write-failure test.
    - RS: the guard clears `staging/` before its mkdir (a sweep during a request). Killed by the planted-file test and the write-failure test.
    - M8, re-run: killed by "keeps sweeping after one unlink fails …" only. Its line above is corrected.
    - R6: the sweep also unlinks plain files in `rootDir`. Killed by "leaves everything outside stagingDir alone …".
    - R4: an `rm -r` fallback for an entry `unlink` can't remove. Killed by "removes files only …".
  - Comments and docs: the `STAGING_SUBDIR` reason; the sweep's list of leftovers; the boot comment (leftover sources, one API process per data folder); the `useTempFiles` reason (a 50 MB body streams to disk, not RAM); the `abortOnLimit` / `closeConnection` claims; one EXDEV framing in the store's header and at the rename; `upload_io_failed`'s pre-auth sources (`models/firmware/upload.ts`); the narrow window at the guard; `vitest.config.ts` (a test that uploads passes its own `firmwareCachePath`); "staged file", not "staged copy"; `setRoutes`'s stale line numbers; "regression issue 8". QA precondition and Verification step 1 give the full `podman run` flags (5000 for the WebSocket, the serial device). QA case 11's retry restarts the container first.
  - Task text, corrected here rather than in place:
    - Task 2's "a sibling of `uploads/`, so `wipePriorUploads` never sees it" gives the wrong reason: `wipePriorUploads` matches only `upload-*` names. The real one: `sweepStagingAtBoot()` deletes every file in `stagingDir`, so it must never be `uploads/`.
    - Task 3's "a file there can only be an upload a crashed or killed process left" no longer holds. Refused requests leave temp files there too (401, 423, 503, a file under another field name, extra file parts), and the next boot's sweep clears them.
  - To the Backlog:
    - The T-006 item, rewritten with what the reviewers proved: one token-less request can leave any number of files, and the fix (`limits.files: 1` and a `res.on('close')` cleanup).
    - A new group, "From the T-042 pre-push review":
      - The malformed-multipart crash. It predates this task, and a probe on this branch still reproduces it. The lib's file-stream `'error'` handler calls `next()` before busboy's own `'error'` calls `next(err)`, so the request passes the gate while nothing has been sent; express-jwt is async, so the route handler is entered only after the generic 500 went out, and its own answer is the second one.
      - `nginx -t` at image build.
      - Mapping any 413 to `payload_too_large`.
      - nginx's 64 MB covering all of `/api/`.
  - Declined: bundling the two mounts into one factory, moving the mkdir into the store, narrowing the sweep to known names or summarising its warnings, and narrowing nginx in this task.
- [x] Per-commit review of the pre-push fix pass (2026-12-14). Nothing Critical or Important; it checked the gate against express-fileupload 1.5.2 and Express 4.21.2 (no legitimate request is swallowed or held: every answer before it ends the response, and OPTIONS is answered by `cors()` earlier). Minors fixed, all in comments and docs:
  - The gate's comment and this file name both sources of the lib's second `next()`: busboy finishing, or the lib's 60 s upload timer after a mid-file failure.
  - The malformed-multipart Backlog item and its line above give the real order (the lib's `next()` passes the gate before busboy's `next(err)`), and one truncated part as the trigger.
  - The write-error comment in the controller test moved to the handler's `describe`; the guard's narrow-window comment says the lib's mkdirSync runs per file part; the sweep's leftovers include a failed `.mv()`'s partial copy.
  - To the Backlog: pino-http logs the route's pre-auth answers as `POST / …` (`req.originalUrl` in `customErrorMessage`).
- [x] QA walk with Jeff (2026-12-14), `firmware-upload.md` cases 8–11 in the container, all pass. The image was the RC.1 image (`astros-server-dev:1.3.0-dev.1`, built from `origin/main`, which differs from this branch only in T-042's files) with this branch's `astros_api/dist` (its `.env` left out, so the image kept its own) and `container_files/nginx.conf` copied over, and `RUN nginx -t` (passed). It ran under rootless podman on a fresh copy of the RC.1 bench data, ports on 127.0.0.1, with `--device /dev/ttyUSB0:/dev/ttyS0`.
  - Found on the way: without `--group-add keep-groups` the API logs `Permission denied, cannot open /dev/ttyS0` under rootless podman (`astros-rc` was created with it). The QA precondition and Verification step 1 now carry it.
  - Case 8 (Claude): a 2 MB audio POST through `:8080` got the API's `Internal server error` 500, with the `ENOENT … /root/.config/astrosserver/files//….mp3` of regression issue 8; nginx passed it.
  - Case 9 (Jeff, through `:8080`): the 60 MB file got the typed 413 (`payload_too_large … content-length=62914755`), and the banner named the 50 MB limit.
  - Case 10: Jeff uploaded `astros-esp-1.3.0-RC.1-metro_s3-app.bin` through `:8080` (200, the source strip showed it) and flashed Core from the Upload source. By Jeff's call this was RC.1 again (Core already ran RC.1; the only other build on hand was the deliberately failing self-flash build), so the proof is the padawan's console: `handleBegin accepted: … totalSize=1293088` on `ota_1`, `1293088 bytes verified`, `boot partition flipped`, `App version: 1.3.0-RC.1`, `OTA rollback cancelled — running image is now valid`; the orchestrator logged `VERSION_CONFIRMED … 1.3.0-RC.1`. Claude's steps 7–10: the same file straight to `:3000` answered 200 with `sha256`, `sizeBytes` and `meta` (no `EXDEV`); `staging/` was empty and `uploads/` held one upload set. The QA plan now allows the same version, with that console proof.
  - Case 11 (Claude): a 50 KB/s upload straight to `:3000`, `podman kill` after 8 s, left `staging/tmp-5-11797297664303` (458,564 bytes). After `podman start` the API answered 401 in 6 s, `staging/` was empty, `uploads/` matched step 1's listing exactly, and the log had `firmware upload staging sweep: removed leftover files` with `"removed":1`.
