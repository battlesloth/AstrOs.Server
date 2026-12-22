---
id: T-081
status: planned
repo: server
backlog: [B312]
pr:
---
# T-081: Make the scripter's channel Test move a Maestro channel

## Context

The scripter's channel Test sends Maestro channel -1, so it has never moved a Maestro channel since dialog Test shipped, and the page can't see the failure. The fix is known.

### B312

- **B312** · P1 · **The scripter's channel Test never moves a Maestro channel.** The servo dialog builds its event with `channel: -1` ("set when persisting the event to the DB", `AstrosServoEventModal.vue`; the digital dialog, `AstrosGpioEventModal.vue`, does the same), and only a script save fills it in (`script_repository.ts`, `e.channel = c.channelNumber`). `convertCommand`'s Maestro case passes the event through, so `/directcommand` answers 200 and the master logs `MaestroModule: Invalid channel -1 on module 1`. Since dialog Test shipped (`90c90680`, 2026-02-01); the same in 1.0.2 and 1.3.0. ESP GPIO channels work: that case looks the number up from `channelId`.
  - From T-040 QA walk (2026-12-14)
  - The fix: in `convertCommand`'s Maestro case, look the channel number up from `cmd.channelId` in the loaded module's channels, as the GPIO case does, and refuse a missing, disabled or negative channel (with a 4xx) instead of sending it. `script_converter.test.ts` "should create Maestro command" pins the pass-through (`channel: 5` with an unrelated `channelId`) and changes with it.
  - The smoke test builds its own Maestro strings, so the RC.1 regression's direct commands never took this path. The UI also can't see a failed command: the API has no `RUN_COMMAND_ACK`/`NAK` case (RC.1 regression issue 3).

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
