# T-031: Accept the API key on /panicStop and /panicClear

<!-- File: .docs/tasks/completed/T-031-panic-routes-accept-api-key.md. Branch: feature/T-031-panic-routes-accept-api-key. PR title: "T-031: Accept the API key on /panicStop and /panicClear".
     Everything above "Implementation checklist" is written and committed BEFORE implementation code.
     Sizing rules and rationale: .docs/agentic-workflow.md §1. -->

## Context

- **Where it came from.** AstrOs.Screen's bench, 2026-12-05: its Panic Stop got a 404.
  - The Screen sends `GET /api/remotecontrol?id=panic`. `b59cac87` (2026-04-08, released in v0.2.0) moved panic stop to `POST /panicStop` and dropped that case, so `/remotecontrol` now sends the id to `runPlaylist`, which answers "Playlist not found".
- **Jeff's calls (2026-12-05):**
  - The server is correct and the Screen is out of date: the Screen moves to `POST /api/panicStop`.
  - The Screen can't hold a JWT, so `/panicStop` and `/panicClear` also accept the API key, the `x-token` the Screen already sends to `/remotecontrol` and `/remotecontrolsync`.
  - The Screen clears panic like the mobile remote: its Panic button becomes Clear Panic while `GET /panicState` says panicked.
- **The Screen's side:** AstrOs.Screen T-005 (Panic Stop) and T-006 (Clear Panic), designed in that repo's `.docs/specs/20261205-1908-panic-stop-and-clear-design.md`. Their benches need a server running this task.
- **Where it lives here:**
  - `astros_api/src/api_server.ts`: `POST /panicStop` uses `this.authHandler` plus `withSerialGuard` (around line 638), and `POST /panicClear` uses `this.authHandler` (around line 644).
  - `authHandler` is `express-jwt`, HS256 with `JWT_KEY` (around line 552). `apiKeyValidator` is `ApiKeyValidator(this.db)` (around line 557), in `astros_api/src/guard/api_key_validator.ts`: 401 when `x-token` is missing or differs from the `apikey` setting.
  - `astros_api/src/guard/write_guard.ts`: both routes are in `ALLOWED_IN_READONLY` and not in `ALLOWED_DURING_FLASH` (423).
  - Tests: `api_server.panic_routes.integration.test.ts` (a real `ApiServer` boot with `skipSerialSetup: true`; `POST /panicClear` without a token → 401) and `guard/api_key_validator.test.ts`.
  - QA: `.docs/qa/panic-state.md`.

## Contract (pinned — do not change)

- **`POST /api/panicStop` and `POST /api/panicClear` accept either credential:**
  - a valid JWT (`Authorization: Bearer …`), as today;
  - an `x-token` header equal to the stored API key.

  A request with neither valid credential gets 401.
- **Unchanged on both routes:**
  - no body; success is `200 {"message":"success"}`;
  - `/panicStop`'s serial guard: 503 `{"message":"Serial services unavailable"}`, and 500 on a thrown error;
  - the write guard: allowed in read-only mode, 423 while a firmware flash runs;
  - the handlers' behavior: the animation-queue latch, `PANIC_STOP` to the serial worker, and the panic-state broadcast.
- **Every other route keeps its auth.** JWT-only routes don't accept `x-token`, and API-key routes don't accept a JWT.
- **`GET /api/panicState` is unchanged:** unauthenticated, `{"inPanicStop": <bool>}`.
- **The Vue client is unchanged:** it keeps sending its JWT.

## Task

- **Compose the check.** Accept either credential on exactly these two routes. Middleware or a wrapper in `astros_api/src/guard/` is the builder's call. A request carrying both credentials is also the builder's call; neither client sends both.
- **Wire it** into the two route registrations, in place of `this.authHandler`. `withSerialGuard` stays on `/panicStop`.
- **An unset or empty stored API key authenticates nothing:** `x-token: ''` must get 401 when the `apikey` setting is unset or empty. If the hole is in `ApiKeyValidator` itself, fix it there, which then covers `/remotecontrol` and `/remotecontrolsync` too (intended), and say so in the PR.
- **Tests,** extending `api_server.panic_routes.integration.test.ts` or next to the new guard:
  - `POST /panicClear` with the correct `x-token` → 200.
  - `POST /panicClear` with a wrong `x-token` → 401; with no credentials → 401 (kept).
  - `POST /panicClear` with a valid JWT (signed with the test `jwtKey`) → 200.
  - `POST /panicStop` with the correct `x-token`, under `skipSerialSetup: true` → 503 from the serial guard, not 401: auth passed.
  - A JWT-only route (e.g. `POST /directcommand`) with the correct `x-token` → 401.
  - The empty-key case above → 401.
- **QA:** add to `.docs/qa/panic-state.md`: `curl` with `x-token` against both routes, a wrong key, and a JWT-only route refusing `x-token`.

## Acceptance criteria

- [x] `cd astros_api && npx vitest run` is green, including the new tests.
- [x] Lint, type-check and prettier are clean, per `CLAUDE.md`.
- [x] With the real server, `curl -X POST -H "x-token: <key>" http://<server>/api/panicStop` → 200, the API log shows `panic stop`, and `GET /api/panicState` → `{"inPanicStop":true}`. The same `curl` against `/panicClear` → 200, and the state returns to false.
- [x] The web UI's Stop All and Clear Panic still work (JWT path), on mobile and desktop.
- [x] `.docs/qa/panic-state.md` is updated.
- [ ] **Joint bench (Jeff, with AstrOs.Screen T-005):** the Screen's Panic Stop shows `Panic stop sent`. Not part of the Verification section; still to run, on the Screen's side, after the merge (2026-12-06, PR #151).

## Out of scope

- The Screen's firmware: AstrOs.Screen T-005 and T-006.
- `/remotecontrol`, including the Backlog item that the write guard doesn't block it in read-only mode.
- A WebSocket path for the Screen.
- Vue changes.

## Verification

- `cd astros_api && npx vitest run`, plus the pre-push toolkit per `CLAUDE.md`.
- The `curl` checks above against a running server, then the web UI's Stop All and Clear Panic.

**Review focus:**
- A JWT-only route leaking `x-token` acceptance. Pinned by the `/directcommand` test.
- The empty stored key. Pinned by its test.
- The `/panicStop` test passing for the wrong reason: a 404 or 401 must not count. Assert exactly 503.
- `ApiKeyValidator` caches the key for `API_KEY_CACHE_TTL_MS`. A test that sets the key after the first request may read a stale cache.

## Implementation checklist

<!-- Added when work STARTS, not at authoring time. Check off + commit as work proceeds. -->

Notes (2026-12-05, at start):

- The empty-key hole is in `ApiKeyValidator` itself: `getSetting('apikey')` returns `''` for an empty key, and `'' !== ''` is false, so an empty `x-token` passed. An unset key makes `getSetting` throw `NoResultError`, which the validator answered with 500. Both now give 401, so `/remotecontrol` and `/remotecontrolsync` change too (intended by the Task; goes in the PR). A real lookup failure keeps its 500.
- `getSetting` logs an error for a missing row and the validator then warns `API key not set`, so while no key is stored every request the API-key check sees (any `/remotecontrol*` request, or a panic request with `x-token` and no `Authorization`) logs two lines. Before T-031 it was also two; the second line changed. The Utility page sets the key, so the window is small (PLAN.md Backlog).
- Only a real key is cached: after finding none (no row, or an empty key), the validator looks again on the next request, so a key saved then works at once.
- **For Jeff to confirm (the Task's both-credentials call):** a request with an `Authorization` header goes to the JWT check, even when that header is empty, so `Authorization: ''` plus a valid `x-token` gets 401. It counts as "carrying a JWT". No client sends it (the Screen sends only `x-token`, the web UI only `Authorization`); the tests pin it so it doesn't change by accident. Goes in the PR.
- Per-commit review (2026-12-05): no Critical or Important findings. Minors folded in:
  - an empty stored key was cached for 60 s (now only a real key is);
  - the 500 path's log dropped the error (pino ignores a second argument after a plain message; now `{ err }`);
  - a test name that claimed a cache reset it didn't check;
  - the guard returns its handlers' results (ready for Express 5);
  - the integration test's header, and a runnable empty-header step in the QA plan.
  The 60 s re-key delay, the key's strength, and the no-key log noise went to the PLAN.md Backlog.

Steps:

- [x] RED: validator unit tests (unset or empty key → 401, a lookup failure → 500, no key isn't cached) and real-boot tests for every case in the Task; watch them fail
- [x] GREEN: fix `ApiKeyValidator`, add the either-credential guard in `src/guard/`, wire it into both routes
- [x] Mutation: drop the empty-key check, the guard's dispatch, the wiring; the tests fail each time
- [x] QA: `.docs/qa/panic-state.md` curl cases
- [x] Pre-commit: prettier + lint, `npm run build`, `npx vitest run`, per-commit review
- [x] Pre-push review (`/pr-review-toolkit:review-pr`, five agents, 2026-12-05). Critical, fixed: nothing tested `/panicStop` with a JWT, the web UI's Stop All (wiring it to the key alone left the whole suite green). Important, fixed:
  - the no-credential 401 is asserted with express-jwt's body on both routes, not by status alone;
  - an empty `Authorization` header with a valid key goes to the JWT check (unit and real boot);
  - `/remotecontrolsync` refuses a JWT and serves the key;
  - five JWT-only routes (`/directcommand`, `/scripts/run`, `/scripts/all`, `/locations/synccontrollers`, `/settings`) refuse the key;
  - the test file's header claimed more than the tests checked;
  - the QA empty-header case passed for the wrong reason on a droid with a real key, and POSTed to the GET-only remote routes.
  Minors folded in:
  - the guard hands an async failure to `next` (Express 4 drops the promise, and an unhandled rejection ends the process);
  - an empty key reads as `null` at the source, so a `token === null` refactor can't reopen the hole;
  - the request object is no longer passed to `logger.info` (the "fix" would log the key);
  - tests for the cache's expiry and a deleted key;
  - test names, comments, and QA steps 13 and 16.
  Its per-commit review: no Critical or Important findings; the guard now fails closed when a check rejects with a falsy value (`next()` with no error means "authenticated"), plus wording.
  Outside the diff, to the PLAN.md Backlog: `/panicStop` latches before it can fail, the final error handler logs nothing, the `logger.x('msg', err)` sweep, and 401 log context.
- [x] By hand: curl both routes against the real server, then the web UI's Stop All and Clear Panic
  QA walk with Jeff, 2026-12-06: the built API on the bench (master on `/dev/ttyUSB0`), against a copy of the walk DB. Cases 12–16 of `.docs/qa/panic-state.md` and both edge cases pass:
  - `/panicStop` and `/panicClear` with the key → 200; `panicState` reads true, then false; mobile and desktop follow live.
  - A wrong key → the plain-text 401, and no `panic stop` is logged. `/directcommand` with the key → the JWT check's 401. A bad Bearer with a valid key → `jwt malformed`.
  - The web UI's stops and clears log no key validation: they took the JWT path.
  - An empty `x-token` → 401 on `panicClear`, `remotecontrol` and `remotecontrolsync`, with the stored key blank and with its row deleted (no lookup-failure log). The restored key works.
  - The key appears in none of the API logs.
