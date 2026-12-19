# T-048: Clear stray bytes off the serial line before the first message

<!-- File: .docs/tasks/completed/T-048-serial-line-resync.md. Branch: feature/T-048-serial-line-resync.
     PR title: "T-048: Clear stray bytes off the serial line before the first message". For 1.3.1. -->

## Context

Reported by Jeff, 2026-12-18, from the real droid (server 1.3.0 on a Raspberry Pi, master on the Pi's UART, `/dev/ttyAMA0`): after a full power off and on, the first script or playlist doesn't play. Everything after it does.

**Known:**

- In the part of the droid's log we have, only three runs timed out. Each was the first run after a server start (2026-11-09 11:41:25 and 11:43:18, 2026-12-18 16:28:21), from 20 seconds to over 4 minutes after it, and the next run was answered. A fourth start (2026-12-18 15:11:54) had its first run answered, 37 minutes later; it isn't known whether something else was sent first. The November runs predate 1.3.0.
- The server sends nothing when it opens the port, so the first user action is the first line the master receives.
- The master (`astrosRxTask`, AstrOs.ESP `src/main.cpp`) collects bytes until a `\n`. Bytes that arrive before the first message stay in its buffer and end up in front of it.
- The 1.3.0 parser, run on a laptop with such a line, aborts: `stoi` throws on the stray bytes and exceptions are off. After a lone `\n` it rejects the stray line, and then accepts the message.

**Not proven:** that stray bytes reach the master on the droid. Jeff's call (2026-12-18): make the change and test it on the droid, since it does no harm if the cause is something else.

## Contract (pinned — do not change)

- **The message format** (`.docs/protocol.md`): `[type][RS][validator][RS][msg-id][GS][payload]\n`. A message's own bytes don't change; the extra `\n` is an empty line before it, which released masters reject with two log lines (the empty line and "Invalid message") and no reply.
- **Message content and timeouts:** `MessageGenerator`, `MessageHelper.MessageTimeouts`, and what a timeout tells the page.
- **The firmware upload's pacing:** chunks sent less than 1 s apart get no extra byte and no extra log line on the master. (Amended 2026-12-18, Jeff: it said chunks never do. One sent after a pause of 1 s or more, such as a resend after a missed reply, gets the `\n`; the master rejects the empty line before any upload code.)

## Task

1. **`astros_api/src/serial/line_resync.ts`**: a small class that decides whether a message needs a `\n` in front. It does when nothing has been written yet, or when the line has been quiet for `LINE_RESYNC_IDLE_MS` (1000) or longer. Pure logic: the caller passes the time.
2. **`api_server.ts`**: the one place that writes to the port (`SEND_SERIAL_MESSAGE`) uses it. It passes `performance.now()`, not `Date.now()`: a Pi has no clock of its own, and its time jumps after a boot.
3. **Timeout log** (`serial_message_service.ts`): `Timeout for message` prints `controllerStatus: {}` whatever happened, because a `Map` doesn't serialize. List each controller's address and whether it answered, so the droid's log says which boards stayed silent. Also warn on a `RUN_SCRIPT_NAK` (added after the pre-push review): a refused run counts as answered and otherwise leaves nothing in the log, so it would look like one that played.
4. **QA plan**: `.docs/qa/serial-cold-start.md`.

## Acceptance criteria

- [x] With stray bytes on the line, the first message after a boot reaches the simulated master intact (PTY integration test that fails without the change).
- [x] The first message, and any message after 1 s or more of quiet, is preceded by one `\n`; messages closer together are not.
- [x] The timeout log names the controllers that answered and those that didn't. (For script runs and script deploys. A refused config sync still shows `false`, next to an `Unhandled DEPLOY_CONFIG_NAK` warning; the scripter's channel Test is never answered, so it always shows `false`: Backlog, "Direct commands: false timeout ERROR".)
- [x] The existing firmware-flash integration tests pass unchanged.
- [x] Mutations, each failing a test: no `\n` on the first message, none after a quiet spell, and one on every message.
- [ ] Human-gated: after a full power cycle of the real droid, the first script plays. (Open at close-out, 2026-12-18: under Next in `PLAN.md`.)

## Out of scope

- The master aborting on a line it can't parse: an AstrOs.ESP task (Backlog until it has one). That fix alone wouldn't play the first script, since the message would still be glued to the stray bytes.
- Retrying a run that timed out, or telling the page about it.
- Reopening the serial port after it closes.
- The smoke test's own port write (`astros_smoke_test/src/core/transport.ts`): Backlog.

## Verification

- `cd astros_api && npm run test -- --run` green, `npm run build` and `npm run prettier:check` clean.
- The mutations in the acceptance list.
- Droid: QA case 1 of `serial-cold-start.md`.

## Failure-mode inventory

| Condition | Response |
|---|---|
| Stray bytes before the first message | The `\n` ends them as a line of their own; the master rejects it and reads the message. (Noise that happens to hold exactly two RS bytes, 0x1E, makes the master abort and restart, where today it only loses the message; very unlikely, and gone with the AstrOs.ESP fix) |
| Stray bytes that hold a `\n` themselves | Same: what is left after it is ended by ours |
| No stray bytes | The master gets an empty line: two log entries, no reply |
| Stray bytes during a busy spell (under 1 s between messages) | Not covered, as today: that message is lost, the master aborts and restarts, and so are any sent until it is back |
| The write fails | As today: the message is lost, and the port stays closed until the server restarts (Backlog: "The API never reopens a closed serial port") |
| Master restarts while the server runs | Its buffer starts empty; nothing needed |
| The Pi's clock jumps | No effect: `performance.now()` only moves forward |
| Server restarts | New instance, so its first message gets a `\n` |
| Server killed partway through writing a script deploy | The master may accept the cut-off script once its line is ended. Not new: today the next message ends it instead. Backlog |

## Implementation checklist

- [x] Failing tests: the class, the timeout log, the PTY integration test with a clean-line control
- [x] `LineResync`, its use at the one port write, the timeout log
- [x] Mutations (the three listed, plus the port write not using it, the time never updating, and at the port write: a new instance per message, a constant clock, the wall clock)
- [x] QA plan `serial-cold-start.md`
- [x] Per-commit review: nothing Critical; two Important (no test at the port write, the QA guide misreading Test-button timeouts) and the Minors fixed
- [x] Five-agent pre-push review: nothing Critical, no bug in the change. Fixed: the QA guide read log lines that are never written, the timeout log had no test from a real ACK or NAK, and wording
- [ ] QA cases 1–3 on the real droid (open at close-out; under Next in `PLAN.md`)
