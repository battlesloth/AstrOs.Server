---
id: T-079
status: planned
repo: esp
backlog: [B356]
pr:
---
# T-079: Don't drive a reloaded Default High output to its active level

## Context

A reload that turns an energized servo into a disabled Default High output sends it target 0, which is that output's active level, and it holds there.

### B356

- **B356** · P1 · **A reload sends target 0 to a servo it makes a disabled Default High output** (T-015 pre-push review, 2026-12-11; the mirror of T-015's amendment). A servo energized at a reload whose new config makes it a disabled output gets T-010's reload off, target 0: low, which on a Default High output is its active level, and it holds. Needs one save that turns an energized servo into a Default High output and disables it. Fix: in `PlanReload`, send such a bit to the drive-off (its off level, no pre-position frame) instead of `release`.
  - From AstrOs.ESP backlog

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
