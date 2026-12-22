---
order: 4
---
# Script command safety

Nothing a user or a client saves or sends can corrupt a command on the wire or abort a controller. The server refuses bad values at save and before sending, and the firmware drops a field it can't parse instead of rebooting. A script stops when one of its commands is lost.

<!-- overview:start -->
**0 of 5 done**

| Story | Title | Status | Repo | PR |
|---|---|---|---|---|
| [T-069](T-069-refuse-separator-values.md) | Refuse point values that would break the command format | planned | server |  |
| [T-070](T-070-check-point-events-at-save.md) | Refuse a point event with a bad sub-type or a negative time at save | planned | server |  |
| [T-071](T-071-check-servo-test-values.md) | Check servo test values before sending them to the master | planned | server |  |
| [T-072](T-072-strtol-command-fields.md) | Stop a non-numeric command field from rebooting a controller | planned | esp |  |
| [T-151](T-151-stop-script-on-lost-command.md) | Stop a script when one of its commands can't be queued | planned | esp |  |
<!-- overview:end -->
