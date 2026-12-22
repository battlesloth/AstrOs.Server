---
id: T-139
status: planned
repo: server
backlog: [B324]
pr:
---
# T-139: Work out a firmware downgrade in one place

## Context

The Firmware page works out whether a flash is a downgrade in four places.

### B324

- **B324** · P3 · **Downgrade is computed in four places** (`stores/firmware.ts:183`, `AstrosFirmwareConfirmModal.vue:54`, `AstrosFirmwareVersionDelta.vue:24`, `selectModePillKind.ts:25`). Add one `isNewerVersion` helper (NaN → false) beside `isSameVersion`.
  - From T-043 review (2026-12-14)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
