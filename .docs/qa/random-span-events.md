# Random span events QA

Tests for random span events: a script event with an end time, inside which the ESP improvises GPIO toggles or servo moves. Spec: `.docs/specs/20261022-0748-random-span-events-design.md`.

The plan grows with the project. T-007 added the data model, so this file starts with the upgrade path. Until T-022 the scripter couldn't create a span, so the earlier span cases plant rows by hand SQL. T-008 converts a span to command 6 (Maestro) or 7 (GPIO). Without T-008, the converter has no span case. A Maestro span uploads as a point command with `position` `undefined`, which reboots the controller. A script with any GPIO event (span or point) built in the Vue scripter fails to convert at all, so every controller is sent an empty script. Do not upload a script with a hand-coded span on a build without T-008. T-009 refuses a bad span on save with a 400 and the reason (Save validation). T-010 reports the spans an upload skipped, and Vue warns (Upload report). T-026 refuses an upload whose point events can't all be converted, where a throw used to send every controller an empty script (`scripts-page.md` cases 16–19), and since T-037 one with a channel that needs repair or a point on a disabled Maestro channel (cases 20, 22–23); spans are still skipped and reported. T-022 makes spans in the scripter's servo and GPIO dialogs (Scripter dialog). T-023 draws a span as a bar on the timeline (Timeline bar). T-024 drags and resizes it (Span drag). T-025 converts spans when a lane swaps between ESP GPIO and Maestro digital (Channel swap). T-027 lets a servo span's min move go up to the whole position range, where it was half (Min move up to the full range). T-028 gives every bar a handle at each end, at every size (Span handles). T-029 shows where boxes overlap, with an amber stripe, and layers them (Stacks). T-030 adds the ▲▼ control that brings a box under another to the top (Stacks, cases 47–54). T-032 gives a servo span a speed range, Min and Max, from which each move draws its speed, and drops its acceleration; migration m011 rewrites saved spans (Speed range, cases 55–58). The bench cases from the spec (GPIO flicker, servo twitch, panel flap, panic mid-span, padawan span, idle playlist loop, old firmware) arrive with those tasks.

## Preconditions

- Run these from the repo root. Work on a **copy** of the active dev database, never the real one. That is `database.sqlite3` in the directory `DATABASE_PATH` names in `astros_api/.env` (`.data/database.sqlite3` at the repo root on the dev machine). It must be at migration `8_fix_script_duration_units` and hold scripts with events:
  ```bash
  mkdir -p /tmp/astros-span-upgrade
  cp .data/database.sqlite3 /tmp/astros-span-upgrade/
  DB=/tmp/astros-span-upgrade/database.sqlite3
  sqlite3 $DB "SELECT name FROM kysely_migration ORDER BY name DESC LIMIT 1"   # 8_fix_script_duration_units
  sqlite3 $DB "SELECT id, name, duration_ds FROM scripts ORDER BY id" > /tmp/astros-span-durations-before.txt
  sqlite3 $DB "SELECT id, time, data FROM script_events ORDER BY id" > /tmp/astros-span-events-before.txt
  ```
- Cases 55–57 use their own m010 fixture (Speed range, Database), which the `cp` above doesn't touch.
- Start the API from this build against the copy (`DATABASE_PATH` is the directory, not the file):
  ```bash
  cd astros_api
  set -a && . ./.env && set +a   # start:tsx does not read astros_api/.env on its own
  DATABASE_PATH=/tmp/astros-span-upgrade npm run start:tsx
  ```
- Vue app running: `cd astros_vue && npm run dev`. Browser at `http://localhost:5173`, signed in.
- The cases run `sqlite3 $DB …` from a third shell. Set `DB=/tmp/astros-span-upgrade/database.sqlite3` there; the variable from the copy step does not carry over to other terminals.
- **A new script's id.** A new script's URL stays `/scripter/0` after it's saved (Backlog, 2026-12-07). To get the id, save the script, go back to the Scripts page and open it again: the id is then the last part of the scripter's URL. Steps that need the id say "save and reopen it". Until you reopen it, a reload on `/scripter/0` starts a new blank script.

## Data / upgrade

### 1. The upgrade applies migration 9 after a backup

1. Start the API as above and watch its log.
2. **Pass:** `Created pre-migration backup at /tmp/astros-span-upgrade/database.sqlite3.backup-8_fix_script_duration_units`, then `migration "9_add_script_event_end_time" was executed successfully` (on a build with T-013, `migration "m010_add_maestro_release_ms" was executed successfully` follows it, on one with T-032, `migration "m011_random_span_speed_range" was executed successfully`, and on one with T-033, `migration "m012_script_channel_labels" was executed successfully`). There is no read-only banner in the UI.
3. **Pass:** `sqlite3 $DB "SELECT count(*) FROM script_events WHERE end_time IS NOT NULL"` prints `0`.
4. **Fail:** `Migration failed`, any read-only reason code, or a non-zero count.

### 2. Existing scripts keep their events and durations

1. `sqlite3 $DB "SELECT id, name, duration_ds FROM scripts ORDER BY id" | diff /tmp/astros-span-durations-before.txt -`
2. `sqlite3 $DB "SELECT id, time, data FROM script_events ORDER BY id" | diff /tmp/astros-span-events-before.txt -`
3. **Pass:** both diffs are empty.
4. Open the Scripts page, then open three scripts in the scripter, including the longest one.
5. **Pass:** each loads with all its channels and events, at the times recorded in `/tmp/astros-span-events-before.txt` (stored in deciseconds). The Scripts list has no duration column, so step 1's diff is the duration check (regression 1.3.0-RC.1).
6. **Fail:** a script fails to load, an event is missing or moved, or a duration changes.

### 3. Saving an existing script writes point events

1. In the scripter, open an existing script, move one event and move it back (or change nothing), then save.
2. **Pass:** the save succeeds. `sqlite3 $DB "SELECT count(*) FROM script_events WHERE end_time IS NOT NULL"` still prints `0`, and the script's `duration_ds` matches `/tmp/astros-span-durations-before.txt`.
3. Add a new event to a GPIO or servo channel, save, and reload the page.
4. **Pass:** the new event reads back at its time, and its row has `end_time` NULL: `sqlite3 $DB "SELECT time, end_time FROM script_events WHERE script_id = '<script id>' AND time = <new time × 10>"` (a save rewrites every row of the script, so the last rowid is not necessarily the new event).
5. Swap between a generic GPIO channel and a Maestro channel set to digital. A swap stays within a channel type: a Maestro digital channel is a GPIO channel, and a servo channel only swaps with servo channels, so this is the only swap that converts events. The copy needs one of each enabled; if no generic GPIO channel is enabled, enable one with `sqlite3 $DB "UPDATE gpio_channels SET enabled = 1, name = 'QA gpio' WHERE rowid = (SELECT min(rowid) FROM gpio_channels)"` and reload; the controller page also works, but its controller sync fails under `start:tsx`. Add the Maestro digital channel to a script, give it events, use its swap action, pick the GPIO channel, and save.
6. **Pass:** the events convert to GPIO events at the same times, and their rows have `end_time` NULL. (This case swaps points; cases 35–37 swap spans.)
7. **Fail:** a save error, a non-NULL `end_time`, or a changed duration.

### 4. Existing scripts and playlists play the same

1. Use a script not edited in case 3 (its saved duration may have changed). Run it from the Scripts page, then a playlist that contains it.
   - **Log-level (no droid):** the `start:tsx` API is enough. Watch for `running script <id>` and `dispatching script <id> from animation queue`; the serial worker cannot load under `start:tsx`, so nothing reaches an ESP.
   - **On the bench:** start the API with `npm run build && npm run start` and the same `DATABASE_PATH` override instead, so the serial worker runs.
2. **Pass:** the script dispatches and the playlist advances to its next track after the same duration as before the upgrade (the duration comes from `duration_ds`, which case 2 shows is unchanged).
3. **Fail:** a dispatch error, or a track that ends early or late.

### 5. Downgrade attempt shows the incompatible-database page

A server built before T-007 does not know migration 9. Builds from T-006 on refuse the database; builds older than T-006 (release 1.0.2 and earlier) cannot detect it, so do not run one against an upgraded database.

1. Stop the API. Record the checksum: `sha256sum $DB > /tmp/astros-span-upgrade.sha256`.
2. Check out a T-006 build without migration 9 in a separate worktree and start its API against the same copy:
   ```bash
   git worktree add /tmp/astros-pre-t007 232cdc31   # develop after T-006, before T-007
   cd /tmp/astros-pre-t007/astros_api && npm ci
   set -a && . /path/to/AstrOs.Server/astros_api/.env && set +a
   DATABASE_PATH=/tmp/astros-span-upgrade npm run start:tsx
   ```
   Keep the Vue dev server from this build running.
3. **Pass:** the log has `Entering read-only mode (DB_NEWER_THAN_SERVER): database has migrations this build does not know: 9_add_script_event_end_time` (`9_add_script_event_end_time, m010_add_maestro_release_ms` when case 1 ran on a build with T-013, `9_add_script_event_end_time, m010_add_maestro_release_ms, m011_random_span_speed_range` on one with T-032, and `9_add_script_event_end_time, m010_add_maestro_release_ms, m011_random_span_speed_range, m012_script_channel_labels` on one with T-033). The open tab switches to the "Incompatible database" notice (as in `system-readonly-mode.md` case 10), and `curl -s -i localhost:3000/api/scripts` returns 503.
4. Stop the old API, then run `sha256sum -c /tmp/astros-span-upgrade.sha256` and `ls /tmp/astros-span-upgrade`.
5. **Pass:** the checksum is `OK`, and the directory holds only `database.sqlite3` and the case 1 `.backup-8_fix_script_duration_units`.
6. **Fail:** the old build boots normally, migrates or backs up, or the checksum changes.
7. Clean up: `git worktree remove /tmp/astros-pre-t007`.

### 6. A hand-coded span on a channel without span support is dropped

Only GPIO and Maestro channels support spans. The API refuses to save a span tagged with any other sub-type, or with a sub-type other than its channel's (T-009), so this case plants one by hand. Steps 8–11 plant the second kind.

Case 5 ends with no API running. Start this build's API again against the same copy (Preconditions), then reload the tab.

1. Pick a script with an event on a serial, I2C, HCR or Kangaroo channel. Note one such event's id and the script id:
   `sqlite3 $DB "SELECT id, script_id, module_sub_type FROM script_events WHERE module_sub_type IN (101, 102, 103, 201, 202) LIMIT 1"`
2. Make it a span: `sqlite3 $DB "UPDATE script_events SET end_time = time + 30 WHERE id = '<event id>'"`.
3. Open the script in the scripter.
4. **Pass:** the script loads without that event; every other event is there. The API log has `ScriptRepository.readScriptEvents: dropping random span <event id> on channel <channel id> in script <script id> (time …, end_time …, data …): moduleSubType <n> has no span payload; the row is deleted when this script is next saved`.
5. Save the script.
6. **Pass:** `sqlite3 $DB "SELECT count(*) FROM script_events WHERE id = '<event id>'"` prints `0`, and the save succeeded.
7. **Fail:** the script fails to open, the event shows on the timeline, or the row survives the save.
8. Pick another event on a serial or HCR channel (`sqlite3 $DB "SELECT id, script_id, module_sub_type FROM script_events WHERE module_sub_type IN (101, 103) AND end_time IS NULL LIMIT 1"`) and make it a **GPIO-tagged** span, a supported sub-type that isn't its channel's:
   `sqlite3 $DB "UPDATE script_events SET module_type = 3, module_sub_type = 301, end_time = time + 30, data = '{\"minGapMs\":50,\"maxGapMs\":400}' WHERE id = '<event id>'"`
9. Open the script in the scripter.
10. **Pass:** the script loads without that event, and the API log has `ScriptRepository.readScriptEvents: dropping random span <event id> on channel <channel id> in script <script id> (time …, end_time …, data …): moduleSubType 301 does not match its channel's (<101 or 103>); the row is deleted when this script is next saved`.
11. Save the script. **Pass:** the row count for `<event id>` is `0`, and the save succeeded. **Fail:** the event shows on the timeline, the script fails to open, or the row survives.

### 7. Scripts still open in read-only mode before migration 9

When the pre-migration backup fails, the server skips the migration and serves reads in `BACKUP_FAILED` mode, so the table has no `end_time` column.

1. Make a fresh copy at migration 8 (the Preconditions copy step into a new directory, e.g. `/tmp/astros-span-readonly`), then `chmod 0500 /tmp/astros-span-readonly`.
2. Stop any API still running from case 6, then start this build's API with `DATABASE_PATH=/tmp/astros-span-readonly`.
3. **Pass:** the log has `Entering read-only mode (BACKUP_FAILED)`, and no migration line. The UI shows the read-only banner.
4. Open three scripts in the scripter, including one with serial or HCR events and one with GPIO or servo events.
5. **Pass:** each loads with all its events at their times.
6. **Fail:** a script fails to open, or an event is missing.
7. Clean up: `chmod 0700 /tmp/astros-span-readonly`.

## Server conversion

These cases continue on the migrated copy from case 1, with this build's API running (Preconditions). If case 7's API is still up on `/tmp/astros-span-readonly`, restart it against the Preconditions copy.

**Reading the command strings.** The upload logs its `DEPLOY_SCRIPT` payload at debug level, but no debug line reaches the log (PLAN.md Backlog). These cases read the strings by running the upload's converter against the copy instead. Create the printer once:

```bash
cat > /tmp/astros-print-conversion.mts <<'EOF'
// Prints what the upload sends each controller. Run from astros_api/.
const src = `${process.cwd()}/src`;
const { createKyselyConnection } = await import(`${src}/dal/database.js`);
const { ScriptRepository } = await import(`${src}/dal/repositories/script_repository.js`);
const { ScriptConverter } = await import(`${src}/scripting/script_converter.js`);
const [dbFile, scriptId] = process.argv.slice(2);
const { db } = createKyselyConnection(dbFile);
const locations = await db.selectFrom('locations').select(['id', 'name']).execute();
const names = new Map(locations.map((l) => [l.id, l.name]));
const converter = new ScriptConverter(new ScriptRepository(db));
const result = await converter.convertScript(scriptId);
if (result.size === 0) console.log('EMPTY MAP', JSON.stringify(converter.uploadProblems()));
for (const [id, script] of result) console.log(`${names.get(id)}: ${script}`);
await db.destroy();
EOF
```

Run it as `cd astros_api && npx tsx /tmp/astros-print-conversion.mts $DB <script id>`. It prints one `<location>: <commands>` line per location, or `EMPTY MAP` followed by the problems when the script can't be fully converted (T-026: the upload would then be refused with `422` and nothing sent). A skipped span also prints the converter's JSON warn line, which pino writes asynchronously, so it can come after the location lines.

### 8. A GPIO point and two spans convert to commands 5, 7 and 6

1. Enable GPIO channel 0 on the core (on the bench, the padawan's relay LED), then reload the scripter:
   `sqlite3 $DB "UPDATE gpio_channels SET enabled = 1, name = 'QA gpio' WHERE location_id = (SELECT id FROM locations WHERE name = 'core') AND channel_number = 0"`
2. Create a script named `T-008 QA`. Add the `QA gpio` channel and one Maestro **servo** channel on the body. Add a GPIO event at 1.0 s set high, then save.
3. Note the ids: `sqlite3 $DB "SELECT s.id, sc.id, sc.module_channel_type, sc.module_channel_id FROM scripts s JOIN script_channels sc ON sc.script_id = s.id WHERE s.name = 'T-008 QA'"`. The second column is each **script channel's** id; the span rows below need it, not `module_channel_id`. The `sqlite3` shell doesn't enforce foreign keys, so a wrong id inserts without error and the span silently never loads. Then note the Maestro channel's number and its UART module's idx (`maestroIdx` on the wire): `sqlite3 $DB "SELECT mc.channel_number, u.idx FROM maestro_channels mc JOIN maestro_boards b ON b.id = mc.board_id JOIN uart_modules u ON u.id = b.parent_id WHERE mc.id = '<Maestro module_channel_id>'"`.
4. Insert a GPIO span from 2.0 to 16.0 s and a Maestro span from 0 to 14.0 s. Times are deciseconds. `duration_ds` is recomputed only on save, so set it too. Keep any hand-inserted span within `0 ≤ time < end_time ≤ 6000`: since T-009 a stored span outside that loads, but makes every save of its script answer 400 (`SELECT id FROM script_events WHERE end_time IS NOT NULL AND (end_time <= time OR time < 0 OR end_time > 6000)` should return nothing):
   ```bash
   sqlite3 $DB "INSERT INTO script_events (id, script_id, script_channel_id, module_type, module_sub_type, time, end_time, data) VALUES
     ('qa-t008-gpio-span', '<script id>', '<GPIO script channel id>', 3, 301, 20, 160, '{\"minGapMs\":50,\"maxGapMs\":400}'),
     ('qa-t008-maestro-span', '<script id>', '<Maestro script channel id>', 1, 104, 0, 140, '{\"channel\":<channel number>,\"isServo\":true,\"minGapMs\":400,\"maxGapMs\":2000,\"minPos\":20,\"maxPos\":100,\"minMove\":15,\"maxMove\":60,\"minSpeed\":0,\"maxSpeed\":0}');
     UPDATE scripts SET duration_ds = 160 WHERE id = '<script id>'"
   ```
5. Run the printer for the script.
6. **Pass:**
   - `core: 0|1000|0;5|1000|0|1;7|14000|0|14000|50|400;0|0|0`. The `5|…` is the GPIO point; before T-008 a script with any GPIO point printed `EMPTY MAP`.
   - `body: 6|16000|<idx>|<channel number>|14000|400|2000|20|100|15|60|0|0|0;0|0|0`: since T-032 the three fields after max move are min speed, max speed and acceleration (always 0). A build without T-032 skips this span, since the SQL above is in T-032's shape.
   - `dome: 0|16000|0;0|0|0`. Every location's last command is at 16.0 s, the GPIO span's end.
7. Upload the script from the Scripts page.
8. **Pass:** the upload reports success with no warning toast, and the API log has no `skipping random span` or `Exception converting script` line.
9. **Fail:** `EMPTY MAP`, a `5|…` or `1|…` command in a span's place, `undefined` or a `.` anywhere, or a location that ends before 16.0 s.

### 9. An invalid span is skipped with a warning and keeps the timing

1. Add a GPIO span from 18.0 to 19.0 s with a 10 ms min gap (the floor is 20), and move `duration_ds` to its end:
   `sqlite3 $DB "INSERT INTO script_events (id, script_id, script_channel_id, module_type, module_sub_type, time, end_time, data) VALUES ('qa-t008-bad-span', '<script id>', '<GPIO script channel id>', 3, 301, 180, 190, '{\"minGapMs\":10,\"maxGapMs\":400}'); UPDATE scripts SET duration_ds = 190 WHERE id = '<script id>'"`
2. Upload the script from the Scripts page.
3. **Pass:** the upload reports success: a skipped span doesn't fail the upload, and since T-010 a warning toast follows (case 15). The API log has `ScriptConverter: skipping random span qa-t008-bad-span on channel <GPIO script channel id> in script <script id>: minGapMs 10 is below 20`.
4. Run the printer.
5. **Pass:**
   - `core: 0|1000|0;5|1000|0|1;7|16000|0|14000|50|400;0|1000|0;0|0|0`. The bad span's slot is `0|1000|0`, a no-op that keeps the delay.
   - `body: 6|19000|…` and `dome: 0|19000|0;0|0|0`. The skipped span still sets the script's end.
6. **Fail:** `EMPTY MAP`, a `7|…|10|…` command, or a location that ends before 19.0 s.

### 10. A Maestro span follows its channel's current servo/digital setting

Since T-037 a lane whose Maestro channel was switched between servo and digital needs repair: switching the case 8 channel to digital makes the printer give `EMPTY MAP` with `SCRIPT_CHANNEL_NEEDS_REPAIR`, and the upload answers `422` (`scripts-page.md` case 22). So this case plants a span whose payload says servo on a lane that is digital, which only a hand edit makes (regression 1.3.0-RC.1).

1. In the scripter, add a body Maestro channel set to digital (`CH 1 Relay` on the QA copy) to `T-008 QA` and save. Note its script channel id, channel number and idx: `sqlite3 $DB "SELECT sc.id, mc.channel_number, u.idx FROM script_channels sc JOIN maestro_channels mc ON mc.id = sc.module_channel_id JOIN maestro_boards b ON b.id = mc.board_id JOIN uart_modules u ON u.id = b.parent_id WHERE sc.script_id = '<script id>' AND mc.is_servo = 0"`. Then plant a span from 4.0 to 8.0 s on it, with a servo payload:
   `sqlite3 $DB "INSERT INTO script_events (id, script_id, script_channel_id, module_type, module_sub_type, time, end_time, data) VALUES ('qa-t008-digital-span', '<script id>', '<digital script channel id>', 1, 104, 40, 80, '{\"channel\":<channel number>,\"isServo\":true,\"minGapMs\":400,\"maxGapMs\":2000,\"minPos\":20,\"maxPos\":100,\"minMove\":15,\"maxMove\":60,\"minSpeed\":0,\"maxSpeed\":0}')"`
2. Run the printer.
3. **Pass:** `body: 6|4000|…;6|15000|<idx>|<channel number>|4000|400|2000|0|0|0|0|0|0|0;0|0|0`. The span's payload says servo, but the channel is digital, so the seven fields after `maxGapMs` are `0` (six before T-032).
4. Remove the span and the lane, then reload any tab that has `T-008 QA` open: `sqlite3 $DB "DELETE FROM script_events WHERE id = 'qa-t008-digital-span'; DELETE FROM script_channels WHERE id = '<digital script channel id>'"`.
5. **Fail:** `EMPTY MAP`, or the servo fields are sent for the digital channel.

## Save validation

T-009: `PUT /api/scripts/` refuses a bad span with `400 {"message": <reason>}` and writes nothing. These cases send spans the scripter's dialog would refuse before Save (T-022), so they use `curl`. They continue on case 8's `T-008 QA` script, with this build's API running, and need `jq`. Run them in one shell, set up with:

```bash
TOKEN=$(curl -s -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"<pw>"}' | jq -r .token)
ID=<T-008 QA script id>
get() { curl -s -H "Authorization: Bearer $TOKEN" "localhost:3000/api/scripts/?id=$ID" | jq -S .; }
put() { curl -s -i -X PUT -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' --data @"$1" localhost:3000/api/scripts/; }
get > /tmp/astros-t009-before.json
```

### 11. A backwards span is refused and nothing changes

1. Turn the GPIO point at 1.0 s into a span ending at 0 s, and send it:
   ```bash
   jq '(.scriptChannels[].events[] | select(.endTime == null and .moduleSubType == 301)) |= (.endTime = .time - 1)' /tmp/astros-t009-before.json > /tmp/astros-t009-bad.json
   put /tmp/astros-t009-bad.json
   ```
2. **Pass:** `HTTP/1.1 400` and `{"message":"Random span endTime must be after its time (1 s), got 0 s"}`. The API log has `saveScript: refused script: Random span endTime must be after …` (warn, with `scriptId` <ID>) and `ScriptRepository.validateScriptSpans: refusing event <event id> on channel <GPIO script channel id> in script <ID>: …` (error).
3. `get | diff /tmp/astros-t009-before.json -` **Pass:** empty.
4. **Fail:** `200` or `500`, a different message, or a GET that differs.

### 12. A span past 600 s is refused

1. `jq '(.scriptChannels[].events[] | select(.endTime == null and .moduleSubType == 301)) |= (.endTime = 601)' /tmp/astros-t009-before.json > /tmp/astros-t009-late.json`, then `put /tmp/astros-t009-late.json`.
2. **Pass:** `400` and `{"message":"Random span must lie between 0 and 600 s, got 1 to 601 s"}`, and `get | diff /tmp/astros-t009-before.json -` is empty.
3. **Fail:** `200`, or the span is stored.

### 13. A GPIO-tagged span on a serial or HCR channel is refused

1. Pick a script with a serial or HCR event: `sqlite3 $DB "SELECT DISTINCT script_id FROM script_events WHERE module_sub_type IN (101, 103) LIMIT 1"`. Set `ID` to it, then `get > /tmp/astros-t009-before-uart.json`.
2. Tag the first event on its first serial/HCR channel as a GPIO span, and send it. A channel's `events` is an object keyed by event id, not an array, so the filter edits its first entry and leaves it an object, as the API expects (regression 1.3.0-RC.1):
   ```bash
   jq '(.scriptChannels | map(.moduleChannelType == "UartChannel" and (.events | length) > 0) | index(true)) as $i
     | .scriptChannels[$i].events |= (to_entries | .[0].value |= (.moduleType = 3 | .moduleSubType = 301 | .endTime = .time + 3 | .event = {minGapMs: 50, maxGapMs: 400}) | from_entries)' \
     /tmp/astros-t009-before-uart.json > /tmp/astros-t009-mismatch.json
   put /tmp/astros-t009-mismatch.json
   ```
3. **Pass:** `400` and `{"message":"Random span moduleSubType 301 does not match its channel's (101)"}` (`(103)` for an HCR channel), and `get | diff /tmp/astros-t009-before-uart.json -` is empty.
4. **Fail:** `200`, or the GPIO-tagged span is stored.

### 14. A Maestro span takes the stored channel's `isServo` on save, not the request's

1. Set `ID` back to `T-008 QA` and load it while its Maestro channel is a servo: `get > /tmp/astros-t009-maestro.json`. The file's `moduleChannel` says `"isServo": true`, like an editor tab opened now.
2. Switch the channel to digital behind that tab's back: `sqlite3 $DB "UPDATE maestro_channels SET is_servo = 0 WHERE id = '<Maestro module_channel_id>'"`.
3. Save the stale copy: `put /tmp/astros-t009-maestro.json`. **Pass:** `200`, and `sqlite3 $DB "SELECT data FROM script_events WHERE id = 'qa-t008-maestro-span'"` shows `"isServo":false`: the stored channel decides.
4. Restore the channel (`is_servo = 1`) and save the same file again. **Pass:** `"isServo":true`.
5. **Fail:** `isServo` follows the request's `moduleChannel` instead of the stored channel, or a save answers anything but `200`.

## Upload report

T-010: `GET /api/scripts/upload` answers `{ message: 'success', skipped }`, one entry per span the converter sent as a no-op, each with a `SpanSkipReason` code. A script the converter can't fully convert is refused with `422` and no `skipped` instead (T-026 and T-037, `scripts-page.md` cases 16–20 and 22–23). The Scripts page and the scripter's Test modal warn with a count per group: spans with no usable channel ("Check the Modules page") and the rest ("open the script"). Read the reply in the browser's DevTools → Network tab (the `upload?id=…` request).

Case 15 uploads to the bench, so run the built API: `cd astros_api && npm run build && DATABASE_PATH=<the copy's directory> npm run start`. Under `start:tsx` the serial worker can't load (tsx's loader doesn't reach Worker threads), so the Modules page hangs on "syncing controllers" and nothing reaches a controller.

### 15. An upload that skips spans warns with the count

Continues on case 9's script. Cases 10–14 leave it as case 9 did: `qa-t008-bad-span` still stored (T-009's save checks don't look at gaps), and the case 8 Maestro channel back on servo (case 14 restores it).

1. On the Scripts page, upload `T-008 QA`.
2. **Pass:**
   - "Script upload started!", then a warning toast: "1 random span(s) won't play: open the script to fix them". It stays up about 10 s.
   - The reply is `{"message":"success","skipped":[{"eventId":"qa-t008-bad-span","scriptChannelId":"<GPIO script channel id>","reason":"SPAN_PARAMETERS_INVALID"}]}`, and the API log has case 9's `skipping random span qa-t008-bad-span …` line.
   - The upload still goes out: on the bench, each location's status turns to uploaded as its controller acks.
3. Break the Maestro span too (`minMove` 81 on a 20–100 range breaks minMove ≤ the range, and with the span's max move of 60 also maxMove ≥ minMove, so the API log lists both; before T-027 this step used 45, which broke the old half-range bound), and upload again:
   `sqlite3 $DB "UPDATE script_events SET data = json_set(data, '$.minMove', 81) WHERE id = 'qa-t008-maestro-span'"`
4. **Pass:** "2 random span(s) won't play: …", and the reply lists both spans, each with `SPAN_PARAMETERS_INVALID`.
5. Open the script in the scripter and press Test (it saves the script first).
6. **Pass:** the same two-span warning shows while the test modal is open, drawn above the modal's dimmed backdrop, and its ✕ closes it. The modal's statuses and Run work as before. Both span rows survive the save: `sqlite3 $DB "SELECT id FROM script_events WHERE id IN ('qa-t008-bad-span', 'qa-t008-maestro-span')"` prints both. Then shrink the viewport to a phone (DevTools device toolbar, 390 × 844) and press Test again: the warning may sit over Run/Cancel, but its ✕ closes it and it is gone after about 10 s.
7. Put a span on a GPIO channel, then disable the channel. Enable core GPIO channel 1, reload the scripter, add `QA gpio 2` to `T-008 QA` and save:
   `sqlite3 $DB "UPDATE gpio_channels SET enabled = 1, name = 'QA gpio 2' WHERE location_id = (SELECT id FROM locations WHERE name = 'core') AND channel_number = 1"`
   Note its script channel id: `sqlite3 $DB "SELECT sc.id FROM script_channels sc JOIN gpio_channels g ON g.id = sc.module_channel_id WHERE sc.script_id = '<script id>' AND g.name = 'QA gpio 2'"`. Then insert a span from 3.0 to 5.0 s on it, disable the channel, and upload from the Scripts page:
   ```bash
   sqlite3 $DB "INSERT INTO script_events (id, script_id, script_channel_id, module_type, module_sub_type, time, end_time, data) VALUES ('qa-t010-channel-span', '<script id>', '<QA gpio 2 script channel id>', 3, 301, 30, 50, '{\"minGapMs\":50,\"maxGapMs\":400}');
     UPDATE gpio_channels SET enabled = 0 WHERE name = 'QA gpio 2'"
   ```
   Don't disable `QA gpio` (channel 0) for this: its point at 1.0 s refuses the whole upload (T-026, `scripts-page.md` case 16), so no span warning shows.
8. **Pass:** two warnings, about 10 s each: "2 random span(s) won't play: open the script to fix them" and "1 random span(s) won't play: their channel is disabled or can't be found. Check the Modules page". The reply lists `qa-t010-channel-span` with `SPAN_CHANNEL_NOT_FOUND`, and the API log has `GPIO channel 1 (<id>) is disabled`.
9. Disable the case 8 Maestro channel and upload again:
   `sqlite3 $DB "UPDATE maestro_channels SET enabled = 0 WHERE id = '<Maestro module_channel_id>'"`
   Since T-037 a point on a disabled Maestro channel refuses the whole upload (`scripts-page.md` case 23), so no span warning shows. `scripts-page.md` § Refused upload (T-026) adds a Maestro point at 15.0 s on this channel; if it is there, delete it first (that section's preconditions add it again):
   `sqlite3 $DB "DELETE FROM script_events WHERE script_id = '<script id>' AND module_sub_type = 104 AND end_time IS NULL"`
10. **Pass:** "1 random span(s) won't play: open the script to fix them" and "2 random span(s) won't play: their channel is disabled or can't be found. Check the Modules page". The reply now lists `qa-t008-maestro-span` with `SPAN_CHANNEL_NOT_FOUND` (a channel problem is reported before the span's own rules), and the API log has `Maestro channel <channel number> (<Maestro module_channel_id>) is disabled`. Without this check the span was sent, and the firmware (once the disabled channel was synced to it) refused it with `DISABLED_CHANNEL` on the ESP console only.
11. Restore the Maestro channel, `QA gpio 2` and the Maestro span, delete the two bad spans, and upload from the Scripts page again. Re-enabling `QA gpio 2` matters: otherwise the scripter opens this script in the repair wizard, not the timeline (`scripter-repair-wizard.md`).
   `sqlite3 $DB "UPDATE maestro_channels SET enabled = 1 WHERE id = '<Maestro module_channel_id>'; UPDATE gpio_channels SET enabled = 1 WHERE name = 'QA gpio 2'; UPDATE script_events SET data = json_set(data, '$.minMove', 15) WHERE id = 'qa-t008-maestro-span'; DELETE FROM script_events WHERE id IN ('qa-t008-bad-span', 'qa-t010-channel-span'); UPDATE scripts SET duration_ds = 160 WHERE id = '<script id>'"`
12. **Pass:** only "Script upload started!", and the reply's `skipped` is `[]`.
13. **Fail:** no warning while a span is skipped, a warning when none is, a count that differs from the reply's list, a channel problem counted under the script text (or the reverse), an upload reported as failed, a warning hidden behind the Test modal or that can't be closed, or a span row lost by a scripter save.

## Scripter dialog

T-022: the servo and GPIO event dialogs gain a Single / Random switch, so a span is made in the scripter instead of by SQL.

- **Database.** Use the Preconditions copy (`$DB`, migrated by case 1), with the API started against it as there. It may still hold the T-008 spans from cases 8–15, so the queries below filter by script.
- **API.** `start:tsx` is enough until the upload in case 16, which needs the built API (see Upload report).
- **Channels.** Have an ESP GPIO channel, a Maestro servo channel, and a Maestro channel set to digital on the Modules page.
- **Drawing.** Since T-023 a span draws as a bar from its start to its end (Timeline bar). Before T-023 it drew as a point box at its start.
- **Dragging.** Since T-024 a bar drags (Span drag, cases 28–34). (Before T-023 a span's box could be, and the drag moved only its start, so it could pass the end, and the next save answered 400.)
- **Swapping.** Since T-025 a lane that holds spans swaps between ESP GPIO and Maestro digital (Channel swap, cases 35–37). Before T-025 the swap threw on a span, left the lane half-swapped, and the page stayed on "Swapping Channels…" until a reload. Since T-025 no swap the dialog offers throws on data the scripter saved; only a hand-edited row still can: an event with no payload, or a digital lane's span whose payload says `isServo: true` (PLAN.md Backlog: a channel swap that throws). The walk doesn't cover that.
- **Save button.** A disabled Save looks the same as an enabled one, because the app's `.btn-primary` style overrides DaisyUI's disabled look. "Save does nothing" below means a click doesn't close the dialog.

### 16. Create a span of each kind, save, reload and upload

A lane click lands on the nearest 0.1 s, so each step types the time before choosing Random.

1. Create a script and add the three channels. Save and reopen it (Preconditions, A new script's id): its id, used in the queries below as `<script id>`, is the last part of the scripter's URL.
2. Click the GPIO lane in empty space.
3. **Pass:** the dialog opens in Single, as before, with Single and Random at the top.
4. Set Event Time to 10 and choose Random.
5. **Pass:**
   - The fields are Start 10, End 15, Min 0.02 and Max 1.
   - The hint reads "About 5–250 changes over 5 s."
   - Focus is in Start. There are no errors.
6. Save.
7. **Pass:** a bar from 10 to 15 s.
8. Click the servo lane, set Event Time to 20, and choose Random.
9. **Pass:**
   - Start 20 and End 25. Min 0.1 and Max 1. Range 0 to 100. Min move 10, Max move blank. Speed Min 0 and Max 0, and no Acceleration field.
   - The hint reads "About 5–50 moves over 5 s."
10. Save. Then click the digital lane, set Event Time to 30, choose Random (the GPIO fields, with Min 0.02), and save.
11. Save the script.
12. **Pass:** the save toast shows. `sqlite3 $DB "SELECT time, end_time, data FROM script_events WHERE script_id = '<script id>' AND end_time IS NOT NULL ORDER BY time"` prints three rows (times in deciseconds):
    - `100|150|{"minGapMs":20,"maxGapMs":1000}`
    - `200|250|` with `"isServo":true,"minGapMs":100,"maxGapMs":1000,"minPos":0,"maxPos":100,"minMove":10,"maxMove":null,"minSpeed":0,"maxSpeed":0`, and `channel` set to the channel's number, not `-1`
    - `300|350|` with `"isServo":false,"minGapMs":20,"maxGapMs":1000`
13. Reload the page and click each bar.
14. **Pass:** each dialog opens in Random, showing what was saved.
15. With the built API and the bench, upload the script from the Scripts page.
16. **Pass:** only "Script upload started!": the reply's `skipped` is `[]`, and the API log has no `skipping random span` line. `GET /api/scripts?id=<script id>` (DevTools → Network on the scripter's load) shows each span's `endTime` and payload.

### 17. Edit a span, Close, and switch modes

1. Open the servo span. Set Start 21, Max move 40, and Speed Min 30 and Max 50.
2. **Pass:** the hint adds "Fewer if the servo is slow."
3. Save, then reopen the span.
4. **Pass:** the values are kept, and the bar starts at 21 s.
5. Open the GPIO span, change End to 14, and Close. Reopen it.
6. **Pass:** End is 15 again.
7. Open the digital span and choose Single.
8. **Pass:** Event Time shows 30 and has focus, and the Random fields are gone.
9. Save, then save the script.
10. **Pass:** `sqlite3 $DB "SELECT end_time, data FROM script_events WHERE script_id = '<script id>' AND time = 300"` prints an empty `end_time` (NULL) and `"position":500` (Low).
11. Open the servo span (edited in step 1), set Min move 7, choose Single, then Random again.
12. **Pass:** Random comes back as it was: 21 to 25 s, Min move 7, Max move 40 and Speed 30 to 50. (The first build gave the defaults here, End 26 among them, and typing End 25 back and saving quietly dropped the 40 and the speed.)
13. Choose Single, change Event Time to 22, and choose Random.
14. **Pass:** the defaults from 22 s: End 27, Max move blank and Speed 0 and 0, since the old end and gaps were sized for the old start. Close.
15. Reopen the span.
16. **Pass:** 21 to 25 s with Min move 10, Max move 40 and Speed 30 to 50: Close threw away the switches and the edit.

### 18. Each inline error blocks Save

1. Open the servo span (21 to 25 s after case 17) and empty Max move.
2. **Pass:** no error: a blank Max move means no maximum.
3. Make each change below, one at a time, and undo it before the next. Each error shows in red under the named field, and Save does nothing while it stands. The hint disappears while a time or gap error stands.

| Change | Under | Message |
|---|---|---|
| Start −1 | Start | Start must be from 0 to 600 seconds. |
| End 21 | End | End must be after start. |
| End 601 | End | End must be from 0 to 600 seconds. |
| Min 0.05 | Min | Min time must be at least 0.1 seconds. |
| Max 0.05 | Max | Max time must be at least the min time. |
| Max 6 | Max | Max time can't be longer than the span. |
| Min 0.5, Max 0.5, End 21.3 | Min, and Max | Min time can't be longer than the span. / Max time can't be longer than the span. |
| Range Min 80, Max 20 | the Range row | Range must be whole numbers from 0 to 100, with min below max. |
| Min move 101 | Min move | Min move must be a whole number from 1 to the position range. |
| Max move 5 | Max move | Max move must be a whole number from the min move to the position range, or blank. |
| Speed Min 60, Max 20 | the speed row | Speed must be 0 and 0 (unlimited), or whole numbers from 1 to 255 with min no more than max. |

4. Close. Add a point on the servo lane at 27 s, reopen the span, and set End 28.
5. **Pass:** "This overlaps another event on this channel." under the Start / End row, and on neither field alone. Close.
6. In the GPIO span's dialog, set Min 0.01.
7. **Pass:** "Min time must be at least 0.02 seconds."
8. **Fail:** an error under the wrong field, a raw key such as `modals.servo_event.span_errors…`, or a Save that closes the dialog while an error shows.

### 19. A default span shorter than 1 s opens without an error

1. Add a point at 40.3 s on the GPIO lane.
2. Click the lane in empty space, set Event Time to 40, and choose Random.
3. **Pass:**
   - End is 40.3 and Max is 0.3.
   - There are no errors, and Save works.
   - The hint reads "About 1–15 changes over 0.3 s."

### 20. Single mode refuses a time on or inside a span

This is the "click just left of a bar" case: lane clicks round to 0.1 s, so a click just left of a span's bar can open the dialog on the span's start. Type the times, so the case doesn't depend on where the click lands.

1. Click the GPIO lane in empty space and type Event Time 12, inside the 10–15 s span.
2. **Pass:**
   - "This overlaps another event on this channel." shows under Event Time, and Save does nothing.
   - Random is greyed out, and there's no message under the switch: the overlap error is the one explanation. (The first build also showed "There's no room for a random span at this time." under the switch, which read as if you were making a span.)
3. Type 10, the span's start.
4. **Pass:** the same: the overlap error, and Random greyed out with no message under the switch.
5. Type 15, the span's end.
6. **Pass:** no errors, and Save adds the point.
7. On the servo lane, which has no span over 10 s, type 10.
8. **Pass:** no error, as before T-022.

### 21. The channel Test button is unchanged

1. Press Test on each of the three channels.
2. **Pass:** the dialog has no Single / Random switch, and Test sends the command as before.

## Timeline bar

T-023: a span draws as a bar from its start to its end, with the random glyph, the channel-type icon, a written-out summary and, for a servo, a band showing its position range. A bar is never drawn narrower than 56 px (40 px before T-028, which put a handle inside each end); past a shorter span's true end it is greyed out, with a dark line at the true end. Clicking a bar opens its dialog.

- **Script.** Use the case 16 script. After case 17 its digital span is a point at 30 s, which case 26 uses, so case 22 adds a digital span at 40 s. Case 27 also needs a second script with spans.
- **Console.** Open DevTools → Console with "Preserve log" on before case 22, and keep it open through case 27.

### 22. Each kind of span draws as a bar

1. Click the digital lane in empty space, set Event Time to 40, choose Random (the GPIO fields, with Min 0.02) and save.
2. Open the servo span. Set Start 21, End 25, Min 0.4, Max 2, Range 20 to 100, Min move 15, Max move 60, and Speed Min 0 and Max 0 (case 17 left 30 and 50). Save.
3. Open the GPIO span. Set Min 0.05 and Max 0.4. Save.
4. **Pass:** each span is a light bar with a dark border, like a point box's, that runs from its start's tick to its end's. (Case 19's 0.3 s span at 40 s is the exception: it is drawn 56 px wide, over its point at 40.3 s, with an amber stripe where they overlap. Added in the dialog after the point, it stays on top until the page reloads (T-029). Case 23 step 6 checks it in the default order, after a reload.) Its left edge is on the start, not half a box before it, as a point box would be.
5. **Pass:** each bar has a light handle with a grip of two dark lines inside each end (T-028), and an icon zone just inside the start handle, split from the text by a thin grey line:
   - a die on top;
   - below it, for the servo span, the servo body with its arm upright; for the GPIO and digital spans, a green up arrow beside a grey down arrow.
6. **Pass:** the summaries read:
   - servo: "Random · every 0.4–2.0 s / pos 20–100% · move 15–60% · speed unlimited";
   - GPIO: "Random · toggle every 0.05–0.40 s";
   - digital: "Random · toggle every …", with its own gaps, written like the GPIO one.
7. **Pass:** the servo bar has a pale blue band with darker top and bottom lines, in the icon zone behind the die and the servo icon; the summary is clear of it. Its top is just inside the bar's top edge (100 %) and its bottom about three quarters of the way down (20 %). The GPIO and digital bars have no band.
8. Open the servo span, empty Max move, set Range 40 to 60, Min move 10 and Speed Min 20 and Max 60, and save.
9. **Pass:** the summary ends "· move ≥10% · speed 20–60" (T-047), and the band narrows to the middle fifth of the bar's height.
10. **Fail:** a raw key such as `scripter_view.span_summary.servo`, a bar centred on its start, a band under the summary, or a band on a GPIO bar.

### 23. Bars follow every zoom level, and a short span is still drawn 56 px wide

1. At the closest zoom, click the servo lane in empty space at about 45 s, choose Random, set Start 45, End 45.3 and Max 0.3, and save. (The default Max of 1 s was sized for the default 5 s span, and a max gap longer than the span is refused.)
2. **Pass:** the 0.3 s span is only 18 px long, so its bar is drawn 56 px wide:
   - a handle inside each end, the die and the servo icon between them with the band behind them, and no text and no grey line beside the icons;
   - the first 18 px are the usual light box, the start handle over its first 8. Past 45.3 s the bar is greyed out (see-through), with a dark line at 45.3 s. The icons are drawn over that line, so here it shows only above, between and below the icons. It crosses the band, which carries on across the greyed-out part (judge whether the true part and the greyed-out part still read apart). The line is also drawn over the handles (T-028), so a span whose true end falls under one still shows it;
   - a click anywhere on it, the greyed-out part included, opens its dialog. Close.
   - The greyed-out part takes the clicks that empty lane would: you can't add a point there, on the span's end time included, by clicking. Click past the bar and type the time. (Zooming in frees the end of a span 1 s or longer, which is at least 56 px at the closest zoom, but never this one. A trade-off of the minimum width; note it if it gets in the way.)
3. Save the script and reload the page, so every lane is in the default order (a point above a bar): since T-029 a bar added or edited in its dialog, as in cases 19, 22 and step 1, is on top until a reload. Then zoom out one level at a time to the farthest (the − button, or Ctrl + wheel), then back in to the closest.
4. **Pass:** at every level, each bar's left edge stays at its start time and its right edge at its end time, unless the span is shorter than 56 px: then the bar stays 56 px wide and its dark line marks the end time. Where a time has no tick, it sits between the ticks in proportion. Point boxes keep their size and stay centred on their times.
5. **Pass:** as a bar narrows:
   - the summary wraps onto up to three lines, and the last line ends in "..." when the text is cut;
   - below about 96 px the text hides; a servo bar's band stays behind the icons at every width;
   - below about 64 px the grey line beside the icons hides;
   - both handles and the icons always show. No bar gets narrower than 56 px: once its span is shorter than that, the greyed-out part and the dark line appear, and the end handle stays at the bar's drawn end.
6. **Pass:** where a short bar now reaches over a later event, an amber stripe marks the overlap, and the point box is on top and opens its own dialog (the default order since T-029; a bar added or edited since the reload would be on top instead). Bars a point box hides:
   - Case 19's 0.3 s GPIO span at 40 s lies mostly under its point at 40.3 s, but its end handle shows past the point box at every level, a little more at each level out. A click there opens the span. (Before T-028's 56 px minimum, it was wholly hidden at the closest level.)
   - At the 7th level (ticks 50 s apart) the GPIO 10–15 s bar lies wholly under case 20's point at 15 s; at the 8th only its dark right border shows past the point box, and from the 9th out its end handle shows too. At the farthest only a sliver of the handle shows, between that point and case 19's point at 40.3 s, which covers the rest (regression 1.3.0-RC.1). At the 8th level (ticks 1 min apart) the servo 21–25 s bar lies wholly under case 18's point at 27 s; at the 9th only its dark right border shows, and from the 10th out its end handle shows too.
   - So judge steps 4–5 at the far levels on this case's 45 s servo bar, which no point box covers, and on the digital 40–45 s bar down to the 10th level (ticks 1:30 apart). At the two farthest levels, case 17's point at 30 s covers the digital bar's left end.
7. Back at the closest zoom, drag the horizontal scrollbar to its right end. Click the digital lane in empty space just left of where it ends (600 s; the black strip past it takes no clicks), set Event Time to 599.6, choose Random (End comes up 600 and Max 0.4), and save. Click the servo lane just left of where it ends, set Event Time to 600, and save.
8. Zoom out one level at a time to the farthest. A zoom from the end keeps the view at the end; if one doesn't, drag the scrollbar back to its right end. Then narrow the browser window to about 1400 px wide, drag the scrollbar to its right end again, and check the farthest level again.
9. **Pass:** at every level, with the scrollbar at its right end, both are seen whole, left of the vertical scrollbar: the 0.4 s span's 56 px bar with both handles, its die, its arrows and its dark line at 600 s, and the whole box of the point at 600 s. The timeline scrolls a little past 600 s: there the rows and the ruler stop, and the canvas is black. (Where 600 s sits near the canvas's right edge, scrolled to the end or on a canvas that just holds the level, the +/− zoom buttons cover the ruler's "10:00" label; see the `PLAN.md` Backlog.)
10. Still at the farthest level on the narrow window, drag the scrollbar back to about the middle. Press the middle button on an empty part of a lane (not on a bar or box), drag left until the timeline stops, and release.
11. **Pass:** a ruler tick level with the pointer stays level with it as you drag (the view moves with the pointer, not ahead of it), and the timeline stops with the 600 s span and point whole, as in step 9.
12. **Fail:** a bar left at an earlier level's width or place, text spilling past a bar's right edge, an icon drawn outside a bar, a bar missing a handle, a bar narrower than 56 px, a greyed-out part on a bar whose span is at least 56 px long, with the scrollbar at its end a bar or box near 600 s cut off by the edge or the vertical scrollbar, or a middle-button drag that runs ahead of the pointer or stops short of the end.

### 24. A point on a span's end is on top by default, and a span added in the dialog comes over it

1. If case 20 hasn't already added one, add a point at 15 s, the GPIO span's end: click the GPIO lane right of the bar (a click on the bar opens the span), type Event Time 15 and save. If case 20 added it, the lane is already in the default order after case 23 step 3's reload; run on its own straight after case 22, save the script and reload the page first (case 22's edit brought the GPIO span to the top; T-029).
2. **Pass:** the point box covers the bar's end, not the other way round, with an amber stripe over the overlap.
3. Click the left half of that point box, where it overlaps the bar.
4. **Pass:** the point's dialog opens (Single, Event Time 15), not the span's. Close.
5. On the servo lane, add a point at 35 s (Single, Event Time 35) and save it. Then click the servo lane at about 32 s, clear of case 18's point at 27 s, choose Random, set Start 32 and End 35, and save. (A point may sit on a span's end, not its start.)
6. **Pass:** the new bar is on top of the servo point box at 35 s, its end handle showing over the point's left half, with an amber stripe over the overlap: an event added in the dialog comes to the top (T-029).
7. Save the script and reload the page.
8. **Pass:** both point boxes, at 15 s on the GPIO lane and 35 s on the servo lane, are on top of their bars' ends: the default order, a point above a bar, whatever order the events load in. (`useEventBoxes.spec.ts` and `useEventBoxes.layers.spec.ts` pin it.)

### 25. Clicking a bar opens it and never adds an event

1. Note the event count: `sqlite3 $DB "SELECT COUNT(*) FROM script_events WHERE script_id = '<script id>'"`.
2. Click inside each bar you can see, away from any point box: near its left edge, in the middle and near its right edge. (Case 19's bar is mostly under its point at the closest zoom, only its end handle showing past it; case 23 step 6 clicks it.)
3. **Pass:** each click opens that span's dialog in Random, showing its values. Close each one.
4. Right-click a bar, and close the menu with Esc (since T-049 it is the event menu, `copy-timeline-event.md`; before that, the browser's own). Then press the middle button on a bar, drag sideways and release on the same bar.
5. **Pass:** no editor opens. The middle-button drag pans the timeline, as it does elsewhere.
6. Press the left button in a bar's middle, nudge the mouse a pixel or two sideways, and release.
7. **Pass:** the bar doesn't move, and its dialog opens on release, as a click does: a drag starts only past 2 px (T-024; cases 28–34 drag further). Close.
8. Drag the servo point at 35 s (case 24) a few seconds to the right, and release it over a different lane, off its own row. It moves along its own lane. Then click a bar once.
9. **Pass:** the bar's dialog opens on that first click. Close. (Before the fix, a drag released off its row left a flag set that swallowed the next click on a bar.) Drag the point again, release it over a different lane, and click empty lane once: the add dialog opens on that first click (T-024; before, the first click did nothing and the second opened Add). Close it without saving.
10. Save the script.
11. **Pass:** the count from step 1 is unchanged: no click on a bar added an event. (Step 8's drag only moved a point.)

### 26. Changing a point to a span, or back, swaps its box

1. On the digital lane, open the point at 30 s (case 17 made it), choose Random and save.
2. **Pass:** the point box is replaced by a bar from 30 s to its default end, with the GPIO-style summary.
3. Open that bar, choose Single and save.
4. **Pass:** the bar is replaced by a point box at 30 s.
5. Open the servo span at 21 s, set End 24 and save.
6. **Pass:** the bar now ends at the 24 s tick, and its text is laid out again for the new width.
7. **Pass:** the console shows no errors through these steps.

### 27. Removing a span or a channel, and switching scripts

1. Open a span and press Remove.
2. **Pass:** its bar is gone, and a click where it was opens the add dialog. Close.
3. Delete a channel that holds a span and a point (the channel's trash icon, then Confirm).
4. **Pass:** the row and its bar and boxes are gone, and the rows below move up with their bars.
5. Save. Then go to the Scripts page, open another script that has spans, and come back to this one.
6. **Pass:** each script shows only its own bars, each in its place.
7. **Pass:** the console shows no Pixi errors or warnings from any step in cases 22–27.

## Span drag

T-024: a bar drags. Its body moves the whole span, keeping its length; an 8 px zone at either end (drawn as a handle since T-028) resizes it, under a left-right resize cursor. Since T-028 both handles work on every bar, one drawn widened and greyed out past a short span's true end included: its end handle sits at the drawn end, and dragging it takes the span's end there (case 39). Every drag stops at the boundary: on the next event or one step (0.1 s) short of it, at the span's shortest length (its larger gap, normally its max gap), and at 0 and 600 s. A point on a lane with spans stops at them too. Nothing snaps back: what you see at release is what's in the script. The event lands where the button is let go, also below the rows or above the canvas, where nothing is under the pointer and it doesn't follow along the way (over the channel list it does).

- **Script.** A new script with four channels: an ESP GPIO channel, a Maestro servo channel, a Maestro channel set to digital, and a fourth channel of any kind, the "points lane", which keeps no spans (the drag only asks whether a lane holds spans, so a second servo does as well as a second GPIO). Save and reopen it (Preconditions, A new script's id): its id, used below as `<drag id>`, is the last part of the scripter's URL.
- **Zoom.** The closest zoom, as the scripter opens, unless a step says otherwise: 1 s is 60 px, and a 0.1 s step 6 px.
- **Times.** Read a time by opening the event (then Close). "As far as you can" means drag well past the stop, come back a little and go again: the event stays at the stop and never jumps past it.
- **Console.** DevTools → Console open with "Preserve log". Any error is a fail.

### 28. A span moved whole stops at a point on either side

1. Create the script, add the four channels and save it.
2. On the GPIO lane add two points, at 5 s and 20 s (Single, Event Time typed). Then click the lane at about 11 s, set Event Time 10, choose Random, set End 14 and save (Min 0.02, Max 1).
3. Hover the bar's middle, then its first and last few pixels.
4. **Pass:** a grab hand over the middle, and a left-right resize cursor over the 8 px handle at each end.
5. Press in the bar's middle and drag right as far as you can, well past the point at 20 s.
6. **Pass:** the bar follows the pointer, 4 s long, under a closed hand, until its end meets the point at 20 s. It stays at 16–20 s however far you go.
7. Without releasing, drag left as far as you can, well past the point at 5 s. Release.
8. **Pass:** it stops at 5.1–9.1 s, one step after the point (a span can't start on a point), and stays there on release. No dialog opens.
9. Open the bar.
10. **Pass:** Random, Start 5.1, End 9.1, no errors. Close.

### 29. An edge stops at a point, and at a span

1. On the GPIO lane, click at about 26 s, set Event Time 25, choose Random (End 30) and save.
2. Drag the 5.1–9.1 s bar's right edge right as far as you can.
3. **Pass:** only the end moves, and it stops on the point at 20 s (a span may end on a point). The start stays at 5.1 s. Release.
4. Drag the 25–30 s bar's left edge left as far as you can.
5. **Pass:** only the start moves, and it stops at 20.1 s, one step after the point. Release.
6. On the servo lane add two spans with Random, 10–14 s and 20–25 s (type the times, leave the rest at the defaults).
7. Drag the 10–14 s bar's right edge right as far as you can.
8. **Pass:** it stops at 20 s, touching the next bar (spans may touch). Release.
9. Drag the 20–25 s bar's left edge right a little, release, then drag it left as far as you can.
10. **Pass:** it stops at 20 s again, on the first span's end. Release.

### 30. A resize stops at the span's max gap

1. Drag the servo 10–20 s bar's right edge left as far as you can.
2. **Pass:** it stops at 11 s: a span can't be shorter than its max gap (1 s). Release.
3. Open it, set End 16 and Max 2, and save. Drag its left edge right as far as you can.
4. **Pass:** the start stops at 14 s, 2 s before the end. Release, and open it: Start 14, End 16, Max 2, no errors. Close.

### 31. The timeline's ends

1. Zoom to the farthest level (− until it stops). Click the digital lane near the middle of the timeline, set Event Time 300, choose Random (End 305) and save.
2. **Pass:** at this zoom the 5 s span is about 12 px long, so its bar is drawn 56 px wide, greyed out past 305 s (as in case 23).
3. Press between the bar's handles (on the greyed-out part, not on a handle) and drag right to where the rows end, then swipe quickly left, past 0 s, onto the channel list, and release there. (If 0 s and 600 s don't fit on screen together, which takes a canvas about 1770 px wide, release at 600 s, scroll to the start, and drag again.)
4. **Pass:** it stops with its end at 600 s, then stops with its start at 0 s and stays there on release, keeping its length: 0–5 s. (Over the channel list it still follows the pointer, held at 0 s.)
5. Zoom in to the closest level and drag the horizontal scrollbar to its right end. On the GPIO lane, click at about 591 s, set Event Time 590, choose Random, set End 594 and save.
6. Drag its right edge right to where the rows end. Release. Then drag its body right.
7. **Pass:** the end stops at 600 s, where the rows end, and the body can't push it further.

### 32. A widened bar has both handles, and its greyed-out part moves it

1. Zoom to the farthest level and drag the scrollbar to the start. Hover along the digital 0–5 s bar (5 s is 12.5 px here, so it's drawn 56 px wide, greyed out past 5 s): its start handle, the greyed-out part, and its end handle at the bar's drawn end.
2. **Pass:** a light handle with a grip inside each end, the end one drawn over the greyed-out part at full strength. A left-right resize cursor over each handle, and a grab hand between them, the greyed-out part included.
3. Press on the greyed-out part, between the handles, drag right a little and release.
4. **Pass:** the whole span moves, still 5 s long: open it, End − Start is 5. Close.
5. Zoom in one level at a time to the closest, hovering the bar's ends at each level.
6. **Pass:** both handles show at every level, at the bar's two ends, with the resize cursor over each. From the 4th level from the closest (ticks 20 s apart, where 5 s is 75 px) in, the bar isn't greyed out and its end handle sits at its true end. (Case 39 drags a widened bar's handles.)

### 33. A point stops at a span; on a lane without spans it moves freely

1. At the closest zoom, add a point on the servo lane at 18 s (Single), between the 14–16 s and 20–25 s spans. Drag it right as far as you can.
2. **Pass:** it stops at 19.9 s, one step before the next span (a point can't sit on a span's start). Release over the bar: no dialog opens.
3. Drag it left as far as you can.
4. **Pass:** it stops at 16 s, on the earlier span's end (a point may sit on a span's end). Release: no dialog opens.
5. On the points lane add points at 10 s and 12 s. Drag the 10 s point right past the 12 s one to about 15 s, and release. Then drag it left past 0 s and release over the channel list.
6. **Pass:** it passes over the 12 s point (points never block points) and lands where you released it, as before T-024; dragged left it lands at 0 s.
7. Drag the point (now at 0 s) right to about 5 s, then straight down below the last row, onto empty canvas, and on to about 10 s there. Release. Then drag it to about 13 s, up off the canvas onto the page above it, on to about 16 s, and release there. (All within 16 s, so it fits a 1366 px screen without scrolling.)
8. **Pass:** below the rows it stays at about 5 s while you move, and on release it jumps to about 10 s; above the canvas it stays at about 13 s, and lands at about 16 s. (Moves where nothing is under the pointer don't reach the drag; the release does, through the stage's `pointerupoutside`.)

### 34. Clicks and drops

1. Zoom to the farthest level. Press on the points lane's 12 s point where it shows, the strip of it at the timeline's left edge, left of the stripe (since T-029 the point case 33 dragged to about 16 s is on top of the rest of it). Nudge the mouse a pixel or two sideways, and release. Do the same on a bar, between its handles.
2. **Pass:** each time the dialog opens and the time is unchanged: Event Time 12, or the bar's Start and End (before T-024, a 1–2 px nudge at this zoom moved an event by up to 0.8 s). Close.
   - Known, not a new failure: if the release lands on a box that overlaps the pressed one, the **Add** dialog opens at the release time instead (Backlog, regression 1.3.0-RC.1 issue 34). Note it, close it, and repeat with the release on the pressed box.
3. Drag the GPIO lane's 5 s point a little to the left and release it over another lane. Press it where it shows, left of the 5.1–20 s bar, which is on top of the rest of it since its drags in cases 28 and 29 (T-029). Then click empty space on the points lane once.
4. **Pass:** the add dialog opens on that first click (before T-024 the first click did nothing). Close.
5. Press the digital lane's bar between its handles (the CH 1 Relay bar, as in case 31, not QA gpio's 5.1–20 s bar, whose drag would stop at the 5 s point) and drag it a little, then over the channel list, left of the lanes, and release there. (It follows the pointer to its left stop and lands there, as in case 31.) Then click empty lane once.
6. **Pass:** the add dialog opens on the first click. Close.
7. Press a bar between its handles, drag it a little and release it on the bar itself.
8. **Pass:** no dialog opens: a drag isn't a click.
9. Save the script and reload the page.
10. **Pass:** the save toast shows (no 400), and every bar and box is where you left it. `sqlite3 $DB "SELECT time, end_time FROM script_events WHERE script_id = '<drag id>' ORDER BY time"` matches what you saw (times in deciseconds), and `sqlite3 $DB "SELECT id FROM script_events WHERE end_time IS NOT NULL AND (end_time <= time OR time < 0 OR end_time > 6000)"` prints nothing.
11. **Fail:** an event that jumps past another or snaps back on release, a span left overlapping an event or shorter than its max gap, a resize cursor between a bar's handles (on its greyed-out part, say), a dialog that opens after a drag, a first click swallowed after a drop, or a console error.

## Channel swap

T-025: a lane's swap action converts its spans, as it already converted its points, between ESP GPIO and Maestro digital channels. The times and gaps stay the same. A Maestro digital span keeps only the target's channel number and the gaps, with its other fields at 0 / `null`. The swap converts each event in place, so a drag or an edit right after a swap, without a reload, still reaches Save. Before T-025, the swap threw on a span. A cross-type swap of points also lost on Save any drag or edit made on that lane after the swap and before a reload: the converter built new events, and the timeline's boxes kept the old ones.

- **Channels.** The QA copy has one of each GPIO kind enabled, both on body: the ESP GPIO channel **QA gpio** and the Maestro digital channel **CH 1 Relay**. Their lanes are named after them. A swap stays within a lane type: these two only swap with each other, and a servo lane only with servo channels.
- **API.** The built API on the bench (see Upload report): case 35 uploads.
- **Swap.** The swap icon in a lane's header, next to delete and test, opens "Swap Channel". Pick the channel under "Select a Channel" and Confirm.
- **Console.** DevTools → Console open with "Preserve log". Any error is a fail.
- **Rows.** `sqlite3 $DB "SELECT module_sub_type, time, end_time, data FROM script_events WHERE script_id = '<swap id>' ORDER BY time"` lists the script's events. The sub-type is 301 for ESP GPIO and 104 for Maestro, and times are in deciseconds.

### 35. A lane with a span swaps to Maestro digital and back, and uploads each time

1. Create a script and add only the QA gpio channel. Save and reopen it (Preconditions, A new script's id): its id, used below as `<swap id>`, is the last part of the scripter's URL.
2. On QA gpio, add a point at 2 s (Single, High) and a point at 12 s (Single, Low). Then click the lane at about 6 s, set Event Time 5, choose Random and save (End 10, Min 0.02, Max 1). Save the script.
3. **Pass:** the rows read `301|20||{"setHigh":true}`, `301|50|100|{"minGapMs":20,"maxGapMs":1000}` and `301|120||{"setHigh":false}`.
4. Swap QA gpio to CH 1 Relay.
5. **Pass:** "Swapping Channels…" closes, and the lane is named CH 1 Relay. The bar still runs 5–10 s, with the points at 2 s and 12 s. Open the bar: Random, Start 5, End 10, Min 0.02, Max 1, with no errors. Close.
6. Without reloading, drag the bar's body about 1 s to the left and release it. Open the 12 s point, set it to High and save. Open the bar, note its Start and End, and Close.
7. Save the script, then reload the page.
8. **Pass:**
   - The save toast shows, with no 400.
   - After the reload, the bar is where you left it and the 12 s point opens as High.
   - The rows are all 104. The span reads `{"channel":0,"isServo":false,"minGapMs":20,"maxGapMs":1000,"minPos":0,"maxPos":0,"minMove":0,"maxMove":null,"minSpeed":0,"maxSpeed":0}`, at the Start and End you noted (× 10).
   - The points read `"position":2500` (2 s) and `"position":2500` (12 s, now High).

   (A converter that built new events, as every cross-type swap of points did before T-025, lost the move and the edit on Save: the rows kept the times from step 2, with the 12 s point Low.)
9. Upload the script from the Scripts page.
10. **Pass:** body acks. There's no "random span(s) won't play" warning and no refusal.
11. Swap CH 1 Relay back to QA gpio. Without reloading, drag the bar about 1 s to the right, open the 2 s point, set it to Low, and save. Save the script and reload.
12. **Pass:** no 400. After the reload, the bar and the 2 s point are as you left them. The rows are all 301: the span reads `{"minGapMs":20,"maxGapMs":1000}` at its new times, and the points read `{"setHigh":false}` (2 s) and `{"setHigh":true}` (12 s). Upload again: body acks, with no warning.
13. **Fail:** a stuck "Swapping Channels…" dialog, a 400, a span-skip warning, an edit or move that doesn't survive the reload, a Maestro span with nonzero position fields, or a console error.

### 36. Swapping two lanes converts both

1. In the case 35 script, add the CH 1 Relay channel. On it, click at about 21 s, set Event Time 20, choose Random, set Max 0.5 and save (End 25, Min 0.02).
2. Swap QA gpio to CH 1 Relay. It's in use, so the two lanes trade channels.
3. **Pass:** the two lanes trade names, and each keeps its own events in its own row: the case 35 bar and points on the lane now named CH 1 Relay, and the 20–25 s bar on the lane now named QA gpio. Open the 20–25 s bar: Random, Start 20, End 25, Min 0.02, Max 0.5. Close.
4. Save the script.
5. **Pass:** no 400. The case 35 events are now 104, the span with `"channel":0,"isServo":false`. The 20–25 s span is 301 and reads `301|200|250|{"minGapMs":20,"maxGapMs":500}`.

### 37. A servo lane with a span still swaps to another servo channel

1. In the case 35 script, add the Right Pan channel. On it, click at about 31 s, set Event Time 30, choose Random and save (End 35, the servo defaults).
2. Swap Right Pan to Channel 7. Save the script and reload.
3. **Pass:** no 400. The lane is named Channel 7, and its bar runs 30–35 s and opens with the same fields. The Rows query shows the span as `104|300|350|{"channel":7,"isServo":true,…}`: the save took the channel number from Channel 7. (Two Maestro servo channels share a sub-type, so nothing is converted: the swap only re-points the lane, as before T-025.)

## Min move up to the full range

T-027: a servo span's min move may be anything from 1 to the position range (max position − min position); it was capped at half. Past half, the servo can sit where neither direction has room for the min move: at the span's start (its home, or where the last event left it), or after a first move from outside the range. Firmware with AstrOs.ESP T-013 then moves it to the farther limit (`.docs/protocol.md` § C). A normal move never lands there, since it leaves at least the min move of room behind it.

- **Database.** The Preconditions copy (`$DB`). Right Pan is an enabled Maestro servo channel on body.
- **API.** The built API on the bench (see Upload report): case 38 uploads.
- **Save button.** As in the Scripter dialog section, a disabled Save looks the same as an enabled one: "Save does nothing" means a click doesn't close the dialog.
- **Firmware.** Don't Run the script here. Firmware without AstrOs.ESP T-013 refuses a min move past half the range when the span starts, not on upload, so the upload still acks and then the span plays nothing. The server and the UI report nothing about it. The only sign is the ESP console line `Random span skipped (invalid servo fields for Maestro <M> ch <C>): 6|…`. The run belongs to the release regression's random-span bench. AstrOs.ESP T-013 merged 2026-12-06 (ESP `develop` `b7806f4`), so a `1.3.0-dev` build from that commit on carries it; check the controllers' firmware version before you count on the run.

### 38. A min move past half the range saves, reloads and uploads

1. Create a script and add the Right Pan channel. Save and reopen it (Preconditions, A new script's id): its id, used below as `<case 38 script id>`, is the last part of the scripter's URL.
2. Click the Right Pan lane in empty space, set Event Time 10, and choose Random.
3. **Pass:** the servo defaults: Range 0 to 100, Min move 10, Max move blank.
4. Set Min move 70.
5. **Pass:** no error under Min move. (Before T-027: "Min move must be a whole number from 1 to half the position range.")
6. Set Min move 101.
7. **Pass:** "Min move must be a whole number from 1 to the position range." under Min move, and Save does nothing. Set Min move 100: the error clears.
8. Set Min move 70 and save. Then save the script.
9. **Pass:** the save toast shows, with no 400. `sqlite3 $DB "SELECT time, end_time, data FROM script_events WHERE script_id = '<case 38 script id>'"` prints `100|150|` with `"minPos":0,"maxPos":100,"minMove":70,"maxMove":null`.
10. Reload the page and click the bar.
11. **Pass:** the bar's summary ends "· move ≥70% · speed unlimited". The dialog opens in Random with Start 10, End 15, Range 0 to 100, Min move 70 and Max move blank, and no errors. Close.
12. Upload the script from the Scripts page.
13. **Pass:** only "Script upload started!": the reply's `skipped` is `[]` (DevTools → Network, the `upload?id=…` request), the API log has no `skipping random span` line, and body acks.
14. **Fail:** an error at Min move 70 or 100, no error at 101, a 400 on save, a min move that doesn't survive the reload, or a span-skip warning on upload.

## Span handles

T-028: every bar has an 8 px handle inside each end, at every size, and both resize the span (`.docs/specs/20261205-1419-timeline-event-layers-design.md` § 1, Jeff 2026-12-05). A widened bar's end handle sits at its drawn end, past the span's true end; dragging it, the span's end jumps to the handle with the first move past 2 px, then follows the pointer, stopping where every edge drag stops (Jeff, option A). Every other edge drag moves the edge by the distance dragged, as in T-024.

- **Script.** The Span drag script (`<drag id>`), after case 34: reopen it from the Scripts page. Case 39 adds a span on its digital lane at 100 s, where nothing else is.
- **Times.** Read a time by opening the event (then Close). At the farthest zoom 1 px is 0.4 s; at the closest, 6 px is a 0.1 s step.
- **Each save.** "Save and check" means: save the script, reload the page, and run `sqlite3 $DB "SELECT time, end_time FROM script_events WHERE script_id = '<drag id>' ORDER BY time"`. The save toast shows (no 400), the span's row matches the times you read before the reload (in deciseconds), and the bar opens with them again. The reload opens at the closest zoom.
- **Console.** DevTools → Console open with "Preserve log". Any error is a fail.

### 39. Both handles work on a widened bar, and its end jumps to the handle

1. At the closest zoom, scroll to about 100 s. Click the digital lane in empty space at about 101 s, set Event Time 100, choose Random, set End 102, Min 0.02 and Max 1.5, and save. Save and check: the row is `1000|1020`.
2. **Pass:** the 2 s span is 120 px long: a handle inside each end, the icons just inside the start handle, then the grey line and the summary, all clear of the end handle.
3. Zoom to the farthest level and drag the scrollbar to the start.
4. **Pass:** the span is 5 px long, so its bar is drawn 56 px wide and greyed out past 102 s, with its dark true-end line drawn over the start handle (5 px in). The end handle is at the bar's drawn end (about 122.4 s), over the greyed-out part, at full strength. The resize cursor shows over each handle, and a grab hand between them, the greyed-out part included.
5. Press on the end handle and drag a little right. Release.
6. **Pass:** with the first move the greyed-out part disappears: the span's end jumped out to the handle and followed the pointer. Open the bar: Start 100, End past 122.4 s (where the handle was drawn), not a little past 102. Close. Save and check.
7. Zoom to the farthest level and drag the scrollbar to the start. Press on the end handle and drag left as far as you can. Release.
8. **Pass:** the end stops at 101.5 s: a span can't be shorter than its max gap (1.5 s). The bar is greyed out again past 101.5 s, its dark line over the start handle (about 4 px in), its end handle back at the drawn end. Save and check: `1000|1015`.
9. Zoom to the farthest level and drag the scrollbar to the start. Press on the start handle and drag a little left. Release.
10. **Pass:** only the start moves, earlier; the end stays at 101.5 s. Save and check.
11. Zoom to the farthest level and drag the scrollbar to the start. Press between the handles, on the greyed-out part, and drag a little either way. Release.
12. **Pass:** the whole span moves, keeping its length (End − Start as before). Save and check.
13. Zoom to the farthest level and drag the scrollbar to the start. Press the end handle and drag a little left, as if to shorten the span slightly. Release.
14. **Pass:** the span gets longer, not shorter: its end jumps out to near where the handle was drawn (Start + 22.4 s), well past its true end. This is option A: a leftward drag on a widened bar's end handle shortens the span only once the pointer has come back across most of the greyed-out part (about 48 px here), so a small slip adds about 20 s at this zoom (accepted, Jeff, 2026-12-07 walk). Save and check.
15. At the closest zoom, scroll to the span. Press on its end handle and drag a little right. Release.
16. **Pass:** the bar isn't widened at this zoom, so its end handle is at its true end, and only the end moves, later, by the distance dragged. Save and check, and `sqlite3 $DB "SELECT id FROM script_events WHERE end_time IS NOT NULL AND (end_time <= time OR time < 0 OR end_time > 6000)"` prints nothing.
17. **Fail:** a bar missing a handle at either zoom; a widened bar's end handle anywhere but its drawn end; an end-handle drag on a widened bar that moves the end from its true end (a little past 102 s at step 6); a click (a press with no drag) that changes a time; a span shorter than its max gap; a save that answers 400; a time that changes across a reload; or a console error.

## Stacks

T-029: wherever boxes on a lane overlap at the current zoom, an amber stripe runs along the lane's top, as wide as the overlap, without hovering (`.docs/specs/20261205-1419-timeline-event-layers-design.md` § 2–3, Jeff 2026-12-05). Overlaps that run together show as one stripe; boxes that only touch don't overlap. By default a point is above a bar, and of two points, or two bars, the later is on top. An event you drag (once it moves), add or edit in its dialog, or a copy (T-049), comes to the top and stays there until another comes above it. The order isn't saved: a reload goes back to the default. T-030: hovering anywhere over an overlap, over the boxes or the stripe, shows ▲ *n* of *m* ▼ at the lane's top (or just below the timeline header, when the lane's top is scrolled under it), centred on that overlap's stripe (§ 4). It covers every box on that stripe (its group), also where they don't all overlap each other (Jeff, 2026-12-08): *m* is how many boxes are on the stripe and *n* the place, counted in time order, of the one highest in the lane's order. Where a gap splits overlaps into two stripes, each has its own control, and a box over the gap is in both. On a busy lane zoomed far out, one stripe can run across much of the lane, so *m* can be large (accepted, Jeff 2026-12-08). ▲ brings up the next box in time order and ▼ the previous one, wrapping at either end. A press on the control, with any button and wherever it is let go, changes nothing else; only a left click on ▲ or ▼ changes the order.

- **Script.** The Span drag script, named **T-024 QA** on the QA copy (`<drag id>`): reopen it from the Scripts page. The steps add their own events at 300–480 s, where no lane had any: points on the **Right Pan** lane (the points lane), spans and points on **QA gpio**.
- **QA gpio's 5 s point.** Cases 49, 51 and 52 use its overlap with the 5.1 s span, which at the closest zoom needs the point at 5 s. If it isn't there (case 34 step 3 drags it left, off that overlap), open it (QA gpio's first point), set Event Time 5 and save, then Save and check (regression 1.3.0-RC.1).
- **Reuse what's there.** Where a case only needs boxes that overlap (the stripes, the order, the drags), use events already on the script instead of adding new ones, as long as they make the same overlap: adding isn't what those cases test (Jeff, 2026-12-07). Case 44 is the one where adding is tested.
- **Adding.** Click the lane in empty space, clear of every box (a click on a box opens that event instead), then type the Event Time the step gives. Several steps add an event where a box already is, so click beside it.
- **Which is on top.** Click inside the overlap, below the ▲▼ control that shows there (it covers the top 22 px of the lane, or of the part of it below the timeline header, and a click on it opens nothing), without moving the mouse: the dialog that opens is the box on top. Read its time, then Close. Closing changes nothing, the order included.
- **Saves and the console.** "Save and check" is as in Span handles: save the script, reload the page, and run `sqlite3 $DB "SELECT time, end_time FROM script_events WHERE script_id = '<drag id>' ORDER BY time"`. No 400, and the rows match the times you read before the reload (in deciseconds). DevTools → Console open with "Preserve log"; any error is a fail.

### 40. Two points half a second apart: a stripe over the overlap only, growing as you zoom out until the 310 s point joins

1. At the closest zoom, scroll to about 300 s. On Right Pan add points at 300 s, 300.5 s and 310 s (Adding: for 300.5 s, click beside the 300 s box).
2. **Pass:** an amber stripe along the lane's top over the part where the 300 s and 300.5 s boxes overlap, and nowhere else: none over the 310 s point. Which is on top: 300.5 s.
3. Zoom out one level at a time to the farthest, then back in to the closest.
4. **Pass:** out to the 6th level from the closest, the stripe widens a little with each level, always over the 300 s and 300.5 s boxes' overlap only. At the 7th the 310 s box reaches the 300.5 s box, and the stripe runs on over that overlap too, still one stripe, now as wide as the whole 300.5 s box; from there it keeps that width at every level out (the boxes keep their size). On the way back in it's the same in reverse: at the 6th the 310 s part goes, and the stripe narrows with each level after.

### 41. Two points at the same time: a stripe over the whole box

1. At the closest zoom, add a second point on Right Pan at 310 s.
2. **Pass:** the stripe covers the whole 310 s box, edge to edge. Save and check: two rows `3100|`.

### 42. A point on a span's end covers its end handle until the span is edited

1. On QA gpio, click at about 321 s, set Event Time 320, choose Random, set End 325 and save (Min 0.02, Max 1). Then add a point at 325 s (Single).
2. **Pass:** a stripe over the bar's end, half a box wide, and the point on top of the bar's end handle. Which is on top: the point (325).
3. Open the bar by clicking its middle, set Max to 0.9 and save.
4. **Pass:** the bar comes on top: the bar's end, its end handle included, shows over the point's left half, with a resize cursor over the handle. Which is on top: the bar (Start 320).
5. Drag the end handle a little left and release.
6. **Pass:** only the end moves, earlier; the stripe narrows, or goes once the bar's end is clear of the point's box. The bar stays on top.
7. Drag the point a little right, then left as far as it goes, and release.
8. **Pass:** the point stops on the span's end (a point can't sit inside a span) and is on top again: which is on top, the point. Save and check.

### 43. A dragged point's stripe follows it, and it ends on top

1. On Right Pan add points at 330 s and 333 s.
2. **Pass:** no stripe between them (3 s is 180 px at the closest zoom).
3. Press the 330 s point (the earlier one, on the left: the case checks that a dragged box ends on top though the default order would put it under) and drag it slowly right, across the 333 s point and past it; then back left until its box overlaps the 333 s box from the left side; release there.
4. **Pass:** the stripe appears as the boxes meet, moves with the overlap while you drag, goes once they're apart, and comes back on the way back. After the release the dragged point is on top, though it's the earlier of the two: which is on top, the dragged point (its time a little under 333 s). Save and check.

### 44. A point added where it overlaps another comes on top

1. On Right Pan add a point at 340 s, then one at 339.5 s.
2. **Pass:** a stripe over the overlap, and the new point is on top, though it's the earlier one: which is on top, 339.5 s.

### 45. A reload brings back the default order

1. Save the script and reload the page, changing nothing else.
2. **Pass:** the query's rows match what you saw, and every stripe is where it was. The order is the default again: which is on top at 339.5/340 s, 340 s; at case 43's pair, 333 s; at the 320 s span's end, the point (case 42 left it on the span's end), over the bar's end handle.

### 46. A widened bar's greyed-out part under the next bar shows a stripe, and the next bar's start handle is on top

1. On QA gpio add a span at 450 s ending 452 s, and another at 460 s ending 470 s (Random, Min 0.02, Max 1). Zoom to the farthest level.
2. **Pass:** the 450 s bar is drawn 56 px wide and greyed out past 452 s, its grey running on under the 460 s bar. An amber stripe runs from the 460 s bar's start to the end of the grey. The 460 s bar's start handle is drawn over the grey at full strength, with a resize cursor over it. Which is on top: the 460 s bar (Start 460).
3. **Fail, for every Stacks case:** a stripe where no boxes overlap or missing where they do; two stripes where overlaps run together, or one where they're apart; a stripe that lags a drag or stays after a zoom; a dragged, added or edited event that isn't on top afterwards; a click (a press with no drag) that reorders; a reload that keeps a changed order; a save that answers 400; or a console error.

### 47. The control over two points half a second apart: ▲ and ▼ swap them, and a press on it does nothing else

1. At the closest zoom, scroll to about 300 s. Hover the stripe over Right Pan's 300 s and 300.5 s points (case 40's), then move down onto the boxes, staying inside the overlap.
2. **Pass:** "▲ 2 of 2 ▼" at the lane's top, centred on the overlap, the first 2 in amber. It stays while the pointer is anywhere over the overlap, on the boxes too, over the lane directly under the control, and on the control itself, even past the overlap's ends: going straight from the boxes to ▲ or ▼, on a slant, it doesn't hide. Which is on top: 300.5 s.
3. Press ▲.
4. **Pass:** the 300 s point comes on top, and the control reads "1 of 2". Which is on top: 300 s. Press ▲ again: 300.5 s on top, "2 of 2". Press ▼ twice: "1 of 2", then "2 of 2" (it wraps).
5. On the control: a left click on its label, between the arrows; a press there dragged sideways; a press on ▲ let go on ▼; a press on ▲ dragged down onto the lane below the control and let go there; a press on ▲ dragged along the lane, well clear of the overlap, until the control hides, and let go; a middle-button press dragged sideways; a right click; and a middle and a right click on ▲. Hover the overlap again between each.
6. **Pass:** none of them opens a dialog, adds an event, moves a box or pans the timeline, and the count stays "2 of 2". (A right click on the control opens no menu either, the browser's own included, since T-049.)
7. Click the lane once in empty space, clear of the boxes.
8. **Pass:** the add dialog opens, as for any click on empty lane: no press on the control is left over to swallow it. Close it.

### 48. A point on a span's end: ▲ brings the bar up, and its end handle works

1. On QA gpio, hover the overlap at the 320 s span's end, where case 42's point sits on it (on the QA copy the span ends at 325 s, with the point at 325 s). Note the span's end and the point's time first (open each, read it, Close), or from the query.
2. **Pass:** "2 of 2", the point on top.
3. Press ▲.
4. **Pass:** the bar comes on top, its end handle over the point's left half, and the control reads "1 of 2".
5. Move down off the control onto the bar's end handle (a resize cursor), drag it left by less than half a second (under 30 px at the closest zoom), so the stripe stays (case 54 needs this overlap), and release.
6. **Pass:** only the span's end moves, earlier; the point stays where it was, and the bar stays on top. Save and check: the 320 s span's `end_time` is smaller than the end you noted, and the point's row is unchanged.

### 49. Stripes at the farthest zoom: the control covers every box on the stripe under the pointer, and only those

1. At the closest zoom, add points on Right Pan at 400 s, 415 s and 430 s (no events on the script lie at 400–430 s, and none make this shape). Zoom out to the farthest level.
2. **Pass:** two stripes with a gap between them: one where the 400 s and 415 s boxes overlap, one where the 415 s and 430 s boxes do.
3. Hover the left stripe.
4. **Pass:** "2 of 2". Press ▲ twice: "1 of 2" with 400 s on top, then "2 of 2" with 415 s on top. The 430 s point never comes up.
5. Move the pointer right along the middle of the lane, on the boxes below the control, across the gap, onto the 415 s and 430 s boxes' overlap.
6. **Pass:** the control stays while the pointer crosses the gap: at this zoom the gap (about 15 px) is under the control, which is 96 px wide. It moves onto the right overlap as soon as the pointer reaches it, reading "1 of 2": 415 s is on top there, because step 4 raised it. To press ▲, go straight up from the overlap onto the control, then left along the middle of the control to ▲: here ▲ sits above the left overlap, and crossing that overlap below the control moves the control back to it. Press ▲: 430 s on top, "2 of 2"; again: 415 s, "1 of 2". The 400 s point never comes up.
7. Move back left along the middle of the lane onto the left overlap, so the control shows there ("2 of 2"). Go straight up onto the control, then right along the middle of the control to ▼, which sits above the right overlap's boxes at this zoom, and press it.
8. **Pass:** the control stays on the left overlap the whole way and reads "1 of 2": 400 s on top. The 430 s point never comes up.
9. Scroll back to the start, still at the farthest zoom. Hover QA gpio's stripe at its left end, where the 5 s point, the 5.1 s span, the 20 s point and the 20.1 s span run together into one stripe, and move slowly right along the middle of the lane to the stripe's right end.
10. **Pass:** "3 of 4" the whole way, the control staying put over the stripe (at the lane's left edge), though two boxes overlap in some places and three in others. Go straight up onto the control, then left along the middle of the control to ▲ (the control sits at the lane's left edge, so straight up from the stripe's right end is ▼), and press ▲ four times: "4 of 4", "1 of 4", "2 of 4", "3 of 4". After each, the box that came up is drawn over the boxes it overlaps, below the control (the 5 s point's left end stays under the channel list): the 20.1 s bar, the 5 s point, the 5.1 s bar, then the 20 s point.

### 50. Three points at the same time: ▲ reaches each one

1. At the closest zoom, add a third point on Right Pan at 310 s, with Position 50 (case 41 left two there, both at Position 0).
2. Hover the 310 s box.
3. **Pass:** "3 of 3". Which is on top: the new point (Position 50).
4. Press ▲ three times, checking which is on top after each (read its Position, then Close).
5. **Pass:** the count goes "1 of 3", "2 of 3", "3 of 3". After the first two a Position 0 point is on top, and after the third the Position 50 one.

### 51. An overlap at an edge of the visible lanes: the control stays in view, on whole pixels

1. At the closest zoom, scroll so Right Pan's 300 s and 300.5 s overlap is half hidden under the channel list on the left. Hover its visible half.
2. **Pass:** the control shows whole, at the lane's left edge, none of it under the channel list.
3. Scroll so the overlap is half past the lane's right edge, under the vertical scrollbar. Hover its visible half.
4. **Pass:** the control shows whole, at the lane's right edge, clear of the scrollbar.
5. Make the browser window short enough that the lanes can scroll up and down by at least a row, and scroll back to about 5 s. Scroll the lanes down until the top third or so of QA gpio's lane, the top lane, is under the timeline header. Then hover the overlap at 5 s, where the 5 s point meets the 5.1 s span's start, below the header.
6. **Pass:** the control shows whole just below the timeline header, over the boxes, none of it under the header.
7. Scroll on down in small steps, by dragging the vertical scrollbar's thumb a little at a time (a wheel notch can move the lanes 25–60 px, past what this step looks at), moving the pointer back onto the overlap's visible part after each drag, until only a thin strip of QA gpio's lane shows.
8. **Pass:** the control hides while you drag the thumb. While the lane has room, the control stays just below the header. Once less of the lane shows than the control needs, it rests at the lane's bottom, partly under the header, and never over the next lane. Scroll back to the top: the control is back at the lane's top edge. Make the window tall again.
9. **Pass, wherever this case and the ones before it put the control, at 100% browser zoom when the page was loaded, on a 1× or 2× screen:** the straight top and bottom lines of its amber border are one sharp pixel, never a soft two-pixel line, and its text is sharp. (The round ends are always smoothed, and at a fractional scale such as 125% no line can be sharp. The control reads the screen's scale once, when the scripter opens: after a zoom change, reload first. If every line on the canvas is a little soft, not only the control's, widen or narrow the window by a pixel and look again: a scripter a fraction of a pixel wide or tall stretches the whole canvas by that fraction, PLAN.md Backlog.)

### 52. The control hides when the pointer leaves the overlap, during a drag or a pan, and on a resize

1. At the closest zoom, hover case 47's overlap so the control shows. Then, coming back over the overlap between each: move to empty lane space beside the boxes, clear of the control's width; and off the canvas, out of the scripter. Then each of these, from an overlap beside it:
   - **The channel list:** scroll so case 47's overlap is half under the channel list (as in case 51 step 1), hover its visible half, and move straight left onto the channel list.
   - **The timeline ruler:** scroll back to about 5 s and hover QA gpio's 5 s overlap (the top lane, right under the ruler), then move straight up onto the ruler.
   - **Past the canvas's right edge:** zoom out to the 30 s ruler (major ticks every 30 s), where case 47's two boxes nearly coincide and their overlap is about 55 px wide. Scroll so only 10–20 px of it shows left of the vertical scrollbar: the rest lies under the scrollbar and on past the canvas's edge, where the lanes run on unseen. Hover that sliver, so the control shows at the lane's right edge, then move straight right, at the overlap's height, over the scrollbar and on into the page's margin past the canvas. (If the scripter reaches the window's edge, with no margin, skip this one.) Zoom back to the closest after.
   - **A dialog over the lanes:** click empty lane space beside case 47's overlap, so the add dialog opens, and move the pointer over the dialog and the dimmed page around it, across where the overlap lies under it. Close the dialog.
   - **A resize:** with the pointer resting on case 47's overlap, press F12 to close the developer tools (docked in the window, not a separate one), so the scripter gets wider or taller; then F12 again to reopen them.
2. **Pass:** the control hides each time, and shows again when the pointer is back over the overlap (after the resize, on the next move over it). While the add dialog is open it never shows, wherever the pointer is. Past the canvas's right edge it doesn't come back at the lane's right edge once the pointer is off the scrollbar.
3. Press the 300.5 s box below the control and drag it a little right; keep the button down. Then drag it back to where it started (300.5 s again) and release.
4. **Pass:** the control hides as the drag starts and stays hidden while it lasts. After the release it shows again on the next move over the overlap.
5. With the window tall enough that every lane shows (the lanes can't scroll up and down), middle-press empty space on Channel 7's lane straight above case 47's overlap and, holding it, drag straight down onto the overlap on Right Pan. (A pan carries the timeline with the pointer, so it can't cross the overlap sideways.) Release, then move over the overlap. Then scroll so the overlap is near the middle of the lane, below the horizontal scrollbar's thumb; press the thumb and, holding it, move straight down onto the overlap.
6. **Pass:** no control during the pan or the thumb drag. After each release it shows again on the next move over the overlap.

### 53. A wheel zoom under a still pointer: the control follows the stripe under the pointer, or hides

1. At the closest zoom, hover case 47's overlap so the control shows. Without moving the mouse, Ctrl+wheel out one level at a time to the farthest, then back in.
2. **Pass:** after each zoom step, the control is on the stripe under the pointer, or hidden when no boxes overlap under the pointer. (A zoom keeps the scroll position, not the time under the pointer, so which boxes are there changes from step to step.) After a step, nudge the mouse a pixel: the control stays as it is, in the same place with the same count, or stays hidden. It is never left on a stripe away from the pointer, or where nothing overlaps.
3. Back at the closest zoom, hover the overlap, then rest the pointer on ▲ (above the 300 s box, left of the overlap). Without moving the mouse, Ctrl+wheel in: at the closest zoom nothing zooms.
4. **Pass:** the control stays, ▲ still under the pointer. Click it: 300 s comes on top, "1 of 2", as ▲ does.
5. Make the browser window short enough that the lanes can scroll up and down by at least half a row, but tall enough that Channel 7's line with Right Pan still shows, and scroll to the top. Rest the pointer on Channel 7's lane, about 20 px above its line with Right Pan, straight above case 47's overlap. Without moving the mouse, wheel down one notch.
6. **Pass:** Right Pan moves up under the pointer, and the control shows on its overlap, on Right Pan's lane, not on Channel 7's, reading "1 of 2" (step 4 brought 300 s up). Make the window tall again.

### 54. Raising is not saved: a reload brings back the default order

1. Hover the 320 s span's end and press ▲ (the bar on top, "1 of 2"). Then Save and check, changing nothing else.
2. **Pass:** no 400; the query's rows match the times you read, case 49's and 50's points included. The order is the default again: case 47's overlap reads "2 of 2" (300.5 s on top; case 53 left 300 s on top); at the 320 s span's end, the point is on top ("2 of 2"; step 1 put the bar on top); zoomed out to the farthest, case 49's right stripe reads "2 of 2" (430 s on top; case 49 left 415 s on top, "1 of 2").
3. **Fail, for every control case:** a control where no boxes overlap under the pointer, or one that stays after the pointer leaves the overlap; a count that doesn't match the boxes on the stripe under the pointer, where they can be told apart; ▲ or ▼ bringing up a box that isn't on that stripe, or skipping one; a press on the control that opens a dialog, adds an event, moves a box or pans; a control under the channel list or the scrollbar; a control during a drag or a pan; or a console error.

## Speed range

T-032: a servo span has a Speed row with Min and Max in place of Speed and Acceleration. Each move draws its speed from Min to Max; 0 and 0 is unlimited, otherwise 1 ≤ Min ≤ Max ≤ 255. A span's acceleration is always 0 (`.docs/specs/20261209-0745-random-span-speed-range-design.md`).

- **Script.** The Span drag script, **T-024 QA** (`<drag id>`), on the T-032 copy below: here `<drag id>` is its id on that copy, not the script cases 28–54 made in this walk. Its **Channel 7** lane holds three servo spans: 10–12 s, 14–14.2 s and 20–25 s. **CH 1 Relay** holds digital spans.
- **Database.** Case 57 needs a database still at m010 that holds servo spans saved before T-032, and this walk's copy isn't one: case 1 takes it straight to the newest migration. Use the m010 fixture saved at `.data/fixtures/span-t032-m010.sqlite3` on the dev machine (gitignored). It is the QA copy the walks before T-032 left at m010, which holds T-024 QA, taken from `/tmp/astros-span-upgrade` on 2026-12-14 (regression 1.3.0-RC.1). Work on a copy, since this build's first start migrates whatever it opens: `mkdir /tmp/astros-span-t032 && cp .data/fixtures/span-t032-m010.sqlite3 /tmp/astros-span-t032/database.sqlite3`, set `DB=/tmp/astros-span-t032/database.sqlite3` in the query shell, and check that `sqlite3 $DB "SELECT name FROM kysely_migration ORDER BY name DESC LIMIT 1"` prints `m010_add_maestro_release_ms`. Stop the walk's API; case 57 step 2 starts the built API on this copy, with `DATABASE_PATH=/tmp/astros-span-t032`.
- **Order.** Of these cases, run 57 first, before this build's API starts on the T-032 copy: its step 1 must happen while the copy is at m010. If the API started on it first, stop it, delete `/tmp/astros-span-t032` and make the copy again. Then run 55 before 56 (56 starts from 55's 20 and 60); 58 can run any time after 57.
- **Open tabs.** Reload every open AstrOs tab once this build is up. A tab loaded before it still has the old dialog: saving a script it loaded before this build writes its servo spans back in the old shape, as does any span saved from its old dialog, and those spans then skip at upload.

### 55. A speed range saves and reopens

1. Open T-024 QA and click the Channel 7 bar at 10 s.
2. **Pass:** the dialog opens in Random. The Speed row has Min and Max fields, and there is no Acceleration field.
3. Set Speed Min 20 and Max 60.
4. **Pass:** no error, and the hint adds "Fewer if the servo is slow."
5. Save, then save the script. Reload the page and click the bar at 10 s again.
6. **Pass:** Speed Min 20 and Max 60. Close.
7. `sqlite3 $DB "SELECT data FROM script_events WHERE script_id = '<drag id>' AND module_sub_type = 104 AND time = 100"`
8. **Pass:** the payload has `"minSpeed":20,"maxSpeed":60`, and no `"speed"` or `"acceleration"` key.
9. **Fail:** a 400 on save, speeds that don't survive the reload, or a stored `speed` or `acceleration`.

### 56. The speed rule

1. Click the Channel 7 bar at 10 s (Speed 20 and 60 after case 55).
2. Set each pair below, one at a time.
3. **Pass:** each pair shows "Speed must be 0 and 0 (unlimited), or whole numbers from 1 to 255 with min no more than max." under the Speed row, and on neither field alone. Save does nothing while it stands. The hint stays.

| Min | Max | Why |
|---|---|---|
| 0 | 50 | 0 (unlimited) only as a pair |
| 60 | 20 | min above max |
| 0 | 256 | past 255, and 0 not as a pair |

4. Set Min 1 and Max 255, then Min 0 and Max 0.
5. **Pass:** no error for either. Close, so the span keeps 20 and 60.
6. **Fail:** no error for a pair in the table, an error for 1 and 255 or 0 and 0, an error under one field, or a Save that closes the dialog while the error shows.

### 57. Saved spans carry over

1. Before the built API first starts on the T-032 copy (it is still at m010), give the Channel 7 span at 20 s an old speed and acceleration:
   `sqlite3 $DB "UPDATE script_events SET data = json_set(data, '$.speed', 30, '$.acceleration', 5) WHERE script_id = '<drag id>' AND module_sub_type = 104 AND time = 200 AND end_time = 250"`
2. Start the built API with `DATABASE_PATH=/tmp/astros-span-t032` and watch its log.
3. **Pass:** `Created pre-migration backup at /tmp/astros-span-t032/database.sqlite3.backup-m010_add_maestro_release_ms`, then `migration "m011_random_span_speed_range" was executed successfully` (and on a build with T-033, `migration "m012_script_channel_labels" was executed successfully` after it). No line names `m011_random_span_speed_range: left`.
4. `sqlite3 $DB "SELECT time, data FROM script_events WHERE script_id = '<drag id>' AND module_sub_type = 104 AND end_time IS NOT NULL ORDER BY time"`
5. **Pass:** every row ends `"minSpeed":…,"maxSpeed":…}` with no `"speed"` or `"acceleration"` key. The row at `200` has `"minSpeed":30,"maxSpeed":30`; the other Channel 7 spans and the CH 1 Relay spans have 0 and 0.
6. `sqlite3 $DB "SELECT count(*) FROM script_events WHERE module_sub_type = 104 AND end_time IS NULL AND data LIKE '%minSpeed%'"`
7. **Pass:** `0`. Points keep their own speed and acceleration.
8. Open T-024 QA and click the Channel 7 bar at 20 s.
9. **Pass:** Speed Min 30 and Max 30, no errors, and the hint adds "Fewer if the servo is slow." Close. The bar at 14 s opens with 0 and 0. Close.
10. **Fail:** a `Migration failed` line or read-only banner, an `m011` warning, a span row still holding `speed`, a point holding `minSpeed`, or a span that opens with blank speeds.

### 58. Joint bench with AstrOs.ESP T-014

Needs every board flashed with AstrOs.ESP T-014 firmware and the built API from this branch, with the bench's modules responding.

1. Open the **Short B** script. On its **Right Pan** lane, add a span: click the lane in empty space, set Event Time 5 and choose Random. Set End 25, Min 0.4 and Max 1.5, Range 0 to 100, Min move 20 with Max move blank, and Speed Min 20 and Max 80. Save, then save the script.
2. Upload Short B from the Scripts page, wait for the master's `Saved /sdcard/scripts/<id>`, and run it.
3. **Pass:** AstrOs.ESP QA case 13's step 2: `Random span started: Maestro M ch 1 servo, …, speed 20-80, accel 0`, moves that visibly vary in speed with none cut off, and `Queueing servo command => 1|0|M|1|pct|speed|0` speeds within 20–80.
4. Set the span's Speed to Min 0 and Max 0, save it and the script, re-upload and run it again.
5. **Pass:** case 13's step 3: `… speed 0-0, accel 0`, every `Queueing servo command` carries speed 0, and the moves run at full speed.
6. **Fail:** case 13's step 4. `Random span skipped (parse FIELD_COUNT): 6|…` with a 13-field command means the script was uploaded before the flash, or from a server without T-032: re-upload it. With a 14-field command it means the board isn't on T-014: flash it. A server log `skipping random span … minSpeed undefined is not an integer` means the span is in the old shape, saved from a tab opened before T-032 or by a hand edit: reload, reopen the span, set Speed, and save it and the script.

### 59. A servo bar's text ends with its speed (T-047)

Needs a script with a 12 s servo span (Min 0.4, Max 2, Range 20 to 100, Min move 15, Max move 60, Speed 0 and 0) on **Right Pan**, and GPIO spans on **RC Body GPIO 0** and **CH 1 Relay**. No boards.

1. Open the script in the scripter. It opens at the closest zoom (ticks 5 s apart).
2. **Pass:** Right Pan's bar ends "· speed unlimited". The two GPIO bars read "Random · toggle every … s" and show no speed.
3. Click Right Pan's bar, set Speed Min 20 and Max 60, and save the dialog.
4. **Pass:** the bar now reads "Random · every 0.4–2.0 s / pos 20–100% · move 15–60% · speed 20–60".
5. Click it again, set Speed Min 40 and Max 40, and save the dialog.
6. **Pass:** it ends "· speed 40", not "40–40".
7. Save the script and reload the page.
8. **Pass:** it still ends "· speed 40".
9. Zoom out one level at a time (the − button) until the ticks are 20 s apart.
10. **Pass:** the text wraps as the bar narrows. At 20 s ticks it no longer fits: its third line ends in "..." and the speed, being last, is cut.
11. **Fail:** a raw key such as `scripter_view.span_summary.speed_unlimited`, a "?" in the speed, or a speed on a GPIO bar.

## Edge cases covered by tests

- The dialogs (T-022; `AstrosServoEventModal.spec.ts`, `AstrosGpioEventModal.spec.ts`, `ScripterView.spans.spec.ts`):
  - An existing point switched to Random isn't blocked by itself, and an existing span opened with itself on the channel shows no overlap. The edited event's id is skipped by every check.
  - An off-grid start (12.06 s) is stored as 12.1 s, and the default max gap is cut to the length as stored (0.1 s, not 0.14 s).
  - Typed start and end are snapped to the 0.1 s grid on Save (12.04 → 12, 17.06 → 17.1). Gaps are rounded to whole ms (a 2.01 s gap saves as `2010`, not `2009.9999999999998`).
  - Single mode's overlap check judges the time Save writes: on the 0.1 s grid (9.96 next to a span ending at 10 s is allowed and saves as 10), and an emptied Event Time as 0 s (refused on a span at 0 s, saved as 0 s elsewhere, which is what the API stored before). A start emptied in Random comes back to Single the same way. Random counts an emptied time as no room.
  - An emptied Max move is blank (`null`), and any other emptied field is an error.
  - A Maestro digital span saves `isServo: false` with its other fields at 0 / `null`; an ESP GPIO span saves only the two gaps.
  - TEST mode has no switch and no overlap check.
  - Switching modes clears the "Event time cannot be larger…" error, and Random → Single brings an edited start back to Event Time.
  - Switching back to Random while Event Time still holds the start it was given (typed away and back counts) restores Random as it was left, edits included. A changed time gets the defaults from the new time. With no room at the time, Random stays unavailable even when the time is unchanged (`useRandomSpanForm.spec.ts`), so it can be chosen exactly when its radio is enabled.
  - A span saved with no payload (a hand edit) opens in Random with errors to fix, rather than failing to open. A stored servo value that is missing or not a number opens blank with its error, not as a 0 that Save would write. A missing max move is no maximum. One that isn't a number is an error, though its field shows blank next to a message that says blank is fine: type a number, or type one and delete it, to clear it.
  - Close in edit mode leaves the span as it was, in the dialog and through the scripter's store. An unchanged servo or ESP GPIO span saves with the payload it was loaded with, max move included, and Save is disabled exactly when it would write nothing.
  - A typed Event Time past 600 s is refused as before, judged before it is snapped: 600.04 gets "Event time cannot be larger…", not a save at 600.
  - The hint hides for an emptied start, end or max gap, a max gap of 0, an end past 600 s and a max gap longer than the span. It stays for a position, min move, max move, speed or overlap error, which the count doesn't use, and reads in the singular for one move.
  - The GPIO dialog writes nothing, and logs, for a sub-type with no span payload.
  - Every code a kind can report has a message in its dialog's group (`spanMessages.spec.ts`).
- The bar (T-023; `spanSummary.spec.ts`, `spanBarLayout.spec.ts`):
  - The summary comes from the real `enUS` strings, so a missing key fails the spec. Its kind comes from the lane, as the bar's icons do (T-024, Jeff 2026-12-05): a servo lane's span reads as a servo span, and a GPIO lane's (ESP GPIO or Maestro digital) as toggles, whatever the payload's `isServo` says; a lane of any other type reads "Random".
  - A servo summary ends with the speed (T-047): "speed 20–60", one speed as "speed 40", 0 and 0 as "speed unlimited". A GPIO lane's never shows one.
  - Both gaps in a range share the fewest decimals, from 1 to 3, that show each exactly: 0.1–1.0, 0.45–2.00, 0.125–0.500. A blank or missing max move reads "≥"; a value that isn't a number (a hand edit) reads "?", and so does every value of a span with no payload.
  - A bar's left edge is its start, with no centring, and its span is (end − start) / 600 × the timeline's width long at each zoom. A span ending at 600 s has its true end at the timeline's edge; a short one is drawn on past it, into the room the timeline scrolls past its end. A bar is drawn at least 56 px wide (T-028: two 8 px handles and the 40 px icon zone), keeping its span's own length for the true-end mark. An end before the start, or one that isn't a number, has no length, not a negative one or NaN, and draws at the minimum.
  - The handles and the icons always fit. The grey line beside the icons needs 64 px, and the summary 96 px (T-028: both 8 px clear of the end handle). The band runs from max position (top) to min position, and positions outside 0–100 % are clamped. A range that isn't two finite numbers with the min below the max draws no band: a min at or above the max (0–0 among them), or a position that isn't a number.
  - A summary wrapped past three lines keeps two and cuts the rest onto the third, ending in "..." with no space before it (`limitLines`). A gap that isn't whole ms (a hand edit) is read as the whole ms the API sends: 2009.9999999999998 ms reads 2.01 s.
  - The timeline (`useEventBoxes.spec.ts`, with stand-in boxes): a span gets a bar and a point a box, and an event with no `endTime` is a point. A bar is built for the current width and its lane's type, and goes in by the default order: under the points, each kind in time order (T-029). An edit that turns a point into a span, or back, swaps the box in the same slot, on the same lane type, and destroys the old one; a point box made that way still starts no drag while the timeline pans. A zoom resizes every channel's bars. Removing a span or its channel destroys only its bars and boxes. A middle or right tap on a bar or a point box opens nothing but still stops the row adding an event. A left tap opens it, unless it is the release of its own drag or of a press the event menu took (T-049): then the drag flag swallows it, and is cleared (T-024).
  - The scroll range: the timeline scrolls 72 px past its end at every zoom level (56 px before T-028). `timelineScroll.spec.ts` works the arithmetic: scrolled to the end, on 1366, 1828 and 2560 px canvases, the latest span (599.9–600 s, drawn 56 px, with its border) and a point box at 600 s fit left of the vertical scrollbar. `timelineScroll.contract.spec.ts` reads `AstrosPixiView.vue` and checks each of its nine horizontal scroll ranges is sized with `timelineScrollWidth`, and that every scroll position is mapped with a max scroll from `calculateMaxScroll`, not one worked out by hand. `pixiSpanEvent.spec.ts` checks the real bar's border ends inside the room (1556.75 px of 1557 at the farthest zoom). The view itself is checked by hand: case 23 steps 7–11, the scrollbar and a middle-button drag.
  - The bar itself (`pixiSpanEvent.spec.ts`, the real class with text measuring and icon loads stubbed): its place and width; what shows when a 5 s span is 12.5 px (drawn 56 px, greyed out past its true end, with only the true length filled, a line at the true end, and the greyed-out part under the border), 75 px and 300 px; a bar at the minimum width laid out again, without stacking old drawings, when only its span's length changes; a zoom across the minimum in each direction, showing or dropping the greyed-out part, the line, the divider and the summary, with the band kept; the greyed-out part's look (the box colour, see-through, full height) and the line's (as the border, full height); the parts' drawing order on servo and GPIO lanes (since T-028 the true-end line has its own layer over the handles, so a span under 8 px or 48–55 px on screen still shows its end); a span with no length, greyed out all the way; a rebuild after a zoom, at the zoom's scale; the wrapped summary's room; the band's bounds (across the icon zone, from the start handle to the divider, at every width); the handles (T-028: at x 0 and at the drawn width less 8, so a widened bar's end handle is at its drawn end, over the greyed-out part at full strength; placed again by a zoom and a rebuild; filled the bar's full height inside the border, with the grip's two lines centred); the icons for each lane, centred in the icon zone after the start handle; `drawnEndS()` (a widened bar's drawn end in seconds, the span's end otherwise, following a zoom); and the tap. An icon load in flight during a rebuild or a destroy adds nothing; a failed load, or one Pixi resolves as nothing, is logged by name. A destroy, as `useEventBoxes` and a row's cascade do it (`{ children: true }`) or as `destroy(true)`, and a rebuild free the drawings' GPU data but not the icons' textures, which every bar and box shares through the Assets cache. A destroyed bar ignores a zoom, a rebuild and a second destroy.
- The drags (T-024; `useEventBoxes.spec.ts` with stand-in boxes, `useEventBoxes.realBar.spec.ts` with the real bar (T-028), `pixiSpanEvent.spec.ts`, `spanRules.spec.ts`):
  - A press moves nothing until the pointer is past 2 px, at the farthest zoom too, and its tap opens the event; past 2 px the event follows the whole distance, back again included. The drag flag outlives the release just long enough for the release's own tap, which Pixi sends right after it: on the box or bar the flag swallows the tap. Then it clears, 50 ms after the release, also after a drag whose only move past 2 px is the release; the next press that starts a drag cancels an earlier drag's clearing, and a click on a box while that flag is pending still opens it. A row reads the same flag and adds nothing, but no spec drives the row: that half is checked by hand, with drags stopped short of the pointer and released over their own row (cases 28 and 33: no dialog opens), and the flag's clearing by the first click after a drop (case 25 step 9, case 34).
  - Each move is judged from the press: a body drag passes `clampSpanMove` the length as stored and writes the end on the 0.1 s grid (10.04–15.06 s moved 1 s is 11–16.1 s; 5–5.2 s moved to 0.1 s ends at 0.3 s, not 0.30000000000000004). An edge drag gives `clampSpanEdge` the span as it was at the press, so a span stored shorter than its gaps can grow and go back to its own length, and a gap that isn't a number lets it grow but never shrink (`spanEdgeMinLengthS`).
  - A point on a lane with spans goes through `clampPointTime`; on a lane without, it moves as before, past other points, from 0 to 600, on the 0.1 s grid. Like a bar, it drags on a left press only (T-049; any button before).
  - A bar drags on a left press only, so a middle-button press goes on to pan the timeline, and none starts while the timeline pans. The edge zones are the 8 px handles (`SPAN_EDGE_ZONE_PX` is `SPAN_HANDLE_WIDTH`), judged on the drawn width at the current zoom, at every size (T-028): a widened bar's end handle is at its drawn end, and everything between the handles, the greyed-out part included, is body; a width that isn't a finite number above 0 is all body. The cursor shows grab, or ew-resize over a handle, and is left alone while a button is held. An end-handle drag moves the end from the handle's place, read once at the press (`drawnEndS`): on a widened bar that's the drawn end, so the end jumps there with the first move past 2 px (Jeff, option A). Every other edge drag moves from the edge itself, and a body drag keeps the length as stored. At the farthest zoom, a span [10, 12] dragged by its end handle 3 px ends at 33.6 s, also when released there with no move between, stops on a point at 30 s, shrinks to its max gap and no further; a span stored ending before it starts, or a drawn end that isn't a finite number (`drawnEndS` gives NaN), stops the drag and logs. A widened bar near 600 s, drawn past it, holds the end at 600 s until the pointer is more than its greyed-out width back. `useEventBoxes.realBar.spec.ts` runs the real bar through the composable: the bar is laid out again as the end-handle drag goes (no longer widened at 33.6 s, widened again at 31.2 s with its true end marked), the drawn end is read at the zoom the bar was last laid out at, and a span an edit turned into a point stops the drag.
  - The release is judged as one last move, so an event lands where the button is let go even when no move got there (the pointer was below the rows or above the canvas), still stopping at the boundary; a release within 2 px of the press, with no move between, is still a click. After the release, a move changes nothing and a second release does nothing. The stage's `pointerupoutside` passes the release point, checked by hand in case 33 step 7: released below the rows and above the canvas, where no move got there. Over the channel list (case 31 step 3, case 33 step 5) the moves already reach the drag, so those steps can't tell whether `pointerup` passes it.
  - A clamp that throws (a data bug, such as an event time that isn't a number) stops the drag where the last move left it, logs once with the event's and channel's ids, and the release cleans up as usual, without moving it, and still clears the drag flag. On a lane without spans, a point's stored time or pointer that isn't a number does the same, instead of storing NaN.
- The layers (T-029; `laneLayers.spec.ts`, `useEventBoxes.layers.spec.ts` with the real boxes, text measuring and icon loads stubbed, and `laneLayers.contract.spec.ts`, which reads `AstrosPixiView.vue`):
  - The overlap stretches come from one sort of the boxes' ends and a sweep: boxes that only touch don't overlap, in either order given, also where one ends as another starts under a third; a stretch's boxes are in time order (by start, not by where the box begins on screen), ties in the order given; a box with no width, a right before its left, or a left or right that isn't a finite number covers nothing. A thousand boxes in a chain give 999 stretches, and `stretchAt` finds each of them. Stretches that touch join into one stripe, and any gap, however narrow, keeps them apart; `stretchAt` takes a stretch's left end and not its right.
  - The default order: a bar under a point whatever their times, the earlier of two of a kind below, and a tie above (the newer box on top). A new box goes directly above the topmost box it doesn't go below, scanning from the top, so a raised box keeps its place, and a later point goes above it even when it's earlier than one below. A new top box goes under a child already above the boxes. A box an edit replaced goes in by the default order, not by where the old box was.
  - The stripes graphic is the row's second child, directly above the background and under anything already on the row, takes no pointer events, is one per lane, stays when the lane's last box goes, and is destroyed with the lane; a channel removed and added back gets a new one. Each stripe is drawn amber, 5 px tall from y 0. A lane whose first add threw after making its stripes graphic still loses it when its channel goes. The stretches are in the row's own pixels, wherever the timeline is scrolled; a box is taken as drawn, a widened bar's greyed-out tail included, and its edges are snapped to 1/1024 px, so boxes that only touch (points 1 s apart at the closest zoom, a span ending where the next starts) stay apart despite rounding. They are worked out again on an add, a remove, a zoom, a replaced box, a bar rebuilt in place and every drag move, a bar's end-handle drag included, and a stretch's ids change when a box joins it though its stripe doesn't; tied ids stay in the order the boxes were added, whatever the layer order. The graphic is redrawn only when a stripe changes, at either end.
  - Raising a box puts it directly above the topmost other box, so a child above the boxes stays above them; the top box stays put; an unknown event or lane does nothing. A zoom keeps a raised order. A raise of a tracked box that isn't on its row is logged. A drag raises its box once it moves past 2 px (also on a move that stops the drag with a throw), a bar's end-handle drag included, and a 2 px press and release, a click on a bar or a middle-button pan across one leaves the order alone. A release whose move throws still ends the drag. The view raises an event added or edited in the dialog, after its box is added or rebuilt, and adds a loaded channel's events without raising them; it calls `raiseEventBox` nowhere else, and hands it to the ▲▼ control (T-030).
- The ▲▼ control (T-030; `laneLayers.spec.ts`, `useLayerControl.spec.ts` with fakes for the lanes and the view, `pixiLayerControl.spec.ts` with the real class and text measuring stubbed, `useEventBoxes.layers.spec.ts`, and `laneLayers.contract.spec.ts`):
  - The groups (Jeff, 2026-12-08): one for each stripe, with every box in any of its stretches, in time order (not in the order the boxes first appear on screen), ties in the order given, also across stretches; a gap between stripes splits a group, and a box over it is in both; the groups span exactly the stripes drawn; a thousand touching boxes make one group; a lane holding one id twice throws; `groupAt` takes a group's left end and not its right. `useEventBoxes` works them out from the boxes each refresh found (an add, a remove, a zoom, and a box joining or leaving an overlap whose stripe stays the same), up to date when the layers callback runs, and replaces its array rather than changing it.
  - *n* is the place, in time order, of the box highest in the lane's order, ignoring boxes outside the group; ▲ and ▼ pick the next and the previous, wrapping. Both throw when the lane's order holds none of the group's boxes. The control is centred on the part of the stripe inside the visible lane, then kept inside it; a lane narrower than the control keeps the control's left end in view.
  - The hover: the group under the pointer, the control staying put along its stripe where the boxes under the pointer change ("3 of 4" over QA gpio's cluster), moving to the next group as the pointer crosses a gap, on another lane too; nothing redrawn on a move within the group, even when a refresh handed out equal groups. On the control, and over the lane directly under it, it keeps its group and the pointer's last x in it (the way up to ▲ or ▼ from a narrow overlap), but hides there during a drag or a pan, forgetting the group (a box press whose first move lands on the control, let go there, sent its tap to the row, which adds an event; a hand can't make that first move land there reliably, so no QA case covers it); a group under the pointer there still takes over, and past the control, or on another lane, it hides. It shows again where the group's stripe changed at either end with the same boxes, and when the group's boxes change at the same place. A later change is read again at the pointer's last x over the group, not at the group's left end, also after a press on ▲. A place that isn't a number throws (the view's guard logs it and hides) and leaves nothing counted as shown. It hides while a drag or a pan is in progress, when the pointer leaves its lane (not another lane), and shows again on the next move after.
  - Cycling: three points at the same time are each reached once, *n* going 1, 2, 3; ▲ reaches every box of a group, one not under the pointer included, and goes round QA gpio's cluster in time order; across the gap between stripes, only the group under the pointer comes up. ▲ and ▼ read the group again first, so a box deleted since is never raised, and the control hides when no boxes overlap at the pointer any more; after the raise they read the lane again, so the control shows the group as the raise left it. A raise that calls back and finds no overlap leaves the control hidden.
  - A lane that changes under a still pointer (a box removed, the order changed, the group moved): the control shows the group at the pointer's last x on that lane again, with the new *n*, *m* and place, or hides; a change on another lane, or while hidden, does nothing, and one during a drag or a pan hides it.
  - The control itself, with presses sent through a real Pixi `EventBoundary`: a press on its background or either button, on any button, reaches nothing under it, and neither does the tap of a press let go on another part of it (▲ on ▼, say). Let go off the control, on its lane or a box in its row, also after it hid, the tap Pixi sends to the row comes while the control holds the press (`ownsPress`), which the view's add path reads (the contract spec). It lets go once the release has been dispatched, wherever it ended (its row, another row, off the canvas), when the browser cancels the press, or when it is destroyed, and each let-go takes the press's window listeners away; a release can't let go of a later press. A release the page never sees (the window loses focus mid-press, say) ends at the next press anywhere, so that press's tap is the lane's, also when it comes before the release's let-go has run. With the DOM events dispatched as a browser does (Pixi's canvas `pointerdown` and window `pointerup` capture listeners), a press on ▲ let go on the lane is still held when the row's tap comes: the control's window listeners must be capture listeners, or the press's own `pointerdown`, bubbling to window, would let it go. ▲ and ▼ act on a left tap only. Pixi's own hit test, with the transforms a render works out: ▲ and ▼ take the pointer over their whole 22 × 20 px, and the label between them and the margins are the control's, not the row's. Once destroyed it refuses to show (it throws) and stays out of the row. It goes in a row as the last child (moved to the end of a row it is already in), 2 px down; where the row's top is under the timeline header, 2 px below the header, but no lower than the row's bottom allows (74 px down a 96 px row). It lands on whole device pixels wherever the lanes are scrolled (half canvas pixels on a 2× screen), its border inside its edge and its texts snapped to device pixels. It leaves its row on hide, and is still whole after a row it was hidden from is destroyed. *n* is drawn on its own in amber, the rest in white, wherever the translation puts it, even where *m*'s digits hold *n*; a translation that shows *n* twice gets the real *n* in both places; a label without *n* is drawn whole, in white. The text comes from the real `scripter_view.layer_position`. The label is centred, and a long one is scaled down to fit between the buttons.
  - `useEventBoxes` says a drag is in progress from its press (a click's included, on a point or a bar) to its release, but not for a middle-button press on a bar or a point. It calls the layers callback at the end of every refresh (an add, a remove, a rebuild in place, a position update that changes no stripe, a zoom), once for a drag's first move after the raise, and after `raiseEventBox`, but not for a raise of an unknown event or of a box off its row. The view hides the control before removing a channel destroys its row, and on unmount before the rows go, then destroys it. Read from the view's source, with its line comments taken out first (so code commented out doesn't count): the lanes' groups (not their stretches, which have a group's fields; the group's brand makes handing them over a type error, which only the build sees) and the header's bottom, the rows' height and the renderer's resolution it gives the control; `showAt` throwing for a channel with no row; the hide on a resize, and on a zoom once it is sure to happen; every `pointermove` fed to the walk with the element under the pointer; the walk, which hides when that element isn't the canvas (Pixi hears moves anywhere on the page, and the rows run past the canvas's edges and under dialogs), then walks up from the pointer's target (the control keeps its boxes, or hides during a drag or a pan; a lane shows its overlap; anything else hides); the rows' `pointerleave`; the `pointerleave` of the canvas's box (the scripter's container, which the canvas fills), which hides the control and drops a waiting re-hover, and is removed on unmount; `isBusy`'s four terms (a box drag, a pan, either scrollbar's thumb); the re-hover after a wheel that moved the lanes, at Pixi's latest pointer, after the render, once per render however many wheel steps came first, and not after the pointer left the canvas's box; the row's add path skipping the control's taps; the visible lanes throwing when there is no app, and the re-hover reading the renderer inside its guard; and one guard on every way in that can show the control (the layers callback, ▲ and ▼, the hover and the wheel's re-hover) that logs each failure once (by where it happened and its message) and hides the control. The spec fails if the view's source ever has a `//` in a string or a block comment, which its comment stripping would misread. By hand only (cases 47, 49 and 51–53): those in the running app, a dialog over the lanes, the page past the canvas's edge and either scrollbar's thumb drag included, and the hover again after a wheel zoom or scroll, once the lanes are drawn where it moved them, with none at the zoom limit.
- The swap (T-025; `useEventConverter.spec.ts`, `scripter.spec.ts`):
  - Each direction keeps a span's times and gaps. GPIO → Maestro writes the target's channel number, `isServo: false` and the other fields at 0 / `null`. Maestro → GPIO keeps only the two gaps, even from a span whose position fields aren't 0. In a mixed lane each event converts by its own kind, and a GPIO span comes back unchanged after a swap there and back.
  - The map and every event object come back rewritten, not copied, so the timeline's boxes see the change. Through the store's `swapChannels` too, to an unused channel and when two lanes trade channels: the objects the timeline was handed are still the lane's, rewritten.
  - A missing payload (only a hand edit makes one) throws before any event is rewritten, so the valid point listed before it is left as it was. A payload of the wrong shape isn't checked (PLAN.md Backlog).
  - Through the store (`scripter.spec.ts`): a swap there and back brings the held objects back as they started, a move written to a held object after a swap is what Save sends, and the freed channel is offered again while the taken one isn't.
  - A servo span on a lane swapped to another Maestro servo channel passes through unchanged, and every span is checked for `isServo`, not only the first. An event with no `endTime` property converts as a point, in both directions.
  - A lane holding a span throws without converting anything when it would reach a Maestro servo channel, or when a Maestro span's payload says `isServo: true`. A point listed before the span is left untouched too. A lane of points still converts to a servo channel, as before.
  - Any other pair (a PWM board, say) still throws: the span error for a lane with a span, "not supported" for points. Swapping within a sub-type passes the lane through as it is.
- The min move bound (T-027; `spanRules.spec.ts`, `AstrosServoEventModal.spec.ts`, `random_span_validation.test.ts`, `script_converter.test.ts`): a min move up to the whole position range is valid, past half included, and one more is refused, on an even and an odd range, in the dialog and in the converter. In the converter, a range of 0 refuses every min move, 1 included (the dialog refuses it as a position error), and a `NaN` min move breaks the range rule as well as the integer rule. The dialog saves Min move 70 on 0–100 with no error and refuses 61 on 20–80, which is under the inputs' 100. The converter's broken servo-span tests share one fixture (`brokenServoSpan`), and the `SPAN_PARAMETERS_INVALID` test proves it is still broken.
- Every validation range in `.docs/protocol.md` § C has a boundary pair (`random_span_validation.test.ts`).
- Gaps and span lengths are rounded to whole ms before validation and sending: a 2.01 s gap is sent as `2010`, and a 16.1 → 16.2 s span with a 100 ms min gap is valid (`script_converter.test.ts`).
- A span is skipped with a warning, and other locations still convert, when (`script_converter.test.ts`; the code each case maps to follows it, and the `skippedSpans` tests pin at least one case per code):
  - its payload is `null` or not an object (`SPAN_PAYLOAD_INVALID`; `null`, a string and a number are each pinned);
  - its GPIO channel, UART module or Maestro channel setting is missing, or its Maestro channel is disabled (`SPAN_CHANNEL_NOT_FOUND`);
  - its GPIO channel number or UART index is not an integer ≥ 0 (`SPAN_CHANNEL_NOT_FOUND`: module config, fixed on the Modules page);
  - its Maestro channel is still `-1`, or missing from the payload (`SPAN_PARAMETERS_INVALID`);
  - its sub-type has no span payload (`SPAN_UNSUPPORTED_SUBTYPE`; only a script passed to the converter directly, as the unit test does, reaches it: `readScriptEvents` drops such rows on load (case 6), so no upload reports it).
- `skippedSpans()` reports every skipped span in the script, nothing for a valid one, nothing left over from the previous conversion (whose commands are checked, so a refusal can't pass for "nothing skipped"), and nothing when the upload is refused (T-026: nothing is sent then); a list already read is not changed by the next conversion (`script_converter.test.ts`). A span on a disabled GPIO or Maestro channel is skipped with `GPIO channel <n> (<id>) is disabled` or `Maestro channel <n> (<id>) is disabled` and reports `SPAN_CHANNEL_NOT_FOUND`, through the real repository too (`script_converter.test.ts`, `script_converter.integration.test.ts`). The upload reply carries the list, `[]` when nothing was skipped, the upload still goes out (with the span's command when nothing was skipped), and the warn line keeps the detail (`api_server.script_upload.test.ts`).
- Vue warns only when `skipped` isn't empty, on the Scripts page and in the Test modal: `SPAN_CHANNEL_NOT_FOUND` spans get the "channel is disabled or can't be found" warning with their own count, and every other code, including one Vue doesn't know, the "open the script" warning; a reply without `skipped`, an empty reply or a `skipped` that isn't an array counts as none. A failed upload shows the upload error on the Scripts page and Failed for each assigned location in the Test modal (an unassigned one keeps Not Assigned), with no warning (`scripts.spec.ts`, `ScriptsView.upload.spec.ts`, `AstrosScriptTestModal.spec.ts`). Vue's `SpanSkipReason` matches the API's codes (`spanSkipReason.spec.ts`).
- A span whose end is before its start, `NaN` or `Infinity` counts as ending at its start, and an event with a `NaN` start is left out of the script's end, so one bad row can't extend or poison the other locations' end buffers; the bad row's own controller still gets a `NaN` delta (PLAN.md Backlog: non-finite event times) (`script_converter.test.ts`).
- A span whose payload throws on conversion (JSON such as `{"toString": 1, "valueOf": 1}` in a field) is skipped with `unexpected error: …` instead of refusing the upload, and reported as `SPAN_CONVERSION_ERROR` (`script_converter.test.ts`).
- Spans and points sharing a start time: only the last command of the group in wire order carries the delta, a skipped span in the group carries `0`, and a span followed by a point sends the delta to the point, not its span length (`script_converter.test.ts`).
- Save → load → convert through a real in-memory database gives the expected strings: the GPIO channel lookup, a disabled GPIO channel, the save's `-1` → channel-number overwrite, and a Maestro channel stored as servo or as digital all match what the repository actually returns (`script_converter.integration.test.ts`).
- A digital payload on a servo channel is validated as servo and skipped when its servo fields are missing (`script_converter.test.ts`).
- A Maestro point whose `position` is missing, `null`, `""` or `NaN` refuses the upload as `SCRIPT_EVENT_INVALID` instead of reaching the controller as `undefined` (T-026; T-008 sent it as a no-op and played the rest) (`script_converter.test.ts`).
- A client that omits `endTime` (for example a browser tab loaded before the upgrade) saves point events: `end_time` is stored NULL and reads back `null` (`script_repository.test.ts`).
- Saving a span on a sub-type with no span payload fails the whole save and leaves the stored script as it was (`script_repository.test.ts`).
- Save validation (T-009, `script_repository.test.ts`): each rule refuses with its exact message and writes nothing (stored rows and name unchanged):
  - a sub-type without span support;
  - a sub-type other than the stored channel's (the request body's `moduleChannel` is ignored), or a channel missing from the database;
  - an `endTime` of `'5'`, `''`, `true`, `NaN` or `Infinity`, or one at or before `time`;
  - a span outside 0–600 s: a start of −1, `-Infinity` or a string, or an end of 600.1. A span from 0 to exactly 600 s is saved.
  - The order and range checks judge the times as stored (whole deciseconds): a span from 0.05 to 0.14 s, which would store as 0.1 → 0.1 and then block every later save of the script, is refused with `(0.1 s), got 0.1 s`; an end of 600.04 stores as 600, and a start of −0.04 or −0.05 as 0, and they are saved; a start of −0.06 is refused as `-0.1`.
  - a span without a `time` (rule 4, `(NaN s)`), and a bad span between two valid ones (every span is checked, not just the first).
  - a value `Number()` and `String()` throw on (JSON with a `"toString"` key, or an array holding one) still gets a 400, not a 500: as a start, rule 4's `(NaN s)`; as a sub-type, rule 1; as a channel type, not found, with any id (a type that matches no case is not looked up); as the event, script channel or script id, the span's own refusal. The sub-type and channel messages, and the log line's ids, show the value as JSON. On a known channel type, an id SQLite can't bind still fails the lookup (a 500, below).
  - Rule order is pinned: sub-type before channel, sub-type before `endTime`, not-found and mismatch before `endTime`, order before range.
  - Each refusal logs `ScriptRepository.validateScriptSpans: refusing event <id> on channel <id> in script <id>: <reason>` at error; accepted saves log no error.
- A channel read that fails for any reason but a missing row propagates (a 500), rather than coming back as a 400 "channel not found"; a span on a channel type the server doesn't load (`PwmChannel`) is refused as not found, while a points-only channel of that type saves and reads back; a span rule 1 refuses doesn't look up its channel, so even a channel id SQLite can't bind gets rule 1's 400 (`script_repository.test.ts`).
- Kangaroo and I2C script channels load their stored channels (`script_repository.test.ts`).
- A write that fails inside the save's transaction rolls the whole save back (`script_repository.test.ts`).
- Point events are never refused: `endTime` null or omitted, `time` 0 or 700, a sub-type other than its channel's, or a channel missing from the database, which a points-only channel is not even looked up for (`script_repository.test.ts`).
- A hand-coded span whose sub-type is not its channel's is dropped on load and deleted by the next save; with unreadable `data` it fails the read instead (`script_repository.test.ts`).
- A Maestro span's `isServo` is overwritten on save from the stored channel, in both directions and even when the request's `moduleChannel` says otherwise; a Maestro point's is not (`script_repository.test.ts`).
- `PUT /api/scripts/` answers exactly one response: 400 with the reason for a refusal (a warning with the script id; no controller error log carries the refusal), or `500 Internal server error` for anything else (an error log with the script id) (`scripts_controller.test.ts`).
- A span row with an unknown sub-type or unreadable `data` fails the script read, as a point row does, rather than being dropped (`script_repository.test.ts` covers the sub-type).
- A crash between migration 9's `ALTER TABLE` and Kysely's migration record: the next boot re-runs `up`, which finds the column and does nothing (`migration_9.test.ts`).
- Rolling `migration_9` back drops the column and keeps the rest of each row (`migration_9.test.ts`).
- The speed range (T-032):
  - The rule, with the same pairs in Vue (`spanRules.spec.ts`) and the API (`random_span_validation.test.ts`): 0 and 0, 1 and 1, 20 and 60, 1 and 255, and 255 and 255 pass; 0 and 50, 50 and 0, 60 and 20, 1 and 256, 256 and 256, and −1 and 5 fail, reported once; a blank, `NaN` or fractional Min or Max fails in Vue, and a fractional or missing one in the API. `spanRules.contract.spec.ts` reads the API's `MAX_MOTION`. A non-integer speed reports only the integer rule.
  - The form (`useRandomSpanForm.spec.ts`, `AstrosServoEventModal.spec.ts`): a new span is 0 and 0; 20 and 60 load and save back with no `speed` or `acceleration` key; an old-shape span opens with blank speeds, the speed error and Save disabled, without throwing; the slow note is off for 0 and 0, and on when either speed is non-zero, each on its own; the speed inputs are labelled Min then Max under the Speed legend; the speed error shows its own text under the Speed row and leaves the hint up.
  - The GPIO dialog's save and the swaps (`AstrosGpioEventModal.spec.ts`, `useEventConverter.spec.ts`): a Maestro digital span is written with `minSpeed: 0, maxSpeed: 0`.
  - The converter (`script_converter.test.ts`): a servo span sends 14 fields ending `|minSpeed|maxSpeed|0;`, and a digital one seven `0`s after the gaps. An old-shape servo payload (`speed`, no `minSpeed`) is skipped as `SPAN_PARAMETERS_INVALID`, naming `minSpeed`; an old-shape digital one still plays as seven `0`s. Through the real repository (`script_converter.integration.test.ts`), a saved 25 and 70 sends `|25|70|0;`.
  - The migration (`m011_random_span_speed_range.test.ts`, through the real `Migrator`): it runs right after m010; a servo span gets Min = Max = its old speed (0 when missing) and loses `speed` and `acceleration`, keeping every other key; a speed that breaks the rule (300, `"fast"`) is copied as it is, for the converter to skip; points and GPIO spans are untouched; a re-run leaves converted rows alone, 0 and 0 included; unreadable or non-object data is left and named, with its script, in one warning; a failing update rolls every row back; `down` restores the old shape with Min as the speed and leaves a span without `minSpeed` alone.
