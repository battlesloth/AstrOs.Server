# T-039: Answer 401, not a crash, when a login names an unknown user

<!-- File: .docs/tasks/T-039-login-unknown-user-crash.md. Branch: feature/T-039-login-unknown-user-crash.
     PR title: "T-039: Answer 401, not a crash, when a login names an unknown user". -->

## Context

Found by the 1.3.0-RC.1 release regression on 2026-12-14 (issue 17 in the local `.data/regression-1.3.0-RC.1/ISSUES.md`). Jeff decided the same day to fix it for RC.2.

- **Symptom.** `POST /api/login` with a username that has no `users` row kills the API process. It was reproduced on the RC image through nginx: `curl -X POST :8080/api/login -d '{"username":"nobody",…}'` dropped the connection, and the container showed `Exited (1)` 3 s later. A username typo on the login page is enough, and no authentication is needed.
- **Cause.** The passport `LocalStrategy` verify callback in `api_server.ts` (`setAuthStrategy`) is `async` and has no `try/catch`. It awaits `UserRepository.getByUsername`, which calls `executeTakeFirstOrThrow`. A missing row therefore rejects with Kysely's `NoResultError` before the callback reaches its own `if (!user)` branch, the 401 it meant to give. Passport doesn't await the callback, so the rejection goes unhandled and Node exits with code 1.
- **Other throws on the same path.** Any throw inside the callback crashes it the same way:
  - A password that isn't a string, such as JSON `123`, reaches `crypto.pbkdf2Sync` in `User.validatePassword`, which throws.
  - A database error. In read-only mode after `STARTUP_OPEN_FAILED` every login fails with `no such table: users`, so every login crashes the API.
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
   - **Any other error** calls `done(err)`, which becomes the `login` handler's existing 500.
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

- **ERROR log per miss.** `getByUsername` logs at ERROR on every miss (`user_repository.ts`), so each mistyped username writes one ERROR line. Backlog.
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

<!-- Added when work starts. -->
