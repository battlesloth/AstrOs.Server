---
id: T-080
status: planned
repo: server
backlog: [B180]
pr:
---
# T-080: Fix the compose file's serial device path

## Context

The deployment compose file lost the leading slash of its serial device path, and Docker expects an absolute host path, so a Pi deployed from it likely fails to start. Check it on the bench, then fix it.

### B180

- **B180** · P1 · `deployment/docker-compose.yml` `devices` entry reads `'dev/ttyAMA0:/dev/ttyS0'` — leading slash dropped in 5919d972 ("update deploy"); Docker expects an absolute host device path, so a Pi deployed from this file likely fails to start. Verify on the bench and fix (quick-tier, but needs its own branch — not doc-only)
  - From 2026-09-06 release prep (PR #124)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
