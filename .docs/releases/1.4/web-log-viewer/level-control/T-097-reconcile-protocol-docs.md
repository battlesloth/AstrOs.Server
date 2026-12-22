---
id: T-097
status: planned
repo: both
backlog: [B219]
pr:
---
# T-097: Reconcile the two protocol.md copies

## Context

The two repos' `.docs/protocol.md` copies have drifted in their OTA sections. The set-level command will add to both, so they should agree first.

### B219

- **B219** · P2 · **`.docs/protocol.md` copies have drifted between repos.** The OTA sections differ: master self-flash `FW_PROGRESS` rows on the Server side, `OTA_FLASH_RESULT` on the ESP side. § C was added identically to both on 2026-10-22, but the rest needs reconciling to one text.
  - From random span events design (2026-10-22)
  - Also logged as B363
  - 2026-12-22 (T-056/T-057): the lines that cited server specs (:12, and the server's :245/:247/:303) now match in both repos. The OTA sections still differ. Consider a CI diff of the two copies, or one canonical copy.

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
