---
order: 2
---
# Web log viewer

Jeff's goal (2026-12-20): change log levels on the ESP and the server on the fly, and view live ESP, server and Vue logs in a page overlay.

The logs have to be worth reading first. Today a failed query logs no error, a crash leaves no reason in the log file, no debug line reaches the log, and expected events (an unknown login name, a missing channel) log as errors that bury the real ones. The logs-you-can-trust epic fixes that, and it can start before the viewer's design is settled.

Scope:

- Server, Vue and firmware.
- level-control and live-log-overlay hold stubs for the parts design §6 names. Their seam session writes the real stories.

For the seam session:

- Server streaming: how the server's live log reaches the page.
- ESP log forwarding: padawan logs cross ESP-NOW, so forwarding them needs a rate limit.
- Vue console capture: it stays local to each browser unless it is sent to the server.
- The server's level API, and the ESP's set-level command.
- Who may read the logs: today the WebSocket sends status to clients that never logged in (secure-log-access).

<!-- overview:start -->
**0 of 21 stories done**

| Epic | Done | Open |
|---|---|---|
| [Logs you can trust](logs-you-can-trust/README.md) | 0 | 12 |
| [Log level control](level-control/README.md) | 0 | 4 |
| [Live log overlay](live-log-overlay/README.md) | 0 | 4 |
| [Secure log access](secure-log-access/README.md) | 0 | 1 |
<!-- overview:end -->
