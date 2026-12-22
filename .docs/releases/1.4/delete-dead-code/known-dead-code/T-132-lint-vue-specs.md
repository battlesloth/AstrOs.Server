---
id: T-132
status: planned
repo: server
backlog: [B171]
pr:
---
# T-132: Lint the Vue spec files or drop the dead lint block

## Context

Vue's ESLint config ignores every spec file, so "lint clean" never covers them, and the config's vitest-plugin block is dead.

### B171

- **B171** · P3 · `astros_vue/eslint.config.ts` globally ignores `**/*.spec.*`, so "lint clean" never covers spec files and the vitest-plugin block in the same config is dead — either lint specs or drop the dead block
  - From T-002 diagnosis (2026-09-04, scripter Test button)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
