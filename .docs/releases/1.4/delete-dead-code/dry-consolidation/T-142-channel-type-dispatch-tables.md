---
id: T-142
status: planned
repo: server
backlog: []
pr:
---
# T-142: Make the two channel-type dispatch tables agree

## Context

Two dispatch tables over `moduleChannelType` in the API's script channel loading must agree, and no type makes them. Design §6 names this one bullet of B054 (below).

### From B054

One bullet of B054, "Types that could carry what comments carry now" (from the project review before the PR to `develop`, 2026-12-14). The rest of B054 stays in `.docs/BACKLOG.md`.

- Two dispatch tables over `moduleChannelType` must agree (`CHANNEL_READERS`, `readLabelRow`'s switch): a `LoadableChannelType` union with `satisfies Record<…>` on both.
  - From project review before the PR to `develop` (2026-12-14)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
