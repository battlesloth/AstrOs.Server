---
id: T-074
status: planned
repo: server
backlog: [B032]
pr:
---
# T-074: Keep the user signed in when the server can't be reached

## Context

Any failed session check sends the user to the login page, though the token is still good. A 502 while the API restarts is enough, and the check has no timeout.

### B032

- **B032** · P2 · **A session check that can't reach the server signs the user out** (pre-existing; T-045's Contract pinned the guard's `/auth` handling). The guard's catch (`router/index.ts`) sends any failed `CHECK_SESSION` (network, 502 while the API restarts) to `/auth`, though the token is still good, and the check has no timeout. Since T-045, a Desktop view tap after the 60 s window runs that check, most likely when the top bar already reads Offline. Send only a 401 to `/auth`; otherwise `next(false)` with a "can't reach the server" toast, and a timeout on the check. With the `AuthView` item above (every failure reads "Invalid email or password").
  - From T-045's pre-push review (2026-12-16)
  - Also logged as B221
  - B221: `DB_NEWER_THAN_SERVER` is the only mode in which `check-session` answers 503, so while the database is incompatible every fresh navigation lands on `/auth`. A possible fix: skip the redirect on a 503 that carries `reasonCode`.

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
