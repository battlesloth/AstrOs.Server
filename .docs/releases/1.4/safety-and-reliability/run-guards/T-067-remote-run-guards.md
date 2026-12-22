---
id: T-067
status: planned
repo: server
backlog: [B042]
pr:
---
# T-067: Block remote runs during a firmware flash and in read-only mode

## Context

`GET /remotecontrol` runs scripts and playlists but is behind neither the flash lock nor the read-only gate, so the remote can dispatch to a master in the middle of an OTA flash. The bench walk did exactly that.

### B042

- **B042** · P1 · **The remote runs scripts during a firmware flash** (pre-existing). `write_guard.ts` answers 423 `flashJobActive` to every run path but `GET /remotecontrol`, which isn't in `BLOCKED_GET_PATHS` (the read-only item below has the same cause). On the walk, remote runs of `RC reg spans core` and `Seq AB` answered `200` and dispatched to the master while it streamed the padawan's OTA (2026-12-16 03:19 UTC); the flash still landed. Add `/remotecontrol` to the guard, for both gates.
  - From T-041's bench walk (2026-12-15)
  - Also logged as B212
  - B212: the read-only gate misses it too. `BLOCKED_GET_PATHS` blocks `/scripts/run` and `/playlists/run` but not `GET /remotecontrol`, which calls the same `runScript`/`runPlaylist`, so in read-only mode the remote can still dispatch.

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
