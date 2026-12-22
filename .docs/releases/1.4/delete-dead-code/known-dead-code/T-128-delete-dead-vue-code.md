---
id: T-128
status: planned
repo: server
backlog: [B053, B096, B135, B257]
pr:
---
# T-128: Delete the Vue code nothing uses

## Context

Four small pieces of dead Vue code: scripter metadata nobody reads, a warning in a branch that can't run, a dialog prop no caller passes, and a store action that posts to a route the API doesn't serve.

### B053

- **B053** · P3 · **Metadata nobody reads:** the scripter's `script.needsRepair` stays `true` after Apply and Save (the API ignores it on save); `setChannelAvailability`'s return (T-035's Contract; the item "An ok lane whose channel isn't listed is only a `console.warn`" would read it).
  - From project review before the PR to `develop` (2026-12-14)

### B096

- **B096** · P3 · **`removeEventBox` warns only where it can't happen (pre-existing).** Its `console.warn` sits in a branch `splice` never reaches; an unknown id returns silently.
  - From T-029 pre-push review (2026-12-07)

### B135

- **B135** · P3 · **The servo dialog's `maxTime` prop limits Single only;** Random uses 600. No caller passes it, so drop it or feed it to both.
  - From T-022 reviews and QA walk (2026-12-03 to 04)

### B257

- **B257** · P3 · **`saveScripts()` in `astros_vue/src/stores/scripts.ts` posts to `/api/scripts/all`, which the API serves only as `GET` (found while writing T-011).** Nothing calls it; remove it (or give it a route if a bulk save is ever wanted). A 2026-10-29 sweep of every Vue `apiService` call against the registered routes found no other mismatch besides Copy.
  - From T-007 (2026-10-27)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
