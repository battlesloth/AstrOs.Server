# Login — manual QA

Covers the login page and `POST /api/login`. A login request must never take the API down (T-039): an unknown username, a non-string username or password, a database error, or a failure signing the token used to crash the process through an unhandled rejection in the passport strategy. The strategy now answers every outcome, and a last-resort `.catch` logs anything left.

## Preconditions

- The server under test is running: a container (the repo root's `docker compose up`, a droid installed from `deployment/docker-compose.yml`, or the RC image under podman) or a dev build (`astros_api` `npm run start`, `astros_vue` `npm run dev`).
- Signed out before case 1: click **Logout**, or clear `jwt_token` from the site's local storage.
- The database has the single user `admin`. A fresh database seeds `admin` / `password`; use the bench's real password where it was changed.
- The login page has a password field only. It always sends the username `admin` (`AuthView.vue`), so the unknown-username cases go through the API.
- For the API cases: `curl`, and `docker` or `podman` on the host to read the container's state. `<host>` below is the server's address. Through nginx the API is on port 8080 (`/api/…`), or 80 on a `deployment/` install. A dev API answers on its own port, 3000.
- Note the container's state before the API cases, so a restart shows:
  ```bash
  podman ps --filter name=<container> --format '{{.Status}}'      # e.g. "Up 25 minutes"
  podman inspect -f '{{.RestartCount}}' <container>
  ```
  (`docker` takes the same commands.)

## Test cases

### 1. Correct password

1. Open the app. It redirects to the login page.
2. Enter the password, then click **Login** (or press Enter).
3. **Pass:** the app opens its home page. A reload keeps you signed in.

### 2. Wrong password

1. Log out, then on the login page enter a wrong password and click **Login**.
2. **Pass:** the page stays on the login form and shows "Invalid email or password".

### 3. Unknown username, through the API (the T-039 crash; bench repro)

1. Sign in to the app in a browser tab and leave it open, so a WebSocket is connected.
2. Run:
   ```bash
   curl -s -w ' [%{http_code}]\n' -X POST -H 'Content-Type: application/json' \
     -d '{"username":"nobody","password":"x"}' http://<host>:8080/api/login
   ```
3. **Pass:** it prints `{"message":"User not found"} [401]`.
4. **Pass:** `podman ps` still shows the container `Up` since before the request, with the restart count unchanged.
5. **Pass:** the signed-in tab's DevTools console shows no new `WebSocket disconnected, retrying in 3 seconds...` line after the `curl` (clear the console before step 2). `curl` doesn't touch the browser's session, so a dropped WebSocket here means the API went down.
6. **Fail:** curl reports an empty reply, a reset or a 502, or the container restarts or exits. A crash shows in the logs as an unhandled `NoResultError` ("no result").

## Edge cases / negative tests

### 4. Non-string password or username

1. Run the case 3 `curl` with `-d '{"username":"admin","password":123}'`.
2. **Pass:** `{"message":"Password is wrong"} [401]`, and the container stays up.
3. Run it again with `-d '{"username":true,"password":"x"}'`.
4. **Pass:** `{"message":"User not found"} [401]`, and the container stays up.

### 5. Missing password

1. Run the case 3 `curl` with `-d '{"username":"admin"}'`.
2. **Pass:** `{"message":"Missing credentials"} [401]`. passport-local refuses the request before the verify callback runs and proposes 400; the login handler ignores that and answers 401 for any refusal.

### 6. Login in read-only mode (optional)

1. Start the server in read-only mode with `STARTUP_OPEN_FAILED`, as in `system-readonly-mode.md` § "Forcing read-only mode", scenario 1. Every user lookup then fails with `no such table: users`.
2. That scenario runs the API on the host (`npm run start`), so send the case 3 `curl`, with the real `admin` credentials, to `http://localhost:3000/api/login`.
3. **Pass:** `{} [500]`. The API log's `Login failed with an error` line carries the cause, `no such table: users`, in its `err`. The server keeps answering, for example a second `curl`.
4. **Fail:** the API process exits.

## Notes

- The two 401 bodies differ ("User not found" vs "Password is wrong"), which tells an API caller whether a username exists. The login page shows one generic message, and there is a single user. Tightening this is in the `PLAN.md` Backlog.
- Each unknown-username request writes one ERROR line (`UserRepository.getByUsername`) to the API log. That's expected today and is also in the Backlog.
- A failed login's 401 goes through the app's global 401 handler, which clears the stored session. A wrong password on the login page therefore signs out other tabs of the same browser. That's existing behaviour and not part of these cases.
- Automated coverage: `astros_api/src/api_server.login_route.integration.test.ts` boots the real `ApiServer` and runs the API side of cases 1–5, plus a database error, a failure signing the token, and a throw while answering. Each request crash case is followed by a correct login.
