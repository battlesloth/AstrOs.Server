---
id: T-063
status: planned
repo: esp
backlog: [B364]
pr:
---
# T-063: Stop the master holding each server command for a second

## Context

The master's serial read hands a short command over only after a 1 s timeout. That second is most of Stop All's latency, and every run and deploy waits it too.

Triaged P2; the T-053 review argued P1 (kill-switch latency / boot loop). Jeff decides at the seam session.

### B364

- **B364** · P2 · **The master holds every server command for 1 s.**
  - From AstrOs.ESP backlog
  - Cause: `astrosRxTask` calls `uart_read_bytes(ASTRO_PORT, data, RX_BUF_SIZE = 1024, 1000 ms)` (`src/main.cpp` ~line 1158). ESP-IDF returns only when it has all 1024 bytes or one receive waits the full timeout, so a short command is handed over 1 s after its last byte.
  - Measured 2026-11-22: HTTP panic → master 1.09 s, then → padawan +9 ms; deploy and run ~1.2 s. Commands sent within the same second arrive in one read.
  - This is most of the kill switch's latency: the panic handler itself takes ~10 ms.
  - Fix candidates: a short timeout (e.g. 20 ms), or the UART event queue / pattern detect on the command terminator. Keep the 8 KB command-buffer assembly, which already joins partial reads.
  - Re-measure QA `maestro-servo-release.md` case 7 after.
  - Found 2026-11-22 (T-009 bench).
  - Cross-repo: measured 2026-09-07 — ~1.0 s (±30 ms) between an HTTP call and the master receiving it, for `scripts/run` and `panicStop` alike. The 2026-09 note blamed the server's serial pipeline. The 2026-11-22 bench found the master's own serial read holds each command 1 s (Backlog above), which covers all but ~0.1 s of it, so it is firmware. AstrOs.Server's `.docs/BACKLOG.md` ("Serial link and controller commands") holds the server-side serial findings from the 2026-08-06 bench log (B151, for one). Wire-format changes, if any come out of that, pin their contract in both repos first.

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
