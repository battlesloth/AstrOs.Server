---
id: T-104
status: planned
repo: server
backlog: [B050]
pr:
---
# T-104: Keep Run off until every controller holds the script

## Context

The second bullet in this initiative's README: if one controller misses an upload, the Scripts page's Run still fires, playing the new copy on some controllers against the old copy on others. A refused upload doesn't flag its row either, so Run stays on after it.

### B050

- **B050** · P2 · **A refused upload doesn't flag its row.** A Scripts page loaded before a channel broke (changed from another device) shows no badge. Its Upload answers `SCRIPT_CHANNEL_NEEDS_REPAIR` (or `SCRIPT_CHANNEL_UNAVAILABLE`) and the toast says so, but the row keeps Run enabled, and Run plays the controllers' stored copy. Fix: on either code, set that script's `needsRepair` in the store (or reload the list), with a mutation-checked spec.
  - From project review before the PR to `develop` (2026-12-14)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
