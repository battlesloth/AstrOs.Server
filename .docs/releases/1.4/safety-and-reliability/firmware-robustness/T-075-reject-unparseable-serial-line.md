---
id: T-075
status: planned
repo: esp
backlog: [B001]
pr:
---
# T-075: Reject a serial line the master can't parse instead of aborting

## Context

One stray byte in front of a message restarts the master, because its parser calls `stoi` on the first field with C++ exceptions off. It should reject the line and carry on.

### B001

- **B001** · P1 · **The master aborts on a serial line it can't parse** (for AstrOs.ESP). `validateSerialMsg` calls `stoi` on the first field of any line with three header parts, and C++ exceptions are off, so one stray byte in front of a message restarts the master (reproduced on a laptop with the 1.3.0 parser). Reject the line instead. Empty lines from the server are normal since T-048; say so in both copies of `.docs/protocol.md`.
  - From T-048 (2026-12-18)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
