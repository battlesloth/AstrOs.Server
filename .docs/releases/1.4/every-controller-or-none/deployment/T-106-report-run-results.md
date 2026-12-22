---
id: T-106
status: planned
repo: server
backlog: [B162]
pr:
---
# T-106: Report each controller's script run result

## Context

Run-script acks and NAKs reach the main thread and vanish, and the Test modal closes whatever the run returns, so a run that failed on a controller shows nothing.

### B162

- **B162** · P2 · `SCRIPT_RUN` worker envelopes have no `handleSerialWorkerMessage` case — run-script ack/nak responses are produced and routed by the worker but silently vanish on the main thread; audit whether clients should see them, then consider an error-logging `default:` for that switch (safe only once SCRIPT_RUN has a case)
  - From T-001 pre-push review (2026-08-16)
  - Also logged as B172
  - B172: `AstrosScriptTestModal.runClicked` closes the modal whatever `runScript` returns, so a failed run shows nothing; since T-040 only a firmware refusal warns. Check `result.success` and toast on failure.

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
