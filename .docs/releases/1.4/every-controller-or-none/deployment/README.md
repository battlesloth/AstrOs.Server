---
order: 1
---
# Deploy to every controller or none

An upload, a run or a config sync reaches every controller it needs or says which it missed, and Run never plays one controller's new copy against another's old one.

<!-- overview:start -->
**0 of 5 done**

| Story | Title | Status | Repo | PR |
|---|---|---|---|---|
| [T-103](T-103-refuse-upload-without-controller.md) | Refuse an upload when a location with events has no controller | planned | server |  |
| [T-104](T-104-run-only-when-all-uploaded.md) | Keep Run off until every controller holds the script | planned | server |  |
| [T-105](T-105-test-modal-failed-upload.md) | Keep the Test modal's Run off after a failed upload | planned | server |  |
| [T-106](T-106-report-run-results.md) | Report each controller's script run result | planned | server |  |
| [T-107](T-107-config-sync-results.md) | Show each controller's config sync result | planned | server |  |
<!-- overview:end -->
