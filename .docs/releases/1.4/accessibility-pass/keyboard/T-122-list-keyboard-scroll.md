---
id: T-122
status: planned
repo: server
backlog: [B006, B271]
pr:
---
# T-122: Make the Scripts and Playlists lists work from the keyboard

## Context

The lists scroll in their own area, so PageDown does nothing until focus is inside one, going Back resets the list to the top, and a partly visible button's focus ring can sit under the scrollbar.

### B006

- **B006** · P3 · **Scripts page: a partly visible focused button keeps its focus ring under the scrollbar** (regression issue 41; Jeff, 2026-12-16: Backlog; for the a11y pass). At 800×700 with real scrollbars, Tab to the first row's Copy (x 753–791 while the list's visible area ends at 785): the list doesn't scroll sideways for a partly visible button, so the ring's right edge sits under the vertical scrollbar. From the next Tab on the list scrolls. `scripts-page.md` case 14 exercises only the pinned header, so it still passes.
  - From 1.3.0-RC.2 release regression (2026-12-16)

### B271

- **B271** · P3 · **Scripts and Playlists list scroll trade-offs (T-011 layout review, 2026-11-21).** Since the list scrolls in its own area: (1) PageDown or Space on a freshly loaded page does nothing until focus is inside the list (the window scrolled before). Option: make the scroll area a focusable region (`tabindex="0"`, `role="region"`, an i18n `aria-label`). (2) Going Back from the scripter or playlist editor resets the list to the top (native scroll restoration covered the window, not an inner scroller). Option: save `scrollTop` in `onBeforeRouteLeave` and restore it after the list loads.
  - From T-007 (2026-10-27)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
