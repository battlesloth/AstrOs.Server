---
id: T-137
status: planned
repo: server
backlog: [B145]
pr:
---
# T-137: Share the release-time refusal rules between Vue and the API

## Context

Vue's release-time refusal rules mirror the API's by hand; the tests pin only the constants, codes and message, not the rules.

### B145

- **B145** · P3 · **The release-time refusal rules are copied by hand** (Vue's `releaseMsProblem` and `resetInvalidReleaseMs` mirror the API's); only the constants, codes, message and entry fields are pinned. A shared value → code table read by both projects' specs would pin the rules too.
  - From T-015 pre-commit and pre-push reviews (2026-12-01)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
