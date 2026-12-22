---
id: T-064
status: planned
repo: server
backlog: [B004]
pr:
---
# T-064: Keep Stop All on screen on a phone in landscape

## Context

On a phone in landscape the mobile remote clips Stop All, partly or wholly, and nothing on the page scrolls. The kill switch must always be reachable.

### B004

- **B004** · P1 · **On a phone in landscape, the mobile remote cuts off Stop All** (regression issue 40; Jeff, 2026-12-16: Backlog). `.mobile-remote-view` (`views/MobileRemoteView.vue`) is `height: 100dvh` with `overflow: hidden`, so its 448 px of content is clipped to the screen and nothing scrolls. Stop All sits at y 363–413: at 844×390 and 915×412 only its top edge shows, and at 750×342 it is off-screen; a real browser's toolbar makes it worse. Portrait is fine. `mobile-remote.md`'s edge case ("Rotate device … layout stays full-screen and usable") fails until this is fixed. Pre-existing (the sizing dates from 2026-05-31). Found in emulation; a real phone's check is on the RC.2 sign-off walk (case M5).
  - From 1.3.0-RC.2 release regression (2026-12-16)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
