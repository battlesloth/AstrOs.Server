---
id: T-093
status: planned
repo: esp
backlog: [B369, B370]
pr:
---
# T-093: Take per-command INFO lines off the firmware's frequent paths

## Context

The firmware still logs INFO lines per command and per server message on frequent paths, and nothing in CI keeps new ones out.

### B369

- **B369** · P3 · **No CI guard keeps per-command INFO lines out of the hot path.** T-011's acceptance grep could become a `pr-validation.yml` step.
  - From T-010 / T-011 reviews (2026-11-22), all pre-existing except where noted

### B370

- **B370** · P3 · **INFO lines left on frequent paths:**
  - From T-010 / T-011 reviews (2026-11-22), all pre-existing except where noted
  - `NONE command queued, assume buffer?` (per NONE command)
  - `AstrOs RX: Read N bytes` (per server message)
  - `i2cQueueTask` silently drops a `message_id` other than 0 or 1.

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
