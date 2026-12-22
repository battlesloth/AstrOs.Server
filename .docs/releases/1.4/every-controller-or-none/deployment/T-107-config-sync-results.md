---
id: T-107
status: planned
repo: server
backlog: [B282]
pr:
---
# T-107: Show each controller's config sync result

## Context

Sync toasts "queued" on the HTTP reply alone. No controller's ACK, NAK or timeout reaches the browser, so a sync that missed a controller looks like it worked.

### B282

- **B282** · P2 · **Config sync shows no per-controller result.** The Sync button toasts "Controllers sync queued!" on the HTTP reply alone. Each controller's `DEPLOY_CONFIG_ACK`, NAK or timeout never reaches the browser: `handleConfigSync` only stores the fingerprint, and `DEPLOY_CONFIG_NAK` has no handling. T-014 reports only its gate skips, in the reply. A WebSocket config-sync result message with a Vue handler would close the rest.
  - From per-channel servo release design (2026-11-22)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
