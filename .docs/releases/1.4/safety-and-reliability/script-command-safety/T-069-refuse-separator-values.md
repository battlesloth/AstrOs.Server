---
id: T-069
status: planned
repo: server
backlog: [B252]
pr:
---
# T-069: Refuse point values that would break the command format

## Context

The firmware splits a script on `;` and its fields on `|`, and nothing stops a free-text value from containing them. Such a value cuts a command short, or runs its tail as a separate command.

### B252

- **B252** · P1 · **Free-text point values can corrupt the command (T-026 pre-push review).** The firmware splits a script on `;` and fields on `|`, and neither the modals nor the converter check for them: a generic-serial value or I2C message `a|b` sends only `a`, and `x;5|0|3|1` runs its tail as a separate GPIO command. Also sent as garbage with no problem recorded: an HCR event with no commands (`>`), an unknown HCR command (`<>`), and an undefined value or message (the text `undefined`). Refuse as `SCRIPT_EVENT_INVALID` and validate in the modals, or define an escape in protocol § C.
  - From T-007 (2026-10-27)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
