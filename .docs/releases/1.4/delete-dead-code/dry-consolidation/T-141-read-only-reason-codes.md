---
id: T-141
status: planned
repo: server
backlog: [B304]
pr:
---
# T-141: Keep one runtime list of read-only reason codes

## Context

Four test lists, in the API and in Vue, repeat every read-only reason code by hand, and nothing fails when a new code is missing from them.

### B304

- **B304** · P3 · **One runtime list of read-only reason codes.** Four test lists (API status and write guard, Vue store and interceptor) repeat every plain code by hand, and nothing fails when a new code is missing from them. Derive `ReadOnlyReasonCode` from an exported `as const` array on each side, and have the tests filter it.
  - From T-016 reviews (2026-11-22): two pre-existing issues in `initializeDatabase`, then T-016's deferred items

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
