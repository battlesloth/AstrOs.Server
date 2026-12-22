---
id: T-078
status: planned
repo: esp
backlog: [B346]
pr:
---
# T-078: Boot without scripts when the SD card won't mount

## Context

A failed SD mount aborts the boot, so a missing or failing card reboot-loops the board, where it should boot without scripts and say why.

Triaged P2; the T-053 review argued P1 (kill-switch latency / boot loop). Jeff decides at the seam session.

### B346

- **B346** · P2 · **A failed SD mount aborts the boot instead of degrading** (v1.3.0-RC.1 regression issue 1, in AstrOs.Server's local `.data/regression-1.3.0-RC.1/ISSUES.md`; Jeff, 2026-12-14: Backlog). Once, on 1.3.0-dev.201, the padawan's first boot after a USB-CDC reset failed to mount the SD (`sdmmc_io_reset: unexpected return: 0x102`). `ESP_ERROR_CHECK` in `init()` (`main.cpp`) aborted and rebooted, and the second boot mounted fine. A missing or failing card means a reboot loop rather than a board that boots without scripts and says why.
  - From AstrOs.ESP backlog

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
