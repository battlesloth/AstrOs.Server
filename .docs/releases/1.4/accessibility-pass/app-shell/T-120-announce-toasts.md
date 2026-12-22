---
id: T-120
status: planned
repo: server
backlog: [B150]
pr:
---
# T-120: Announce toasts to screen readers

## Context

Toasts weren't announced, because the toast container had no `aria-live`. Possibly fixed already (toast container has aria-live since aacd24d9); verify at the seam session.

### B150

- **B150** · P2 · **The toast container has no `aria-live`**, so screen readers don't announce toasts. Pre-existing; for the a11y pass.
  - From T-015 pre-commit and pre-push reviews (2026-12-01)
  - Also logged as B156
  - B156 names the component, `AstrosToastContainer`, and the Sync warnings among the toasts it doesn't announce.

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
