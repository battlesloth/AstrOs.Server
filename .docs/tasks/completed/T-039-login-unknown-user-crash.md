# T-039: Answer 401, not a crash, when a login names an unknown user

<!-- File: .docs/tasks/completed/T-039-login-unknown-user-crash.md (completed 2026-12-14; PR #167). Branch: feature/T-039-login-unknown-user-crash.
     PR title: "T-039: Answer 401, not a crash, when a login names an unknown user". -->

## Context

Found by the 1.3.0-RC.1 release regression on 2026-12-14 (issue 17 in the local `.data/regression-1.3.0-RC.1/ISSUES.md`). Jeff decided the same day to fix it for RC.2.

- **Symptom.** `POST /api/login` with a username that has no `users` row kills the API process. It was reproduced on the RC image through nginx: `curl -X POST :8080/api/login -d '{"username":"nobody",…}'` dropped the connection, and the container showed `Exited (1)` 3 s later. Any API caller can send it, and no authentication is needed. The login page itself always sends `admin` (`AuthView.vue`), so the page can't trigger it.
- **Cause.** The passport `LocalStrategy` verify callback in `api_server.ts` (`setAuthStrategy`) is `async` and has no `try/catch`. It awaits `UserRepository.getByUsername`, which calls `executeTakeFirstOrThrow`. A missing row therefore rejects with Kysely's `NoResultError` before the callback reaches its own `if (!user)` branch, the 401 it meant to give. Passport doesn't await the callback, so the rejection goes unhandled and Node exits with code 1.
- **Other throws on the same path.** Any throw inside the callback crashes it the same way:
  - A password that isn't a string, such as JSON `123`, reaches `crypto.pbkdf2Sync` in `User.validatePassword`, which throws.
  - A database error. In read-only mode after `STARTUP_OPEN_FAILED` every login fails with `no such table: users`, so every login crashes the API.
  - The reviews found two more, both handled below: a non-string username (JSON `true`, which better-sqlite3 can't bind), and a throw while signing the token inside `done(null, user)`.
- **Impact.** Compose's `restart: unless-stopped` brings the API back, but each crash drops the serial port state, any running playlist and every WebSocket client. Anyone on the droid's network can trigger it.
- **Pre-existing.** The same lookup was there in 1.0.2 (`96fd6f74`, 2025-03-14).

## Contract (pinned — do not change)

- **`UserRepository.getByUsername(name)`** keeps its signature, and it still throws on a missing row. `changePassword` (`authentication_controller.ts`) relies on that throw for its 500 path. `user_repository.test.ts` ("should throw when user not found") and `authentication_controller.test.ts` pin it.
- **`POST /api/login` responses**, from the `login` handler in `authentication_controller.ts`, which stays unchanged:
  - 200 `{ token }` on success;
  - 401 with passport's `info` object on bad credentials;
  - 500 when the strategy reports an error.
- **The Vue login page's handling** of each status is unchanged.

## Task

1. In `setAuthStrategy`'s verify callback (`api_server.ts`), wrap the whole body in `try/catch`. In it:
   - **Unknown user.** A `NoResultError` (imported from `kysely`) thrown by `getByUsername` calls `done(null, false, { message: 'User not found' })`. That is the 401 the callback already meant to give.
   - **Non-string password.** It counts as a wrong password and calls `done(null, false, { message: 'Password is wrong' })` without reaching `pbkdf2Sync`. This mirrors `changePassword`'s coercion of a non-string old password.
   - **Any other error** calls `done(err)`, which becomes the `login` handler's existing 500. (Since the pre-push review it passes a fixed `Error` and logs the real one; see the checklist.)
2. Add an integration test for the login route that boots `ApiServer` the way `api_server.changepassword_route.integration.test.ts` does. Cover every acceptance case below. For the "still serving" checks, send a follow-up request on the same server after each failure case.
3. Create `.docs/qa/auth-login.md`, the login feature's QA plan. None exists today. Include preconditions, these cases, and the bench repro (`curl`, then `podman ps` / `docker ps`).

## Acceptance criteria

- [ ] An unknown username answers 401 with `{ message: 'User not found' }`, and the server still answers a follow-up request.
- [ ] A wrong password for `admin` answers 401, as before.
- [ ] A non-string password (`{"username":"admin","password":123}`) answers 401, and the server keeps serving.
- [ ] A database error during the lookup answers 500, and the server keeps serving.
- [ ] Correct credentials answer 200 with a token, as before.
- [ ] Mutation check: with the `try/catch` removed, the unknown-username test fails, because vitest reports the unhandled rejection or the request never answers.
- [ ] `.docs/qa/auth-login.md` exists and covers these cases plus the bench repro.
- [ ] Bench, human-gated at the RC.2 regression: on the RC.2 image the `curl` repro answers 401, and the container stays `Up` with no restart.

## Out of scope

- **ERROR log per miss.** `getByUsername` logs at ERROR on every miss (`user_repository.ts`), so each login request naming an unknown user writes one ERROR line. Backlog.
- **Distinguishable 401 bodies.** "User not found" and "Password is wrong" can be told apart, which allows username enumeration. The UI already shows one generic message, and there is a single admin user, so this goes to the Backlog.
- **The same pattern elsewhere.** Sweeping other `executeTakeFirstOrThrow` callers, or other `async` callbacks handed to libraries that don't await them, is its own task if wanted.
- **Login rate limiting or lockout.**
- **Other RC.1 regression issues,** such as 18 (`panicStop` in degraded mode). Each gets its own decision.

## Verification

- `cd astros_api && npx vitest run src/api_server.login_route.integration.test.ts` is green, then the full `npx vitest run` and `npm run build` are green.
- Mutation: remove the `try/catch`, run the new test and see it fail, then restore it.
- Bench, at the RC.2 regression:
  - Run `curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' -d '{"username":"nobody","password":"x"}' http://<host>:8080/api/login`. It must print `401`.
  - Then `podman ps` must show the server container still `Up` since before the request.

## Implementation checklist

- [x] Integration test `src/api_server.login_route.integration.test.ts` written first. RED on the old code: the unknown-user, non-string-password and database-error cases time out, with three unhandled rejections (`no result`, pbkdf2 `TypeError`, `no such table: users`).
- [x] `setAuthStrategy`'s verify callback wraps its whole body, `done` calls included, in one `try`:
  - `NoResultError` → 401 "User not found".
  - A non-string or wrong password → 401 "Password is wrong".
  - Any other throw → `logger.error` + `done(err)` → 500. (Since the pre-push review: a fixed `Error`, see below.)
  - `done` stays inside the `try` because `done(null, user)` synchronously runs the login handler, which signs the token. A first version called `done` outside the `try`, and the review showed a signing failure then escaped as an unhandled rejection.
- [x] Review fixes: a non-string username (JSON `true`, which SQLite can't bind) → 401 "User not found", like a non-string password. A test where signing the token fails (`JWT_KEY` removed for that request) → 500 and the server keeps serving. Both new tests were RED first. 7/7 green.
- [x] Mutations, each failing only its own test:
  - dropping the `NoResultError` branch;
  - dropping the password `typeof` guard;
  - dropping the username guard (deleted with a cast, so it type-checks).
  - The pre-fix code is the "no try/catch" mutation, and the `done`-outside-the-`try` version is the signing-failure one.
- [x] `.docs/qa/auth-login.md` created: cases 1–6, with the bench repro as case 3. The login page has no username field, so the unknown-username cases go through the API. The two out-of-scope notes are in the `PLAN.md` Backlog.
- [x] Pre-commit: prettier (CI check clean), lint (0 errors; 11 pre-existing warnings), build, full suite (98 files, 1724 tests); code review done (fixes above).
- [x] Pre-push five-agent review (2026-12-14). Nothing Critical. Fixed:
  - **Important:** the 500 path's `logger.error('…', err)` dropped the error (pino ignores arguments after a message string with no placeholder). It's now `logger.error({ err }, …)`, pinned by the database-error test.
  - The catch passes passport a fixed `new Error('Login failed')`, so the handler's `res.json(err)` can't echo a SqliteError's `code` or fail to serialise. Body `{}`.
  - The verify callback is split into `verifyLogin` (sync, what passport calls) and the async `checkLogin`. `verifyLogin`'s `.catch` logs a throw out of `checkLogin`'s own catch, such as the login handler failing after it answered, so the callback can never reject.
  - New tests: no `Login failed…` error log on any 401 (catches a guard missing its `return`); a missing password answers 401 "Missing credentials"; and `verifyLogin` with a `done` that always throws logs instead of rejecting. The describe timeout is 10 s, and the env restore is in a `finally`.
  - Each new guard was mutation-checked, failing its own test: a string-first log, no `.catch` net, the real error passed to `done`, either guard without its `return`. The login handler answering 403 instead of 401 fails all five 401 tests, which pins that it ignores the 400 passport-local proposes.
  - Docs:
    - `auth-login.md`: compose variants, ports, a signed-out precondition, the real WebSocket signal, case 6 expects the cause in the log.
    - `system-readonly-mode.md`;
    - the `"username":"<op>"` placeholders in three QA plans;
    - `PLAN.md:190`, and the two Backlog lines.
  - To the Backlog, pinned by the Contract or predating it:
    - the `login` handler's `res.json(err)`, `async` and missing `next`;
    - the Vue page's message on a 500;
    - the JWT key source split;
    - un-awaited async callbacks and `no-misused-promises`.
  - Checks: full suite 98 files, 1726 tests; build (lint: 0 errors) and the prettier CI check clean.
  - Declined: an end-to-end read-only-mode login test. `passport.use` is process-global, so a second server in the file would rebind the strategy to its own database; the mock and QA case 6 cover the path.
- [x] QA walk with Jeff (2026-12-14), `auth-login.md` cases 1–6, all pass. The branch's built API ran on the host on a copy of the RC.1 bench DB (`astros-rc` stopped for the walk), with the Vue dev server.
  - Cases 1–3 by Jeff: login, wrong password, and the unknown-username `curl` (401 `User not found`, one `UserRepository.getByUsername` ERROR line, the same API PID after, no WebSocket drop in the signed-in tab).
  - Cases 4–5 by Claude: `{"password":123}` → 401 `Password is wrong`; `{"username":true}` → 401 `User not found`; no password → 401 `Missing credentials`; the same PID throughout.
  - Case 6 by Claude (`STARTUP_OPEN_FAILED`): two logins → `{} [500]`, each logging `Login failed with an error` with `err.message` `no such table: users`; the process kept serving.
  - The container half of the bench repro stays with the RC.2 regression (unchecked above).
