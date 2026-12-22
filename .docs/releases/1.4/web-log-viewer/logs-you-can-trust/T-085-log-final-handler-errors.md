---
id: T-085
status: planned
repo: server
backlog: [B108]
pr:
---
# T-085: Log the errors the app's final handler answers

## Context

An error that reaches Express's final handler gets a response but no log line of its own, so an expired session on Stop All shows only as a 401, and a 500 returns the raw error message.

### B108

- **B108** · P2 · **The app's final error handler logs nothing.** An error routed through `next(err)` (express-jwt, body-parser, a throw in an unwrapped handler) gets a response, but pino-http logs only its own synthetic `failed with status code 500`, since `res.err` is never set; an expired session on Stop All shows only as `POST /api/panicStop 401`. It also returns the raw `err.message` on a 500, doesn't check `res.headersSent`, and sets `res.locals.*` that nothing reads. Fix: `res.err = err`, a `headersSent` guard, a generic message for 5xx, and log `err.code` for an `UnauthorizedError` (it carries no token).
  - From T-031 reviews (2026-12-05)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
