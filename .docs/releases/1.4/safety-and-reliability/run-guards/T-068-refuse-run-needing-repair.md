---
id: T-068
status: planned
repo: server
backlog: [B045]
pr:
---
# T-068: Refuse to run a script that needs repair, from any trigger

## Context

The Scripts page disables Run for a script that needs repair, but the Screen, the mobile remote and playlists still trigger it, and the controllers play their stored copy: servo moves can go to what is now a digital output.

### B045

- **B045** · P1 · **Remote triggers run a script that needs repair.** T-038 disables the Scripts page's Run for a flagged script, but AstrOs.Screen, the mobile remote and a playlist's run still trigger it, and the controllers play their stored copy: a type-changed channel's servo moves go to what is now a digital output, and a disabled Maestro channel's moves are dropped (AstrOs.ESP T-015). Options: refuse at the animation queue (`runScript`, the remote routes) for a script whose `needsRepair` is true, with a log line; or warn on the remote config pages. A refusal at the queue can read each loaded lane's `channelState`, or the script's `needsRepair`; even `scriptChannelState` on a loaded lane is safe now: a missing lane's placeholder is a `MissingChannel`, which reads as missing (Jeff, 2026-12-14; as a plain `BaseChannel` it read as `ok`).
  - From scripter repair wizard's seam session (2026-12-11)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
