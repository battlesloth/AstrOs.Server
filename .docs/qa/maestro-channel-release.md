# QA: Maestro channel release time

Each Maestro channel stores `release_ms`, the minimum time (ms) it stays
powered after a move; firmware 1.3.0 releases a servo channel at
max(release time, modeled travel + 10 %). The default, 5000, is the 5 s floor
firmware 1.2.1–1.2.2 uses for every channel (ESP T-005). T-013 stores and
round-trips the value; T-014 sends it as the 8th field of each Maestro
channel entry in the config sync (to firmware 1.3.0+ only, see
`firmware-version-gating.md` cases 9–11). T-015 adds the "Release after (s)"
field to each Maestro servo channel on the Modules page (cases 13–20).

## Preconditions

- Run these from the repo root. Work on a **copy** of the active dev database,
  never the real one or the bench's: `database.sqlite3` in the directory
  `DATABASE_PATH` names in `astros_api/.env` (`.data/database.sqlite3` on the
  dev machine). It must hold at least one Maestro module with a board.
  ```bash
  mkdir -p /tmp/astros-release-qa
  cp .data/database.sqlite3 /tmp/astros-release-qa/
  DB=/tmp/astros-release-qa/database.sqlite3
  ```
- Start the API on the copy, `cd astros_api && npm run build && DATABASE_PATH=/tmp/astros-release-qa npm run start`
  (the environment variable wins over `DATABASE_PATH` in `dist/.env`), and the
  Vue dev server (`cd astros_vue && npm run dev`); log in; open the Modules page
  with the browser console and the API log visible. The API log is JSON lines
  from pino: a `warn` is `"level":40`, and the text is in `"msg"`.
- **Values set by SQL must be whole numbers in range.** A stored value outside
  1000–120000, or not a whole number (SQLite keeps `1500.5` as REAL), is
  refused by every save that sends it back. Since T-015 the Modules page resets
  such a value to 5.0 s when it loads, with a warning (case 19), but the
  console steps below send what `load()` returns. Check that this returns
  nothing:
  `sqlite3 $DB "SELECT id, release_ms FROM maestro_channels WHERE typeof(release_ms) <> 'integer' OR release_ms NOT BETWEEN 1000 AND 120000"`.

The console steps use this setup (paste it first). `channels(c)` is the first
board of the first Maestro module in the body location; change `bodyModule` if
yours is elsewhere:

```js
const h = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + localStorage.jwt_token };
const load = async () => (await fetch('/api/locations/load', { headers: h })).json();
const save = async (c) => {
  const r = await fetch('/api/locations/', { method: 'PUT', headers: h, body: JSON.stringify(c) });
  console.log(r.status, await r.json());
};
const channels = (c) => c.bodyModule.uartModules.find((m) => m.moduleSubType === 104).subModule.boards[0].channels;
```

## Upgrade

1. **Existing channels get 5000.** With the copy at migration 9 or older, start
   the API. Expected: the log has
   `Created pre-migration backup at …database.sqlite3.backup-<last applied>`,
   then `migration "m010_add_maestro_release_ms" was executed successfully`.
   `sqlite3 $DB "SELECT release_ms, count(*) FROM maestro_channels GROUP BY release_ms"`
   gives one row, `5000|<every channel>`.
2. **A second start does nothing.** Restart the API. Expected: no backup line
   and no migration line; no new `backup-` file beside the database.
3. **A fresh install runs it after 9.** Start the API with `DATABASE_PATH` at a new,
   empty folder, and point `$DB` at the `database.sqlite3` it creates there.
   Expected:
   `sqlite3 $DB "SELECT name FROM kysely_migration ORDER BY rowid DESC LIMIT 4"`
   gives `m012_script_channel_labels`, `m011_random_span_speed_range`,
   `m010_add_maestro_release_ms`, then `9_add_script_event_end_time` (m011 and
   m012 came later; regression 1.3.0-RC.1).
   Point `$DB` back at the copy and restart the API on it for the cases below.
4. **The page loads it.** Reload the Modules page. Expected: in the devtools
   Network tab, every Maestro channel in the `locations/load` response has
   `"releaseMs": 5000`.

## Saving

5. **Save unchanged.** Click **Save**. Expected: the "Saving..." dialog closes
   with no error (the page shows no success toast); the SQL in case 1 still
   gives `5000|<every channel>`.
6. **Other edits keep a channel's release time.** In the console,
   `channels(await load())[0].id` gives the channel's id. Run
   `sqlite3 $DB "UPDATE maestro_channels SET release_ms = 15000 WHERE id = '<id>'"`
   and reload the page. On that module's Channel 0, set the type to Servo if it
   isn't already (the position settings are hidden otherwise), change its name
   and home position, and click **Save**. Expected:
   `sqlite3 $DB "SELECT name, home_pos, release_ms FROM maestro_channels WHERE id = '<id>'"`
   shows the new name and home position with `15000`.
7. **A tab from before the field existed.** In the console:
   `const c = await load(); channels(c).forEach((ch) => delete ch.releaseMs); await save(c);`.
   Expected: `200 { message: 'success' }`; `channels(await load()).map((ch) => ch.releaseMs)`
   is all 5000, Channel 0 included (a save without the field stores the
   default); the API log has a warn entry whose `msg` reads
   `UartRepository.upsertMaestroModule: board 0 (<board id>): <n> channel(s) saved without releaseMs; storing 5000`.
8. **Valid bounds.** `const c = await load(); channels(c)[0].releaseMs = 1000; channels(c)[1].releaseMs = 120000; await save(c);`.
   Expected: `200`; channels 0 and 1 read 1000 and 120000.

## Negative / edge

9. **A bad value refuses the whole save.** Mark every location, since any
   location write sets its fingerprint to `outofdate` (and the saves above
   already have): `sqlite3 $DB "UPDATE locations SET config_fingerprint = 'qa-marker'"`.
   Then
   `const c = await load(); channels(c)[0].releaseMs = 20000; channels(c)[1].releaseMs = 999; await save(c);`.
   Expected, with `m = c.bodyModule.uartModules.findIndex((x) => x.moduleSubType === 104)`:
   `400 { message: 'invalid_release_ms', problems: [{ code: 'RELEASE_MS_OUT_OF_RANGE', location: 'body', moduleIndex: m, boardIndex: 0, channelIndex: 1 }] }`;
   the API log has a warn entry whose `msg` is
   `saveLocations: refused: body uartModules[m].boards[0].channels[1] RELEASE_MS_OUT_OF_RANGE`;
   channel 0 is not 20000, and every row of
   `sqlite3 $DB "SELECT name, config_fingerprint FROM locations"` still reads
   `qa-marker` (no location was written).
10. **Each refused form.** Repeat case 9 with `120001` on channel 1. Expected:
    `RELEASE_MS_OUT_OF_RANGE`. Then with `1500.5`, `'5000'` (a string) and
    `null`. Expected: `RELEASE_MS_NOT_INTEGER` each time.
    - **Nothing from the request comes back.**
      `const d = await load(); d.bodyModule.uartModules.find((m) => m.moduleSubType === 104).name = 'x'.repeat(5000); channels(d).forEach((ch) => (ch.releaseMs = 1)); await save(d);`
      (every channel of the board bad; a board has 24). Expected: a `400` whose
      `problems` holds 24 entries of codes and positions only (the reply has no
      run of `x`s, such as `xxxx`, and is a few KB); the API log's warn entry
      lists the first 10, then `… and 14 more`, as one short line.
11. **Sync sends the release time (T-014).** Every controller runs a build
    with ESP T-010 (1.3.0+). With the API stopped, reset every channel (case 8
    left channels 0 and 1 at 1000 and 120000) and set one to 15 s by SQL,
    `sqlite3 $DB "UPDATE maestro_channels SET release_ms = 5000; UPDATE maestro_channels SET release_ms = 15000 WHERE id = '<channel id>'"`,
    then start it, wait until each controller's icon on the Modules page turns
    from grey to yellow (its first poll; the saves above left the config out of
    date. Before that poll, Sync skips the controller as version unknown),
    and click **Sync**. Expected: the success toast; the
    master's serial log shows a `DEPLOY_CONFIG` whose Maestro channel entries
    have 8 fields, ending `:5000`, and that channel's entry ends `:15000`; the
    controller's Maestro servos still respond to the servo test. The 8-field
    form is pinned by `message_generator.test.ts`.
12. **An older build refuses the migrated database.** Stop the API and run
    `sha256sum $DB > /tmp/astros-release-qa.sha256` and `ls /tmp/astros-release-qa`. In a separate worktree,
    build develop from before T-013 merged: `git worktree add /tmp/astros-pre-t013 34e575ba`,
    copy `astros_api/.env` into `/tmp/astros-pre-t013/astros_api/` (it is
    gitignored, and the build copies it into `dist/`), then
    `cd /tmp/astros-pre-t013/astros_api && npm ci && npm run build && DATABASE_PATH=/tmp/astros-release-qa npm run start`.
    Expected: the log has `database has migrations this build does not know: m010_add_maestro_release_ms`;
    the open Modules tab shows the "database version is newer than this server
    supports" notice; after stopping it, `sha256sum -c /tmp/astros-release-qa.sha256`
    passes and `ls /tmp/astros-release-qa` lists the same files as before. Remove the
    worktree (`git worktree remove /tmp/astros-pre-t013`) and restart the
    current build.

## The field (T-015)

Preconditions: T-013 and T-014 on the API, every controller on a build with
ESP T-010 (1.3.0+) for case 14, and the setup above. Each case starts on a
freshly loaded Modules page with the body location's accordion open.

13. **Shown on servo channels only.** On a Maestro channel set to **Servo**,
    expected: a "Release after (s)" field at the end of the Min/Max/Home row
    showing `5.0` (on a narrow screen it may wrap to the next line).
    Hovering over the label or field shows the help text as the browser's
    tooltip, fully on screen. Set the type to **Output**. Expected: the field
    is hidden (the inverted checkbox reads "Default High"). Set it to
    **Disabled**. Expected: no settings at all.
14. **A longer release reaches the controller.** On a servo channel (e.g.
    Right Pan), type `15`, click **Save**, then **Sync**. Expected: no error;
    `sqlite3 $DB "SELECT release_ms FROM maestro_channels WHERE id = '<id>'"`
    is `15000`; the master's `DEPLOY_CONFIG` entry for that channel ends
    `:15000`. Move the channel with the servo test, then leave it. Expected:
    the master logs `Turning off servo <n>` about 15 s after the last move; a
    channel left at 5.0 still turns off about 5 s after its move.
15. **Out of range is refused, and blocks Save.** On a servo channel
    showing `5.0`, type `0.9` and press Tab. Expected: a red outline and
    "Enter a time from 1.0 to 120.0 s." under the field (a screen reader
    announces it). Type `120.1` (passing through `1`, `12` and `120` on the
    way) and press Tab: the same error. Click **Save**. Expected: an alert,
    "Nothing was saved: fix the release times marked in red, then save
    again.", and case 14's query with this channel's id still gives `5000`.
    Close the alert, collapse that location's accordion and click **Save**
    again: the same alert. Close it and reopen the accordion. Switch the
    channel to Output and back to Servo. Expected: `5.0` and no error (not
    even the `120` typed on the way reached the page's data). Type `0.9`,
    press Tab, then type `2.5`. Expected: the error clears as you type. Press
    Tab and **Save**: `2500`.
16. **Hiding the field keeps the value.** Set a channel to `15.0`, switch it to
    **Output**, then back to **Servo**. Expected: the field shows `15.0`.
    Switch to Output, click **Save**, and run case 14's query with this
    channel's id: `15000`. Back on Servo, type `0.9` and press Tab (the error shows), then
    switch to Output and back to Servo. Expected: `15.0` and no error.
17. **A reload shows what was saved.** Type `7.5`, **Save**, reload. Expected:
    `7.5`. Then type `1.25`, **Save**, reload. Expected: `1.3` on screen,
    while the SQL gives `1250` (the field shows one decimal; the stored value
    is the rounded ms). Click into the field, press Tab without typing, and
    **Save**. Expected: the SQL still gives `1250` (an unedited field writes
    nothing).
18. **Keyboard and labels.** Click the "Release after (s)" label. Expected: the
    field takes focus. With a screen reader, the field is read with its label
    and the help text, the help text once.
19. **A stored refused value is reset on load.** With the API running, set
    three values the server refuses, one on a servo channel, one on an Output
    channel, and one on a channel past the board's channel count (lower the
    count first, then save):
    `sqlite3 $DB "UPDATE maestro_channels SET release_ms = 200000 WHERE id = '<servo id>'; UPDATE maestro_channels SET release_ms = 999 WHERE id = '<output id>'; UPDATE maestro_channels SET release_ms = 1500.5 WHERE id = '<hidden id>'"`.
    Reload the page. Expected: one warning per channel, for about 10 s, such
    as "Body Module, <module>, channel <n> (<name>): the stored release time
    wasn't valid, so it's now 5.0 s. Save to keep it."; the servo channel's
    field shows `5.0`. Click **Save**. Expected: no error, and the preconditions'
    check query returns nothing.
20. **A refused save lists each channel.** Set case 9's marker first
    (`sqlite3 $DB "UPDATE locations SET config_fingerprint = 'qa-marker'"`).
    The form and case 19 keep bad values out, so set one through the page's
    store in the browser console (dev server only):
    `const s = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('location'); s.bodyLocation.uartModules.find((m) => m.moduleSubType === 104).subModule.boards[0].channels[1].releaseMs = 999;`
    then click **Save**. Expected: an alert, "Nothing was saved. These
    release times were refused:", listing "Body Module, <module>, channel
    1 (<name>): must be from 1.0 to 120.0 s"; every location still reads
    `qa-marker` (case 9's check). Close it and, without reloading, make a
    different save fail: stop the API and click **Save**. Expected: the alert
    shows that error alone, without the earlier list. Start the API and reload:
    no warning (nothing bad was stored).
