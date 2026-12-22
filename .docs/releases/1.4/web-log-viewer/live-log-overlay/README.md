---
order: 3
---
# Live log overlay

A page overlay that shows live server, controller and browser logs. No backlog item belongs here yet. The seam session decides how the server streams its log, how controllers forward theirs (padawan logs cross ESP-NOW, so with a rate limit), and whether the browser's console stays local or goes to the server.

<!-- overview:start -->
**0 of 4 done**

| Story | Title | Status | Repo | PR |
|---|---|---|---|---|
| [T-098](T-098-log-overlay.md) | Show live logs in a page overlay | planned | server |  |
| [T-099](T-099-stream-server-log.md) | Stream the server's live log to the page | planned | server |  |
| [T-100](T-100-forward-controller-logs.md) | Forward controller logs to the server | planned | both |  |
| [T-101](T-101-capture-browser-console.md) | Capture the browser's console for the overlay | planned | server |  |
<!-- overview:end -->
