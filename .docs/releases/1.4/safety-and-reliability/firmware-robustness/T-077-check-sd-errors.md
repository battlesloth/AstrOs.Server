---
id: T-077
status: planned
repo: esp
backlog: [B367, B359]
pr:
---
# T-077: Check SD card errors so a failed write or read can't pass as success

## Context

A short SD write still logs "Saved", and a failed read can drop config entries silently, or leave the Maestro module's old state behind a line that reads like a successful load. The triage pairs these two: B359's worst part is the failed read. B359's other Maestro hygiene points came with it; the seam session may split them off.

### B367

- **B367** · P1 · **SD save and read don't check their errors.** `saveFileSd` ignores `fwrite`/`fclose`, and `readFileSd` never checks `ferror`. A short write still logs "Saved"; a read error can truncate a config so its last entries silently vanish.
  - From T-010 / T-011 reviews (2026-11-22), all pre-existing except where noted

### B359

- **B359** · P2 · **`MaestroModule` hygiene** (all pre-existing, found by T-002 review 2026-09-06; mutex leak and half-built-object items fixed in T-003): `LoadConfig` ignores `loadMaestroServos`'s return and copies the parsed file over entries 0..maxId only, so entries above the file's highest id (and every entry when the file is missing/unparseable) keep stale state on reload (fix belongs with T-003's lock — clearing opens a window against the timer); `QueueCommand` lacks the `loading` gate `SetServoPosition` has. Since T-015 `QueueCommand` ignores a disabled channel, so a channel no config has set is ignored rather than treated as GPIO (`SetServoPosition` still moves a disabled channel, by design: Jeff, 2026-12-11), and a failed SD read matters more: it keeps the old `enabled` values, so a sync that re-enabled a channel but whose read failed keeps ignoring scripts for it, with `is disabled` warnings and a `release times` line that reads like a successful load (fix: check `loadMaestroServos`' return in `LoadConfig` and log it); removing a whole module from the config destroys it without sending offs, so a servo energized at that moment stays powered (deleting and re-adding a module does this, because the server's `idx` is autoincrement) — T-010's reload release only covers modules that stay (found 2026-11-23, PR #66 review; Jeff: an edge case with no real use, not scheduled); the hard-coded `24`s (now more, `Panic` adds five) want one named channel-count constant; `UpdateConfig` still spins unbounded on the send mutex (T-003 bounded the command paths only — switch it to `takeSendMutex()` and decide what a dropped config update should do).
  - From AstrOs.ESP backlog

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
