---
order: 1
---
# Safety and reliability

The droid has to stop when told, keep its link to the controllers, and refuse anything it can't play safely. This initiative holds the P1s from the 2026-12-20 backlog triage that no other 1.4 initiative covers, with the P2s that fit beside them, from both repos.

Scope:

- Server, Vue and firmware. A firmware story says `repo: esp`. A story that changes the protocol says `repo: both`, since its contract is pinned in both repos' `.docs/protocol.md` before either side is built.
- The epics don't depend on each other, so each can have its own seam session, or a few can share one.
- Backups holds T-020, which is written and ready. Fixes holds two bugs whose fix is already known.

For the seam sessions:

- Three stories change the protocol: an ack for Panic Stop and answers for direct commands (serial-link-recovery), and a length or checksum on a deploy (firmware-robustness). Design them together, so the protocol changes once.
- What the server shows when a controller doesn't confirm a Panic Stop.
- Whether a script that needs repair is refused at the animation queue, or warned about on the remote's config pages (run-guards).
- Whether free-text values refuse the firmware's separators, or protocol § C defines an escape (script-command-safety).

<!-- overview:start -->
**0 of 26 stories done**

| Epic | Done | Open |
|---|---|---|
| [Serial link recovery](serial-link-recovery/README.md) | 0 | 6 |
| [Stop All on the mobile remote](mobile-stop-all/README.md) | 0 | 3 |
| [Run guards](run-guards/README.md) | 0 | 2 |
| [Script command safety](script-command-safety/README.md) | 0 | 5 |
| [Survive server restarts](survive-server-restarts/README.md) | 0 | 2 |
| [Firmware robustness](firmware-robustness/README.md) | 0 | 5 |
| [Backups](backups/README.md) | 0 | 1 |
| [Fixes](fixes/README.md) | 0 | 2 |
<!-- overview:end -->
