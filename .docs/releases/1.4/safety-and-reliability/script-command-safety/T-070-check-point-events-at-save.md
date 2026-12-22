---
id: T-070
status: planned
repo: server
backlog: [B061, B116]
pr:
---
# T-070: Refuse a point event with a bad sub-type or a negative time at save

## Context

The API stores point events unchecked. A point event with sub-type 0 (only a raw PUT makes one today) makes its script unopenable, even by the repair wizard, and Single mode saves a negative time. Both are checks at save.

### B061

- **B061** · P2 · **A point event saved with sub-type 0 makes its script unopenable** (T-034's pre-push review). `saveScriptEvent` stores point events unchecked, and the next load's `moduleSubTypeToScriptEventTypes` throws `Unknown moduleSubType: 0`, a 500 from both loads, so not even the repair wizard can open the script. The scripter copies an added event's types from its lane's `moduleChannel`, which for a missing lane is the placeholder (`none`, `none`): only a raw PUT reaches it: since T-036 the scripter builds no timeline, so offers no add, until the wizard has repaired every lane. Fix: refuse (400) at save a point event whose `moduleSubType` has no parser, or that doesn't fit its lane's `moduleChannelType`.
  - From T-034 (2026-12-12)

### B116

- **B116** · P2 · **Single mode saves a negative time without complaint.** Both dialogs check only `> 600`, and the API stores point times unchecked. Pre-existing; T-022's Contract froze Single.
  - From T-022 reviews and QA walk (2026-12-03 to 04)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
