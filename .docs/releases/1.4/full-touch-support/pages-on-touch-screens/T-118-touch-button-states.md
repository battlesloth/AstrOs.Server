---
id: T-118
status: planned
repo: server
backlog: [B072]
pr:
---
# T-118: Show button press and hover states correctly on touch

## Context

The stylesheet's `!important` button overrides hide DaisyUI's press feedback, and a tapped button stays dark blue on a touch screen, because its hover style isn't limited to devices that can hover.

### B072

- **B072** · P3 · **`styles.css`'s `!important` primary overrides still fight DaisyUI.** Since `a1c352b6` the `.btn-primary` override skips disabled buttons, but on enabled ones it still hides DaisyUI's `:active` press feedback, and its `:hover` isn't inside `@media (hover: hover)`, so a tapped button stays dark blue on a touch screen. The focus ring uses winter's `--color-primary`, not `#2a5a97`. `.bg-primary` has the same `!important` pattern (on nothing that can be disabled today). Fix: set the brand blue as the theme's `--color-primary` (a DaisyUI theme override) and drop the `!important` rules.
  - From T-036's QA walk (2026-12-13)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
