---
id: T-076
status: planned
repo: both
backlog: [B003]
pr:
---
# T-076: Refuse a script or config deploy that was cut off

## Context

A deploy cut off partway is saved as if it were complete, and the server records it as uploaded or synced. Nothing in the message says how long it should be, so the fix is a protocol change in both repos, designed first.

### B003

- **B003** · P1 · **The master accepts a script deploy that was cut off partway** (T-048 review, by reading). A server killed while writing a `DEPLOY_SCRIPT` leaves a partial line; whatever ends it (the next message, or T-048's line ending) makes the master save the cut-off script. The same goes for `DEPLOY_CONFIG`. The server then takes the master's ACK, although it no longer knows the id, and records the script as uploaded or the config as synced. Nothing in the message says how long it should be. Needs a protocol change, so a design task with AstrOs.ESP.
  - From T-048 (2026-12-18)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
