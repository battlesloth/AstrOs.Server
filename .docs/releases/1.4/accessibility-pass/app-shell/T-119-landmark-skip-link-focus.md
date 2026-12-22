---
id: T-119
status: planned
repo: server
backlog: [B030, B035]
pr:
---
# T-119: Add the main landmark, a skip link and focus on page change

## Context

The app has no `<main>` landmark or skip link, the home page has no `<h1>`, and no page change moves focus, so after a link or a button focus stays on `<body>`. B030's two other gaps (the Modules page's section headers and the modals' close buttons) came with it.

### B030

- **B030** · P2 · **Keyboard and landmark gaps found by the regression** (regression issue 11; same decision, for the a11y pass):
  - From 1.3.0-RC.1 release regression (2026-12-14)
  - The Modules page's Body/Core/Dome headers (`role="button"`) aren't focusable or keyboard-operable.
  - Modals have duplicate "Cancel" buttons and unnamed "×" close buttons.
  - The app has no `<main>` landmark and no skip link (CLAUDE.md's a11y rules ask for both).
  - The home page has no `<h1>`.

### B035

- **B035** · P2 · **No page change moves focus** (PR #173's review; for the a11y pass). After Mobile view, Desktop view, a drawer link or Logout, focus stays on `<body>` where the clicked button was. Move it to the new page's `<h1>` or `<main>` on each route change, with the `<main>` landmark and skip link above. With the same pass: with enlarged text the mobile remote's grid and Stop All may not fit a short phone (unmeasured), since nothing on `/mobile` scrolls.
  - From T-045's pre-push review (2026-12-16)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
