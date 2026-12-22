---
order: 1
---
# Logs you can trust

Every error line carries its error, a crash leaves its reason in the log file, and expected events don't log as errors, so the log viewer has something worth showing. The firmware's false ERROR and per-command INFO lines are here too.

<!-- overview:start -->
**0 of 12 done**

| Story | Title | Status | Repo | PR |
|---|---|---|---|---|
| [T-082](T-082-error-lines-carry-error.md) | Make every error log line carry its error | planned | server |  |
| [T-083](T-083-one-log-writer.md) | Give the log file a single writer | planned | server |  |
| [T-084](T-084-log-crash-reason.md) | Write a crash's reason to the log file | planned | server |  |
| [T-085](T-085-log-final-handler-errors.md) | Log the errors the app's final handler answers | planned | server |  |
| [T-086](T-086-missing-record-404.md) | Answer a missing record with 404, not a 500 and an error stack | planned | server |  |
| [T-087](T-087-expected-misses-below-error.md) | Log expected misses and refusals below ERROR | planned | server |  |
| [T-088](T-088-request-log-reasons.md) | Make the request log say why a request was refused | planned | server |  |
| [T-089](T-089-queue-and-upload-log-lines.md) | Log the queue's drops and the uploaded script's id | planned | server |  |
| [T-090](T-090-log-failed-flash-rows.md) | Log each failed controller's reason in a firmware update | planned | server |  |
| [T-091](T-091-servo-test-log-noise.md) | Stop servo tests flooding the server and master logs | planned | both |  |
| [T-092](T-092-tests-out-of-real-logs.md) | Keep API test runs out of the real log directory | planned | server |  |
| [T-093](T-093-firmware-info-off-hot-paths.md) | Take per-command INFO lines off the firmware's frequent paths | planned | esp |  |
<!-- overview:end -->
