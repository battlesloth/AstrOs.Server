---
order: 1
---
# Serial link recovery

When the serial port, the serial worker or the master's read loop lets a command down, the server notices, recovers and says so, and every answer a controller sends is handled. Today a dropped USB link leaves the API deaf until it restarts, a crashed worker still reports success, Panic Stop can report a stop that never left the server, and several acks and NAKs go nowhere.

<!-- overview:start -->
**0 of 6 done**

| Story | Title | Status | Repo | PR |
|---|---|---|---|---|
| [T-058](T-058-reopen-serial-port.md) | Reopen the serial port when the device comes back | planned | server |  |
| [T-059](T-059-notice-crashed-serial-worker.md) | Notice a crashed serial worker instead of reporting success | planned | server |  |
| [T-060](T-060-panic-stop-before-latch.md) | Latch Panic Stop only once it can reach the controllers | planned | server |  |
| [T-061](T-061-handle-command-answers.md) | Handle the acks and NAKs the API ignores | planned | both |  |
| [T-062](T-062-panic-stop-ack.md) | Confirm that Panic Stop reached each controller | planned | both |  |
| [T-063](T-063-master-serial-read-latency.md) | Stop the master holding each server command for a second | planned | esp |  |
<!-- overview:end -->
