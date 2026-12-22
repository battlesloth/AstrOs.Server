---
order: 6
---
# Firmware robustness

The firmware rejects input it can't parse or that arrived cut off, survives a failing SD card without a reboot loop or silent data loss, and never drives an output to its active level on a config reload.

<!-- overview:start -->
**0 of 5 done**

| Story | Title | Status | Repo | PR |
|---|---|---|---|---|
| [T-075](T-075-reject-unparseable-serial-line.md) | Reject a serial line the master can't parse instead of aborting | planned | esp |  |
| [T-076](T-076-refuse-cut-off-deploy.md) | Refuse a script or config deploy that was cut off | planned | both |  |
| [T-077](T-077-check-sd-errors.md) | Check SD card errors so a failed write or read can't pass as success | planned | esp |  |
| [T-078](T-078-boot-without-sd.md) | Boot without scripts when the SD card won't mount | planned | esp |  |
| [T-079](T-079-reload-default-high-off.md) | Don't drive a reloaded Default High output to its active level | planned | esp |  |
<!-- overview:end -->
