---
id: T-060
status: planned
repo: server
backlog: [B107]
pr:
---
# T-060: Latch Panic Stop only once it can reach the controllers

## Context

Panic Stop sets the panic latch and tells every client the droid is stopped before it loads the locations it needs to send the stop. If that load fails, every screen shows the droid panicked while the controllers keep running. It is the safety path.

### B107

- **B107** · P2 · **`/panicStop` latches panic before it can fail.** `api_server.ts` `panicStop` calls `animationQueue.panicStop()`, which sets the latch and broadcasts `inPanicStop: true`, then awaits `loadLocations()`. If that throws, `withSerialGuard` answers 500 but `PANIC_STOP` never reaches the serial worker: every client shows the droid panicked while the ESPs keep running, and the Screen's T-006 button reads "Clear Panic", which looks like success. Fix: load the locations first (or undo the latch on failure) and log a failed panic. Raise with Jeff: it's the safety path.
  - From T-031 reviews (2026-12-05)
  - Also logged as B012
  - B012: in `STARTUP_OPEN_FAILED` read-only mode, `loadLocations()` throws on the empty fallback database, so Panic Stop reaches no controller and answers 500 (1.3.0-RC.1 regression issue 18). Pre-existing since `4eea155f` (2026-04-25).
  - B012's fix, if ever wanted: fall back to the master's sentinel address plus every MAC that sent a POLL_ACK this session. Jeff, 2026-12-14, on that mode alone: likely never ("No one should be running scripts when they update the server").

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
