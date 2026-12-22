---
id: T-088
status: planned
repo: server
backlog: [B111, B223, B316]
pr:
---
# T-088: Make the request log say why a request was refused

## Context

The request log shows refused requests without a reason: every API-key 401 looks alike, the read-only guard's 503s log at error level with nothing to explain them, and the firmware route's early answers log as `POST /`.

### B111

- **B111** · P3 · **The API key's 401s all look alike.** The validator's warnings carry no method or URL, and an empty `x-token` from an unconfigured Screen logs as `Invalid API key`, the same as a wrong or stale key; every key-path 401 has the body `Unauthorized`. Fix: log through `req.log` (pino-http's child carries method and URL, no headers) with a reason (`x-token empty`, `no key stored`, `mismatch`), and optionally answer JSON like the JWT path.
  - From T-031 reviews (2026-12-05)

### B223

- **B223** · P3 · **pino-http logs every guard 503 at error level, with no reason.** In any read-only mode each page load writes several `… 503 - failed with status code 503` error lines; after pino-roll's 10 daily files the one `Entering read-only mode (…)` line that explains them is gone. Set `res.locals.reasonCode` in the guard, surface it via `customProps`, and log guard 503s at `warn`.
  - From T-006 pre-push review (2026-10-23)

### B316

- **B316** · P3 · **pino-http logs the firmware route's pre-auth answers as `POST / …`.** The guard's 500, the 413 and (since T-042) the staging-write 500 are sent inside the path-scoped `/api/firmware/upload` mount, where `req.url` is `/`; `customErrorMessage` could use `req.originalUrl`. The serialized `req.url` field is still the full path.
  - From T-042 pre-push review (2026-12-14)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
