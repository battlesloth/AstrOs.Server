# QA: Scripter repair wizard

Opening a script whose channels are disabled, missing (module deleted) or
switched servo↔digital shows a wizard that reassigns or removes each broken
channel (spec `.docs/specs/20261202-1059-scripter-repair-wizard-design.md`;
PLAN.md § Scripter repair wizard, T-033–T-038). T-033 saves a label on each
script channel, its channel's name, location and module name, so the wizard can
still name a channel after its module is deleted (case 1).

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
   `Right Pan B`, which a later case that deletes the Maestro would show.)
10. **Fail:** a warning from `m012`, a row without a label whose channel is on
    the Modules page, or a label that doesn't follow the rename once saved.
