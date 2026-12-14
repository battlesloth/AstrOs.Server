# QA: Scripts page

**Preconditions:** the API and Vue dev server running against a copy of the dev
database (never the bench's own); logged in; the Scripts page (`/scripts`)
open with the browser console and the API log visible. At least one saved
script with two or more channels and several events (e.g. "Servo Test"), and
the `sqlite3` CLI pointed at the database copy (`$DB` below).

## Copy

1. **Copy succeeds.** On the row for a script with events, click **Copy**.
   Expected: the green toast "Script copied successfully!"; a new row
   `<name> (Copy)` appears without a page reload. Its status column has a
   gray badge per location (Body, Core, …) whose tooltip reads "Not
   uploaded", even when the original was uploaded, and its Playlists column
   shows a faded 0. The API log has `POST /scripts/copy 200` and no
   `GET /api/scripts/copy` 404 line; no console errors.
2. **The copy's contents.** Open the `(Copy)` row in the scripter. Expected:
   the same channels as the original, each with the same events at the same
   times and with the same settings, and the same script length on the
   timeline.
3. **Stored event count.** Note both ids (from the scripter URL) and run
   `sqlite3 $DB "SELECT script_id, count(*) FROM script_events WHERE script_id IN ('<original id>', '<copy id>') GROUP BY script_id"`.
   Expected: two rows with equal counts.
4. **Copies are independent.** In the copy, move one event and **Save**; reopen
   the original. Expected: the original's event is where it was.
5. **Copy of a copy.** Click **Copy** on the `(Copy)` row. Expected: a row
   `<name> (Copy) (Copy)` appears, and it opens with the same events.
6. **After a reload.** Refresh the page. Expected: every copy made above is
   still listed.

## Negative / edge

7. **Read-only mode.** Load the Scripts page against the healthy server
   first. Then stop the API, restart it in read-only mode (scenario 1 of
   `system-readonly-mode.md`), and click **Copy** on any row **without
   reloading the page**. Scenario 1 serves an empty fallback database with no
   tables, so a reloaded page has no rows to copy (and you cannot log in
   again). Copy is a plain button that read-only mode does not disable, so the
   click reaches the API. Expected: the yellow read-only toast and the red
   "Error copying script. Check logs." toast; the API answers `503` (devtools
   Network tab); no new row appears, and none appears after a refresh once the
   API is restarted normally on the database copy.
8. **An id that does not exist.** In the devtools console, run
   `fetch('/api/scripts/copy', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + localStorage.jwt_token }, body: JSON.stringify({ id: 'sNoSuchId' }) }).then((r) => console.log(r.status))`.
   Expected: `500`; the API log has `copyScript: copy failed` with
   `scriptId` `sNoSuchId`; a refresh shows no new row. (An unknown id answers
   500, not 404; see T-011 Out of scope.)
   **Known gap (Backlog):** a script deleted in another tab can still be
   copied. Delete only disables a script, so Copy on its stale row succeeds
   and brings the content back as a live `<name> (Copy)` row. Record it; do
   not fail T-011 on it.
9. **Copy during a firmware flash** (only if a flash is being run anyway, per
   `firmware-ota-flash.md`). Click **Copy** while a flash is in progress.
   Expected: the API answers `423`, the copy-error toast appears, and no row is
   added.

## Layout

The list area below the orange title bar is the page's only scroller: the
navbar and the title bar never move, and the window itself never scrolls.
The Playlists page uses the same layout; run cases 10–15 there too, except
that its table fits at any desktop width (no horizontal scrollbar in case
10) and its rows have no status badges (skip case 13).

10. **Narrow window.** Load the page in a window about 800 px wide, with
    enough scripts to run past the bottom of the window. The table needs
    about 930 px (890 px plus padding), more with a long list's scrollbar.
    A window under 768 px gets the mobile view when the page loads or you
    navigate to it; resizing an open page below 768 px does not switch it.
    Expected: the horizontal scrollbar is at the bottom edge of the window
    without scrolling down first, and the vertical scrollbar at its right
    edge. Scrolling sideways moves only the table, and the window itself
    scrolls neither sideways nor down.
11. **Wide window.** At 1024 px and wider: no horizontal scrollbar, and the
    table sits centered as before. A list longer than the window scrolls
    under the fixed title bar, with the mouse wheel anywhere in the list
    area, the margins beside the table included.
12. **Pinned table header.** Scroll a long list down. Expected: the blue
    column header row stays at the top of the list area, and rows (their
    status badges included) pass underneath it, not over it. Scrolled
    sideways in a narrow window, the header moves with its columns.
13. **Tooltips.** Hover a first-row status badge, then scroll down and hover
    a badge on the row just below the pinned header. Expected: each tooltip
    bubble shows in full, over the header, not hidden behind it or cut off.
    (Its small arrow can tuck under the header when the badge is right
    against it; that is expected.)
14. **Keyboard focus is never hidden.** With a long list, click in the
    filter box and press Tab until focus has gone past the bottom of the list
    area and the list has scrolled down several rows, so rows now sit under
    the pinned header. (Use Tab, not a click: clicking a row button would run
    it, and Safari does not focus buttons on click.) Then press Shift+Tab
    repeatedly. Expected: the list scrolls as needed and every
    focused button (with its focus ring) stays fully visible below the
    header, never behind it.
15. **Read-only mode layout.** In read-only mode (case 7's setup), hover the
    disabled New button. Expected: its tooltip appears, and the window does
    not scroll sideways or show a second vertical scrollbar. The tooltip may
    be cut off at the window's right edge, as it always has been.

## Refused upload (T-026)

A script plays whole or not at all. If even one point event can't be
converted, or a channel needs repair (since T-037), the upload answers
`422 { message: 'script_not_converted', problems }` and nothing is posted, so
the controllers keep their stored copy. Random spans are still skipped and
reported instead (`random-span-events.md` case 15). Case 20 runs on § Channels
that need repair (T-037)'s preconditions, below.

**Preconditions:** the bench, and the copy of the dev database that
`random-span-events.md` works on (`$DB` is its `database.sqlite3`). Run the
built API against it: `cd astros_api && npm run build &&
DATABASE_PATH=<the copy's directory> npm run start` (`start:tsx` can't load the
serial worker, and without the override the API reads another database, so
every `sqlite3` step does nothing). Use a script with a GPIO **point** event
(not a span) on core and a Maestro servo **point** event on body: the kinds the
converter refuses when the point's channel is disabled
(`SCRIPT_CHANNEL_UNAVAILABLE`) or its position isn't a number
(`SCRIPT_EVENT_INVALID`). An event may not sit inside a span on its lane.
`random-span-events.md` case 8's `T-008 QA` fits once you add a Maestro point
at 15.0 s on its Maestro channel and save (after the Maestro span's 14.0 s
end); any script with both kinds of point and no repair badge works
(regression 1.3.0-RC.1: a regression database need not hold `T-008 QA`).
Below, `QA gpio` stands for the GPIO point's channel name (Modules page), and
N for the number of point events the script has on that channel: each one
counts in the channel toast, spans don't. N is 1 for `T-008 QA`:
`sqlite3 $DB "SELECT count(*) FROM script_events e JOIN script_channels c ON c.id = e.script_channel_id JOIN gpio_channels g ON g.id = c.module_channel_id WHERE e.script_id = '<script id>' AND g.name = 'QA gpio' AND e.end_time IS NULL"`.
Upload it once and **Run** it
from its row, and note how it plays. On the master's ESP console, the upload
logged `Saved /sdcard/scripts/<script id>`. Note the Maestro point's id and
position (any one, if the query lists several):
`sqlite3 $DB "SELECT id, json_extract(data, '$.position') FROM script_events WHERE script_id = '<script id>' AND module_sub_type = 104 AND end_time IS NULL"`.

16. **A disabled channel refuses the upload.** Disable the GPIO point's channel:
    `sqlite3 $DB "UPDATE gpio_channels SET enabled = 0 WHERE name = 'QA gpio'"`.
    Upload the script from its row. Expected:
    - one red toast for 10 s: "Script not uploaded: N event(s) use a channel
      that is disabled or can't be found. Check the Modules page" (N from the
      preconditions);
    - no green "Script upload started!", no "Error requesting upload", and the
      row's status badges don't change;
    - in the Network tab, `422` with `"message":"script_not_converted"` and N
      `SCRIPT_CHANNEL_UNAVAILABLE` problems, each naming one point's `eventId`,
      and no `skipped`;
    - in the API log, the converter's `can't convert event … GPIO channel <n> (…)
      is disabled` warn for each point and its `can't be fully converted (N
      problem(s))` line. A GPIO span on the same channel (`T-008 QA` has
      `qa-t008-gpio-span`) also logs its `skipping random span <span id> …`
      warn; the refused reply still has no `skipped`;
    - no new `Saved /sdcard/scripts/<script id>` on any ESP console: nothing
      was sent. (The API log can't show this: the `DEPLOY_SCRIPT` payload is
      logged at debug, which never reaches the log.)

    Without reloading the page, **Run** the script from its row: the
    controllers play the copy from the preconditions, GPIO point included.
    Before T-026 they were sent an empty script, so Run played nothing. (Since
    T-038 a reload badges the script, whose channel is disabled, and greys its
    Run out: case 25.)
17. **An incomplete event refuses the upload.** Re-enable the channel and clear
    the Maestro point's position:
    `sqlite3 $DB "UPDATE gpio_channels SET enabled = 1 WHERE name = 'QA gpio'; UPDATE script_events SET data = json_set(data, '$.position', NULL) WHERE id = '<Maestro point id>'"`.
    Upload. Expected: one red toast, "Script not uploaded: 1 event(s) are
    incomplete. Open the script to fix them", and a `SCRIPT_EVENT_INVALID`
    problem in the reply. The log warn says `position null is not a number`.
    Before T-026 the point was sent as a no-op and the rest played.
18. **Both groups.** Disable `QA gpio` again, keeping the cleared position, and
    upload. Expected: two red toasts, the channel one counting N and the event
    one counting 1.
19. **Restored.** Re-enable `QA gpio`, then set the position back:
    `sqlite3 $DB "UPDATE gpio_channels SET enabled = 1 WHERE name = 'QA gpio'; UPDATE script_events SET data = json_set(data, '$.position', <noted position>) WHERE id = '<Maestro point id>'"`.
    Upload. Expected: the green toast and the usual `200` with `skipped`, and
    `Saved /sdcard/scripts/<script id>` on the ESP consoles; **Run** plays the
    whole script.
20. **A deleted channel asks for repair (T-037).** A module deleted on the
    Modules page takes its channel rows with it, so the upload loads the lane
    as missing, as the scripter does.
    1. Point the `Channel 7` lane at a channel that doesn't exist, as a
       deleted module leaves it:
       ```
       sqlite3 $DB "UPDATE script_channels SET module_channel_id = 'qa-gone' WHERE id = '<lane id>'"
       ```
    2. Upload `T-024 QA` from its row.
    3. **Pass:** one red toast for 10 s, "Script not uploaded: 1 channel(s)
       were deleted or changed type. Open the script to fix it", and no other
       toast.
    4. **Pass:** in the Network tab, `422` with
       `"message":"script_not_converted"` and one
       `SCRIPT_CHANNEL_NEEDS_REPAIR` problem: `eventId` is `null` and
       `scriptChannelId` is the lane's id.
    5. **Pass:** in the API log, the load's `readScriptChannels: channel row
       gone or type unknown; loaded as missing` warn, then `can't convert
       channel <lane id> in script <script id>: MaestroChannel qa-gone is
       missing: open the script to repair it` and `can't be fully converted
       (1 problem(s))`, and no `Exception converting script`.
       (`UartRepository.readMaestroChannel` also logs the missing row at
       error: PLAN.md Backlog.)
    6. **Pass:** body's ESP console logs no new
       `Saved /sdcard/scripts/<script id>`.
    7. **Fail:** "it couldn't be prepared. Check the server log" and one
       `SCRIPT_CONVERSION_FAILED`, as before T-037.
    8. Put the lane back:
       ```
       sqlite3 $DB "UPDATE script_channels SET module_channel_id = '<Channel 7 id>' WHERE id = '<lane id>'"
       ```
21. **Another failure keeps the generic error.** With the Scripts page already
    open (each page change checks the session with the API), stop the API and
    upload.
    Expected: only "Error requesting upload. Check logs.", and none of the
    "Script not uploaded" toasts. Start it again on the same copy before case
    22, appending to its log:
    `cd astros_api && DATABASE_PATH=/tmp/astros-t037 npm run start 2>&1 | tee -a /tmp/astros-t037/api.log`.

## Channels that need repair (T-037)

Since T-037 the upload loads a script as the scripter does. A channel
deleted, or switched between servo and digital, since the script was saved
refuses it as one `SCRIPT_CHANNEL_NEEDS_REPAIR` per channel, whatever the
channel holds: opening the script fixes it (`scripter-repair-wizard.md`). A
point on a disabled Maestro channel refuses it as a disabled GPIO channel's
does: since AstrOs.ESP T-015 the firmware ignores moves on that channel, so
the script would play without them.

**Preconditions** (case 20 too):
- The bench, with body's controller on AstrOs.ESP v1.3.0, or a build of its
  `develop` with T-015.
- A fresh copy of the QA database. It must hold `T-024 QA` (the dev database
  doesn't), and it is migrated to `m012` when the API starts:
  ```
  mkdir -p /tmp/astros-t037
  cp /tmp/astros-t015/database.sqlite3 /tmp/astros-t037/
  DB=/tmp/astros-t037/database.sqlite3
  ```
- Run the **built** API on it:
  `cd astros_api && npm run build && DATABASE_PATH=/tmp/astros-t037 npm run start 2>&1 | tee /tmp/astros-t037/api.log`.
  Read the log with `jq -rR 'fromjson? | .msg' /tmp/astros-t037/api.log`.
- Note `T-024 QA`'s id, its `Channel 7` lane (a body Maestro servo channel
  that no other QA script uses) and that lane's channel, then the lane's one
  point (at 16.0 s):
  `sqlite3 $DB "SELECT s.id, sc.id, sc.module_channel_id FROM script_channels sc JOIN scripts s ON s.id = sc.script_id JOIN maestro_channels mc ON mc.id = sc.module_channel_id WHERE s.name = 'T-024 QA' AND mc.name = 'Channel 7'"`
  and `sqlite3 $DB "SELECT id FROM script_events WHERE script_channel_id = '<lane id>' AND end_time IS NULL"`.
- Upload `T-024 QA` once from the Scripts page: the green toast, and
  `Saved /sdcard/scripts/<script id>` on body's ESP console. That copy is what
  the refused uploads below leave on the controller.

22. **A channel switched to digital asks for repair.**
    1. Switch `Channel 7` to digital, as the Modules page's servo/digital
       setting would:
       ```
       sqlite3 $DB "UPDATE maestro_channels SET is_servo = 0 WHERE id = '<Channel 7 id>'"
       ```
    2. Upload `T-024 QA` from its row.
    3. **Pass:** case 20's red toast, and no other toast.
    4. **Pass:** in the Network tab, case 20's `422`: one
       `SCRIPT_CHANNEL_NEEDS_REPAIR` problem with the lane's id.
    5. **Pass:** in the API log, the converter's warn ends
       `MaestroChannel <Channel 7 id> is typeChanged: open the script to
       repair it`. Body's ESP console logs no new
       `Saved /sdcard/scripts/<script id>`.
    6. **Fail:** the upload goes out, sending the lane's servo moves to what
       is now a digital output, as before T-037.
    7. Switch it back:
       ```
       sqlite3 $DB "UPDATE maestro_channels SET is_servo = 1 WHERE id = '<Channel 7 id>'"
       ```
23. **A point on a disabled Maestro channel refuses the upload.** A disabled
    channel is fixed on the Modules page, not in the scripter, so this is the
    channel toast, not the repair one.
    1. Disable `Channel 7`:
       ```
       sqlite3 $DB "UPDATE maestro_channels SET enabled = 0 WHERE id = '<Channel 7 id>'"
       ```
    2. Upload `T-024 QA` from its row.
    3. **Pass:** one red toast for 10 s, "Script not uploaded: 1 event(s)
       use a channel that is disabled or can't be found. Check the Modules
       page", and no repair toast.
    4. **Pass:** in the Network tab, `422` with one
       `SCRIPT_CHANNEL_UNAVAILABLE` problem naming the point's `eventId` and
       the lane, and no `skipped`.
    5. **Pass:** in the API log, `can't convert event <point id> … Maestro
       channel 7 (<Channel 7 id>) is disabled`. The lane's three spans also
       log `skipping random span` warns (spans on a disabled channel are
       skipped as before), but the refused reply reports none. Body's ESP
       console logs no new `Saved /sdcard/scripts/<script id>`.
    6. **Fail:** the upload goes out. Before T-037 it did, and since
       AstrOs.ESP T-015 body played it without the point's move (once the
       disabled channel was synced to it).
    7. Re-enable it:
       ```
       sqlite3 $DB "UPDATE maestro_channels SET enabled = 1 WHERE id = '<Channel 7 id>'"
       ```
24. **Restored.** `Channel 7` and its lane are as in the preconditions.
    1. Upload `T-024 QA` from its row.
    2. **Pass:** the green toast.
    3. **Pass:** body's ESP console logs `Saved /sdcard/scripts/<script id>`.
    4. **Run** it from its row.
    5. **Pass:** body's console logs `Events loaded: 23`, and its `Loaded:`
       line holds the `Channel 7` point as `1|…|1|7|<position>|0|0` (Maestro
       module 1, channel 7), right after the 14.0 s span's `6|…|1|7|…`. The
       lane's spans log `Random span started: Maestro 1 ch 7 servo` at 10.0 s
       and 14.0 s. Point moves aren't logged (since AstrOs.ESP T-011), so the
       console can't show the point itself play. (It runs for 600 s; the
       walk needn't wait for the end.)

## Scripts that need repair (T-038)

Since T-038 the Scripts page flags each script that the scripter's repair
wizard would open for: one with a channel that is disabled, deleted, or
switched between servo and digital. The flag is an amber `Needs repair` badge
after the script's name. Its Run is disabled, since Run plays the
controllers' stored copy. Upload stays: T-037 refuses, or warns about, what
can't play. The API works the flag out on every list load, so reload the page
after a change made in `sqlite3`.

**Preconditions:**
- As § Channels that need repair (T-037), on a fresh copy of the QA
  database, with `Channel 7`'s id and `T-024 QA`'s id noted:
  ```
  mkdir -p /tmp/astros-t038
  cp /tmp/astros-t015/database.sqlite3 /tmp/astros-t038/
  DB=/tmp/astros-t038/database.sqlite3
  ```
  Run the **built** API on it:
  `cd astros_api && npm run build && DATABASE_PATH=/tmp/astros-t038 npm run start 2>&1 | tee /tmp/astros-t038/api.log`.
- The bench, for case 26's upload and Run.
- `T-004 QA` already shows the badge on this database: its `CH 1 Relay` lane
  was saved as a servo channel, and the channel is digital.

25. **A disabled channel flags the script.**
    1. Disable `Channel 7`:
       ```
       sqlite3 $DB "UPDATE maestro_channels SET enabled = 0 WHERE id = '<Channel 7 id>'"
       ```
    2. Reload the Scripts page.
    3. **Pass:** `T-024 QA`'s name is followed by an amber `Needs repair`
       badge with a warning icon. Hovering the badge shows "Open the script to
       fix its channels".
    4. **Pass:** no other row has the badge but `T-004 QA`'s.
    5. **Pass:** `T-024 QA`'s Run is greyed out, and clicking it does
       nothing. Hovering it shows the same hint as a tooltip. Its Upload,
       Copy and Delete look as on the other rows.
    6. Upload `T-024 QA` from its row.
    7. **Pass:** case 23's red toast ("… use a channel that is disabled or
       can't be found. Check the Modules page"), and no green toast.
    8. Copy `T-024 QA`.
    9. **Pass:** `T-024 QA (Copy)` has the badge too, since it holds the same
       channels. Delete the copy.
    10. **Fail:** no badge, an enabled Run, or a badge on a script whose
        channels are all fine.
    11. Re-enable `Channel 7` and reload the page:
        ```
        sqlite3 $DB "UPDATE maestro_channels SET enabled = 1 WHERE id = '<Channel 7 id>'"
        ```
    12. **Pass:** `T-024 QA` has no badge, and its Run is enabled.
26. **The badge leads to the wizard; once repaired, Run works.** This removes
    `T-024 QA`'s `Channel 7` lane from this copy of the database, so it comes
    after case 25.
    1. Switch `Channel 7` to digital, then reload the Scripts page:
       ```
       sqlite3 $DB "UPDATE maestro_channels SET is_servo = 0 WHERE id = '<Channel 7 id>'"
       ```
    2. **Pass:** `T-024 QA` has the badge again: a type change flags it too.
    3. Click the badge.
    4. **Pass:** the scripter opens on the repair wizard, `1 of 1`, headed
       `Channel 7 · body · Maestro ch 7`, with the blue `Type changed` badge
       (as in `scripter-repair-wizard.md` case 4).
    5. Press **Remove channel**, then **Apply**, then Save.
    6. Go back to the Scripts page.
    7. **Pass:** `T-024 QA` has no badge, and its Run is enabled.
    8. Upload `T-024 QA` from its row.
    9. **Pass:** the green toast, and `Saved /sdcard/scripts/<script id>` on
       body's ESP console.
    10. Run it from its row.
    11. **Pass:** body's console logs `Events loaded:`, and no
        `Random span started: Maestro 1 ch 7` line at 10.0 s or 14.0 s.
    12. **Fail:** the badge stays after the save, or Run stays disabled.
    13. Switch `Channel 7` back to servo:
        ```
        sqlite3 $DB "UPDATE maestro_channels SET is_servo = 1 WHERE id = '<Channel 7 id>'"
        ```

## Refused upload: covered by tests (T-026, T-037)

- Each problem code from each converter site: a GPIO channel not found or
  disabled, no UART module (generic serial, HCR, Kangaroo, Maestro), no I2C
  module, and a script channel whose module is gone while its channel row is
  still there (a hand edit), even with no events
  (`SCRIPT_CHANNEL_UNAVAILABLE`); a Maestro position that isn't a finite
  number, a Maestro channel below 0 (channel 0 converts), a UART or I2C
  sub-type or module type with no case, and a stored event of module type
  `none` (`SCRIPT_EVENT_INVALID`); a
  read failure of each repository call, a module with no location id, and an
  unexpected throw, which keeps the problems before it
  (`SCRIPT_CONVERSION_FAILED`). Every problem in a script is listed. A refused
  script returns no commands for any location and reports no skipped spans.
  The list resets between conversions, and one already read doesn't change.
  A missing UART or I2C module is reported before a Maestro point's channel
  or position and before an I2C point's sub-type. The warn lines name the event and the detail, and the refusal
  logs one summary line (`script_converter.test.ts`). Through the real
  repository: a point on a disabled GPIO channel, and a point whose module was
  deleted (`SCRIPT_CHANNEL_NEEDS_REPAIR`) (`script_converter.integration.test.ts`).
- T-037: a missing and a type-changed channel each give one channel-level
  `SCRIPT_CHANNEL_NEEDS_REPAIR`, with points, with only a span (no skip
  logged) and with no events, and convert none of their events; a missing
  channel whose module is gone gives that one problem, not
  `SCRIPT_CHANNEL_UNAVAILABLE` too, for a Maestro, generic serial, HCR,
  Kangaroo or I2C lane; two such channels are two problems; a state the
  converter doesn't know refuses too; the rest of the script still converts,
  so its other problems are listed too; the warn line names the channel and
  its state. A point on a disabled Maestro channel, servo or digital, is
  `SCRIPT_CHANNEL_UNAVAILABLE` ahead of its own payload checks, one per
  point; a disabled channel with no events, or only spans, uploads
  (`script_converter.test.ts`). Through the real repository: a deleted
  Maestro module, a channel of a type the server doesn't load, a Maestro
  channel switched to digital, and a point on a disabled Maestro channel
  (`script_converter.integration.test.ts`). The route's `422` for a channel
  whose row is gone, after the load's missing-row warn
  (`api_server.script_upload.test.ts`). The repair error, with its count,
  alone and beside the other groups on the Scripts page
  (`ScriptsView.upload.spec.ts`), and alone in the Test modal
  (`AstrosScriptTestModal.spec.ts`); every code but
  `SCRIPT_CONVERSION_FAILED` gets one error, not the server-log one
  (`ScriptsView.upload.spec.ts`).
- The route answers `422` with the problems and posts nothing to the serial
  worker. T-010's reply is unchanged for a script that converts
  (`api_server.script_upload.test.ts`).
- The store returns the refusal's problems and skips entries that aren't
  objects. Another status, another message, a missing or non-array list, an
  empty body or a network error give an empty list
  (`scripts.spec.ts`). The Scripts page shows one error per group with a count
  above 0, the server-log one once and for unknown codes too, and the generic
  error for any other failure. A refusal leaves the row's status alone; a
  started upload marks it uploading (`ScriptsView.upload.spec.ts`). The Test modal
  shows Failed, disables Run and shows the refusal error, and no error toast
  for any other failure (`AstrosScriptTestModal.spec.ts`). Vue's
  `ScriptUploadProblem` and refusal message match the API's
  (`scriptUploadProblem.spec.ts`).

## Needs repair: covered by tests (T-038)

- `needsRepair` from the list, from both single-script loads and from
  `getScriptIdsNeedingRepair`. In the list, a disabled Maestro or GPIO
  channel, a type change, a gone row and a channel of a type the server
  doesn't load each flag only their script, and a deleted module flags every
  script on it. The scripter's load flags each of those five kinds of
  channel, and the strict `getScript` the four it loads (it throws for a gone
  row). All-ok and
  channel-less scripts aren't flagged, and the flag clears once the channel
  is fixed. A save's `needsRepair` isn't stored. A copy keeps its source's
  flag. An id list (or an empty one, which runs no query) narrows the
  question, a script's channels are read only until one is broken, and a
  deleted script is never named. A channel read that fails other than for a
  missing row fails the list, and its log names the script and the channel
  (`script_repository.needs_repair.test.ts`). The track picker's list carries
  the flag (`scripts_controller.test.ts`).
- The row's badge, its `title`, Run disabled with the hint as its `title` and
  tooltip, and Upload, Copy and Delete unchanged; the badge opens the script
  (`AstrosScriptRow.spec.ts`).
