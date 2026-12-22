---
order: 3
---
# Every controller or none

An upload, a run or a config sync has to reach every controller it needs, or say which one it missed, and Run must never play one controller's new copy against another's old one. A sequence that crosses controllers, played half new and half old, can damage the droid.

From `PLAN.md` § 1.4.0, moved here (T-054):

- **Every controller or none: deployment across controllers** (Jeff, 2026-12-02: "keep all of it for 1.4. this needs more thought"). Safety links cross controllers: core fires the saber launcher, dome opens the pie panel. Needs design (a seam session) before tasks.
  - **A location with no controller.** Leaning: refuse the upload (Jeff, 2026-12-02). `createScriptUpload` leaves out a location whose controller address is `''`, so its converted events are never sent, while the Scripts page shows "Script upload started!" and the Test modal shows "Not Assigned" and enables Run once the others ack. A controller can be unassigned after the script was built (its modules stay). Jeff: the core controller fires the saber launcher and the dome controller opens the pie panel, so dropping one location's events is the pie-panel hazard across controllers. Fix as its own task: append a code to T-026's `ScriptUploadProblem` (append-only) naming the location, refuse before anything is posted, and add its toast (e.g. "Script not uploaded: Dome has events but no controller. Assign one on the Modules page"). Only a location holding real (non-buffer) events counts: a location with a controller and no events still gets its empty script.
  - **A partial deployment lets Run play mismatched copies.** If one controller doesn't ack an upload (offline, timeout, a NAK), the others hold the new script and it keeps its old copy. The Scripts page's Run (`AstrosScriptRow` emits `run`, `ScriptsView.runScript`) isn't gated on the row's deployment status, so it can fire the new core sequence (saber launch) against the dome's old one (pie panel timing). The Test modal already keeps Run disabled until every assigned location acks (T-002, T-010). Options: gate Run on every assigned location being `UPLOADED` for the current upload, or confirm first; the status badges' type quirk (`TransmissionStatus` stored as `UploadStatus`, above) needs care.

The badges' type quirk that the second bullet mentions is B167 in `.docs/BACKLOG.md`.

Also in this initiative: the Test modal's completion check (a failed upload can enable Run), run results that never reach the browser, and config sync's missing per-controller result.

For the seam session:

- A location with no controller: refuse the upload (Jeff's leaning, 2026-12-02), with a new `ScriptUploadProblem` code and its toast.
- A partial deployment: gate Run on every assigned location being `UPLOADED` for the current upload, or confirm first.
- How run results and config sync results reach the browser: both need a WebSocket message.

<!-- overview:start -->
**0 of 5 stories done**

| Epic | Done | Open |
|---|---|---|
| [Deploy to every controller or none](deployment/README.md) | 0 | 5 |
<!-- overview:end -->
