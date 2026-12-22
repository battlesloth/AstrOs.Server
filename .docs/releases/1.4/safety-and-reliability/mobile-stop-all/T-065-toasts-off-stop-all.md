---
id: T-065
status: planned
repo: server
backlog: [B041]
pr:
---
# T-065: Keep toasts off the mobile remote's Stop All

## Context

The toast stack sits over the mobile remote's full-width Stop All, so a hold on it can land on a toast, and identical toasts stack up. A failed press puts one there for 3 s.

### B041

- **B041** · P1 · **Toasts cover the mobile remote's Stop All** (pre-existing; Jeff, 2026-12-15: Backlog). The global toast stack (`AstrosToastContainer`, `toast-center` at the bottom) sits over `/mobile`'s full-width **Stop All**, so a hold on it lands on a toast; only the ✕ dismisses one. Any failed press does it for 3 s, and identical toasts stack (no de-duplication). T-041 keeps its refusal warnings to 3 s there for this reason. Options: toasts at the top on `/mobile`; restart the timer of an identical toast instead of adding a copy (`useToast`, every page); or touches through a toast to what's under it (but a tap to dismiss would then press a remote button).
  - From T-041's pre-push review (2026-12-15)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
