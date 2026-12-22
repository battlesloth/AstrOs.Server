---
id: T-140
status: planned
repo: server
backlog: [B196]
pr:
---
# T-140: Give playlist types one traits table

## Context

About seven inline checks and three helpers decide what each playlist type does, so a new type compiles before anyone has decided its traits.

### B196

- **B196** · P3 · `PlaylistType` traits table: `Record<PlaylistType, { shuffle; repeat; delay; interruptible }>` beside each enum (API + Vue) replacing `isRepeatableType`/`hasShuffleDelay`/`isShufflePlaylistType` and ~7 inline `Sequential` checks, so a new member is a compile error until its traits are decided (prerequisite if uninterruptible repeat returns); readonly nested track arrays with an `isNested` type guard so a bug-1 regression is a compile error
  - From T-003 pre-push review (2026-09-28)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
