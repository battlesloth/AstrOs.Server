# QA: Scripter repair wizard

Opening a script whose channels are disabled, missing (module deleted) or
switched servo↔digital shows a wizard that reassigns or removes each broken
channel (spec `.docs/specs/20261202-1059-scripter-repair-wizard-design.md`;
PLAN.md § Scripter repair wizard, T-033–T-038). T-033 saves a label on each
script channel, its channel's name, location and module name, so the wizard can
still name a channel after its module is deleted (case 1). T-034 sends each
script channel's state with the script, and the scripter's load returns a
channel whose module was deleted rather than failing (case 2).

## Preconditions

- Run these from the repo root. Work on a **fresh copy** of the QA database,
  never the real one or the bench's. The latest walk copy is
  `/tmp/astros-t015/database.sqlite3` (at `m011`; it holds the QA scripts used
  below: `Short B`, `T-024 QA`, `Servo Test`, `serial test`). If `/tmp` was
  cleared, copy the dev database `.data/database.sqlite3` instead and pick
  scripts from it by the same channel kinds. It is older: the backup in case 1
  step 1 is then named after its last migration, and the migrations after that
  run before `m012`.
  ```bash
  mkdir -p /tmp/astros-repair
  cp /tmp/astros-t015/database.sqlite3 /tmp/astros-repair/
  DB=/tmp/astros-repair/database.sqlite3
  sqlite3 $DB "SELECT name FROM kysely_migration ORDER BY rowid DESC LIMIT 1"   # m011_random_span_speed_range or older
  ```
- Run the **built** API on the copy (`DATABASE_PATH` is the directory, and the
  environment variable wins over `dist/.env`):
  `cd astros_api && npm run build && DATABASE_PATH=/tmp/astros-repair npm run start 2>&1 | tee /tmp/astros-repair/api.log`.
  The API log is JSON lines from pino: a `warn` is `"level":40`, and the text is
  in `"msg"`. To read the messages alone:
  `jq -rR 'fromjson? | .msg' /tmp/astros-repair/api.log`.
- Vue app running: `cd astros_vue && npm run dev`. Browser at
  `http://localhost:5173`, signed in.
- The cases run `sqlite3 $DB …` from another shell. Set
  `DB=/tmp/astros-repair/database.sqlite3` there; the variable doesn't carry
  over between terminals.

## Labels (T-033)

### 1. The upgrade labels every script channel whose channel exists, and a save keeps it current

1. Start the built API on the fresh copy, then run
   `jq -rR 'fromjson? | .msg' /tmp/astros-repair/api.log | grep -aE 'backup|m012'`
   (`-a`: with a controller attached, the log can hold serial bytes that make
   `grep` take it for a binary file and print nothing).
2. **Pass:** `Created pre-migration backup at …database.sqlite3.backup-m011_random_span_speed_range`,
   then `migration "m012_script_channel_labels" was executed successfully`, and
   no line starting `m012_script_channel_labels:` (a warning).
3. `sqlite3 $DB "SELECT s.name, sc.module_channel_type, sc.label_channel_name, sc.label_location_name, sc.label_module_name FROM script_channels sc JOIN scripts s ON s.id = sc.script_id ORDER BY s.name"`
4. **Pass:** every row has a label that matches the Modules page:
   - a Maestro channel: its own name (`Right Pan`), `body`, `Maestro`;
   - a GPIO channel: `QA gpio`, `body`, and an empty module name;
   - the HCR module: `New HCR Module` twice, with `body`;
   - the generic serial modules (script `serial test`): each its module name
     twice (`ch1 - 19200 Baud`, `ch1 - 9600 Baud`), with `core`.
5. On the Modules page, rename the Maestro channel `Right Pan` to `Right Pan B`
   and save. Open the script `Short B` (it uses only that channel), change
   nothing, and press Save.
6. `sqlite3 $DB "SELECT sc.label_channel_name FROM script_channels sc JOIN scripts s ON s.id = sc.script_id WHERE s.name = 'Short B'"`
7. **Pass:** `Right Pan B`.
8. Rename it back to `Right Pan` and save the Modules page. Open `Short B`,
   press Save again, and run the query in step 6.
9. **Pass:** `Right Pan`. (Until that save, the stored label stays
   `Right Pan B`: had the Maestro been deleted meanwhile, that is the name
   `Short B`'s lane would carry.)
10. **Fail:** a warning from `m012`, a row without a label whose channel is on
    the Modules page, or a label that doesn't follow the rename once saved.

## Channel states (T-034)

### 2. The API sends each script channel's state, and the scripter's load returns a channel whose module is gone

Run it on case 1's copy, or a fresh one. It removes the Maestro module, so
start the cases after it on a fresh copy.

1. With the built API running on the copy, mint a one-hour token and define
   `show`, which lists the script `T-024 QA`'s channels. From the repo root:
   ```bash
   TOKEN=$(cd astros_api && node -e "const k=require('fs').readFileSync('dist/.env','utf8').match(/^JWT_KEY=(.*)$/m)[1].trim(); process.stdout.write(require('jsonwebtoken').sign({}, k, {expiresIn: '1h'}))")
   show() { curl -s -H "Authorization: Bearer $TOKEN" "http://localhost:3000/api/scripts/?id=s1796515Cub" | jq -r '.scriptChannels[] | "\(.channelState)\t\(.label.channelName)\t\(.label.locationName)\t\(.label.moduleName)\t\(.events | length) events"'; }
   show
   ```
2. **Pass:**
   ```
   ok	QA gpio	body	null	6 events
   ok	CH 1 Relay	body	Maestro	3 events
   ok	Channel 7	body	Maestro	4 events
   ok	Right Pan	body	Maestro	8 events
   ```
3. On the Modules page, in the Body Module's **GPIO Configuration**, clear
   **Enabled** on `QA gpio` and press Save. Run `show`.
4. **Pass:** `disabled` for `QA gpio`; the other three `ok`.
5. In the body's `Maestro` module, set `Channel 7` (the row headed
   Channel 7) to **Disabled** and press Save. Run `show`.
6. **Pass:** `disabled` for `Channel 7`.
7. Set `Channel 7` from **Disabled** to **Output** and press Save: choosing
   **Output** turns the channel on and makes it digital. Run `show`. (Leave
   `Right Pan` alone: its servo limits are the bench head's.)
8. **Pass:** `typeChanged` for `Channel 7`, a servo lane on a digital channel;
   `Right Pan` still `ok`.
9. Set `Channel 7` back to **Disabled** and press Save: **Disabled** turns it
   off and keeps it digital. Run `show`.
10. **Pass:** `typeChanged` for `Channel 7`: a channel that is both switched
    and off is type-changed, not disabled.
11. Press × on the body's `Maestro` module header, confirm "Are you sure you
    want to remove this module?", and press Save. Run `show`.
12. **Pass:**
    ```
    disabled	QA gpio	body	null	6 events
    missing	CH 1 Relay	body	Maestro	3 events
    missing	Channel 7	body	Maestro	4 events
    missing	Right Pan	body	Maestro	8 events
    ```
    The missing lanes keep their labels and every event, their spans
    included. Each `show` logs, once per missing lane, a warning from
    `ScriptRepository.readScriptChannels` ending `loaded as missing`, with the
    script and lane ids. It also logs
    `UartRepository.readMaestroChannel` at error level once per missing lane:
    the Maestro reader logs before the load tolerates the missing row (PLAN.md
    Backlog). That isn't a fail.
13. On the Scripts page, press Copy on `T-024 QA`.
14. **Pass:** the toast `Error copying script. Check logs.`, and no
    `T-024 QA (Copy)` in the list: Copy keeps the strict load. The scripter
    opens `T-024 QA` since T-035; until T-036 it shows the broken lanes on
    the timeline (a missing lane with no name), and from T-036 the repair
    wizard. Neither is a fail.
15. **Fail:** any other state than the one listed, a missing lane without its
    label or with fewer events, no `loaded as missing` warning for a missing
    lane, `jq: error … Cannot iterate over null` from
    `show` (the load answered 500), or a copy made.
