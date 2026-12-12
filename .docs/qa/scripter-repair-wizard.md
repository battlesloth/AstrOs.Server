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
  below: `Short B`, `T-024 QA`, `Servo Test`). If `/tmp` was cleared, use the
  active dev database, `.data/database.sqlite3` (the directory `DATABASE_PATH`
  names in `astros_api/.env`), and pick scripts from it by the same channel
  kinds.
  ```bash
  mkdir -p /tmp/astros-repair
  cp /tmp/astros-t015/database.sqlite3 /tmp/astros-repair/
  DB=/tmp/astros-repair/database.sqlite3
  sqlite3 $DB "SELECT name FROM kysely_migration ORDER BY rowid DESC LIMIT 1"   # m011_random_span_speed_range or older
  ```
- Run the **built** API on the copy (`DATABASE_PATH` is the directory, and the
  environment variable wins over `dist/.env`):
  `cd astros_api && npm run build && DATABASE_PATH=/tmp/astros-repair npm run start`.
  The API log is JSON lines from pino: a `warn` is `"level":40`, and the text is
  in `"msg"`.
- Vue app running: `cd astros_vue && npm run dev`. Browser at
  `http://localhost:5173`, signed in.
- The cases run `sqlite3 $DB …` from another shell. Set
  `DB=/tmp/astros-repair/database.sqlite3` there; the variable doesn't carry
  over between terminals.

## Labels (T-033)

1. **The upgrade labels every script channel whose channel exists, and a save
   keeps it current.**
   1. Start the built API on the fresh copy. Expected: the log has
      `Created pre-migration backup at …database.sqlite3.backup-m011_random_span_speed_range`,
      then `migration "m012_script_channel_labels" was executed successfully`,
      and no `m012_script_channel_labels:` warning.
   2. Run
      `sqlite3 $DB "SELECT s.name, sc.module_channel_type, sc.label_channel_name, sc.label_location_name, sc.label_module_name FROM script_channels sc JOIN scripts s ON s.id = sc.script_id ORDER BY s.name"`.
      Expected: every row has a label that matches the Modules page:
      - a Maestro channel: its own name (`Right Pan`), `body`, `Maestro`;
      - a GPIO channel: `QA gpio`, its location, and an empty module name;
      - the HCR module: `New HCR Module` twice, with `body`;
      - the generic serial modules (script `serial test`): each its module
        name twice (`ch1 - 19200 Baud`, `ch1 - 9600 Baud`), with `core`.
   3. On the Modules page, rename the Maestro channel `Right Pan` to
      `Right Pan B` and save. Open the script `Short B` (it uses only that
      channel), change nothing, press Save, then run
      `sqlite3 $DB "SELECT sc.label_channel_name FROM script_channels sc JOIN scripts s ON s.id = sc.script_id WHERE s.name = 'Short B'"`.
      Expected: `Right Pan B`.
   4. Rename it back to `Right Pan` and save the Modules page, then open
      `Short B` and press Save again. Expected: the query in step 3 gives
      `Right Pan`. (Until that save, the stored label stays `Right Pan B`,
      which a later case that deletes the Maestro would show.)
