---
id: T-073
status: planned
repo: server
backlog: [B031]
pr:
---
# T-073: Recover when a page's code is gone after a server upgrade

## Context

After an upgrade replaces the web files, a tab left open asks for code that is no longer there, and the click does nothing. Phones restore their tabs, so this hits after every upgrade, on every lazy route.

### B031

- **B031** · P2 · **A route whose chunk fails to load does nothing** (pre-existing). The router has no `onError` and the app no `vite:preloadError` listener. After a server upgrade replaces the dist, a tab left open (a phone restores its tabs) asks for a chunk that's gone: nginx answers `index.html`, the import rejects, and the click is lost (console only, "Failed to fetch dynamically imported module"). It hits every lazy route: the drawer links, and T-045's Mobile view and Desktop view buttons. Fix in one place: `router.onError` reloads to the target on a chunk-load error (once per target), and shows a toast for any other.
  - From T-045's pre-push review (2026-12-16)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
