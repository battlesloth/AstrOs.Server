# QA: Scripter repair wizard

Opening a script whose channels are disabled, missing (module deleted) or
switched servo↔digital shows a wizard that reassigns or removes each broken
channel (spec `.docs/specs/20261202-1059-scripter-repair-wizard-design.md`;
PLAN.md § Scripter repair wizard, T-033–T-038). T-033 saves a label on each
script channel, its channel's name, location and module name, so the wizard can
still name a channel after its module is deleted (case 1). T-034 sends each
script channel's state with the script, and the scripter's load returns a
channel whose module was deleted rather than failing (case 2). T-036 opens a
script with any broken channel in the wizard instead of the timeline (cases
3–10).

## Preconditions

- Run these from the repo root. Work on a **fresh copy** of the QA database,
  never the real one or the bench's. The latest walk copy is
  `/tmp/astros-t015/database.sqlite3` (at `m011`; it holds the QA scripts used
  below: `Short B`, `T-024 QA`, `Servo Test`, `serial test`, `T-001 QA`). If `/tmp` was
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
    opens `T-024 QA` in the repair wizard (cases 3–10). That isn't a fail.
15. **Fail:** any other state than the one listed, a missing lane without its
    label or with fewer events, no `loaded as missing` warning for a missing
    lane, `jq: error … Cannot iterate over null` from
    `show` (the load answered 500), or a copy made.

## The wizard (T-036)

Cases 3–9 run **in order on one fresh copy** (Preconditions), started after
case 2's copy is put aside: each case builds on the Modules page changes and
saves of the cases before it. Case 10 runs on a fresh copy of its own. The wording is Jeff's to settle in the walk:
note any line to change.

On the Modules page, a Maestro channel's type select offers **Disabled**,
**Output** (on, digital) and **Servo** (on, servo). The Modules page numbers
Maestro channels from 0 (`CH 1 Relay` is channel 0), as the wizard's "ch N"
does.

### 3. A disabled GPIO channel, reassigned

1. On the Modules page, in the Body Module's **GPIO Configuration**, clear
   **Enabled** on `QA gpio`. In the body's `Maestro` module, set `Channel 8`
   from **Disabled** to **Output**. Press Save.
2. On the Scripts page, open `T-024 QA`.
3. **Pass:** the wizard opens over the page instead of the timeline, and the
   script name, Save and Test aren't shown behind it:
   - the title `Fix “T-024 QA”`, `1 of 1`, one progress segment;
   - the heading `QA gpio · body`;
   - an amber `Disabled` badge, `6 events`, and "This channel is disabled on
     the Modules page. To keep it, cancel and enable it there.";
   - **Reassign to** lists exactly `Channel 8 (body)` (`CH 1 Relay`, the
     only other digital channel that's on, is already in this script);
   - an "or" line, then **Remove channel** with "Removes 6 events from the
     script.", and at the bottom only **Cancel** (no Back on the first step).
4. Press **Reassign** before choosing. **Pass:** it is greyed out and
   nothing happens; it turns blue once a channel is chosen.
5. Choose `Channel 8 (body)` and press **Reassign**.
6. **Pass:** the summary: `Review`, every progress segment filled, the
   heading `Check your changes`, and one row: `QA gpio · body` with
   `Reassign to Channel 8 (body)`. The buttons are Back, Cancel and Apply.
7. Press **Apply**.
8. **Pass:** the wizard closes and the timeline opens with the script name,
   Save and Test. The lanes are `CH 1 Relay`, `Channel 7`, `Right Pan` and
   `Channel 8`, in any order; `Channel 8` holds the six events `QA gpio` had,
   at the same times (its three random spans as bars).
9. Press Save. **Pass:** the save toast, and
   `sqlite3 $DB "SELECT label_channel_name, module_channel_type FROM script_channels WHERE script_id = 's1796515Cub' ORDER BY label_channel_name"`
   lists `CH 1 Relay`, `Channel 7`, `Channel 8` and `Right Pan`, all four
   `MaestroChannel`, with no `QA gpio`.
10. **Fail:** the timeline opens with the disabled lane, a target that isn't
    a free digital channel, or Apply changes anything but that lane.

### 4. A type-changed Maestro channel, removed

1. On the Modules page, set the body Maestro's `Channel 7` from **Servo** to
   **Output** and press Save.
2. Open `T-024 QA`.
3. **Pass:** the wizard, `1 of 1`, headed `Channel 7 · body · Maestro ch 7`,
   with a blue `Type changed` badge, `4 events`, and "It was switched from
   servo to digital. Its servo events can’t play on a digital output." No
   hint to switch it back. **Reassign to** lists the servo channels that are
   on and not in this script: `Right Tilt (body)`, `Left Tilt (body)`,
   `left Pan (body)`, `Launcher Release (body)`, `Channel 6 (body)` (any
   order).
4. Press **Remove channel** (it asks nothing).
5. **Pass:** the summary row `Channel 7 · body · Maestro ch 7` with
   `Remove, 4 events`.
6. Press **Apply**, then Save.
7. **Pass:** the timeline shows `CH 1 Relay`, `Right Pan` and `Channel 8`,
   and no `Channel 7` lane. Reopen `T-024 QA` from the Scripts page: the
   timeline opens with no wizard.
8. **Fail:** a hint to switch the channel back, a confirmation on Remove, or
   `Channel 7`'s lane or events still there after the save.

### 5. A deleted Maestro module: two of its channels reassigned, the second list without the first's pick

1. On the Modules page, in the Dome Module's **Serial Modules**, press the
   add button (**Add serial module**), choose **Maestro** under Select Module
   Type, and press **Add Module**. Rename the new `New Maestro Module` to
   `Dome Maestro`, set its `Channel 0` and `Channel 1` to **Servo**, and press
   Save.
2. Press × on the body's `Maestro` module header, confirm "Are you sure you
   want to remove this module?", and press Save.
3. Open `T-001 QA`.
4. **Pass:** `1 of 4`, and the steps come in this order (press **Remove
   channel** to step through only if you need to look; Back returns):
   `left Pan · body · Maestro ch 4`, `Left Tilt · body · Maestro ch 3`,
   `Right Pan · body · Maestro ch 1`, `Right Tilt · body · Maestro ch 2`.
   Each has a pink `Module deleted` badge, `2 events` and "Its module was
   deleted."
5. On step 1 (`left Pan`), **Reassign to** lists `Channel 0 (dome)` and
   `Channel 1 (dome)`. Choose `Channel 0 (dome)` and press **Reassign**.
6. **Pass:** step 2 (`Left Tilt`) lists only `Channel 1 (dome)`. Choose it
   and press **Reassign**.
7. **Pass:** steps 3 and 4 have no list: "There’s no free servo channel to
   move it to, so it can only be removed." Press **Remove channel** on each.
8. **Pass:** the summary lists the four channels in step order with
   `Reassign to Channel 0 (dome)`, `Reassign to Channel 1 (dome)`,
   `Remove, 2 events`, `Remove, 2 events`.
9. Narrow the browser to a phone (DevTools device toolbar, 390 × 480, short
   enough that the four rows overflow). **Pass:** the dialog fits the width;
   each row puts its choice under its channel; the title, progress bar and
   `Check your changes` stay at the top and Back, Cancel and Apply at the
   bottom while the rows between them scroll. Restore the window.
10. Press **Apply**. **Pass:** the timeline shows two lanes, `Channel 0` and
    `Channel 1`, with two events each at 0 s and 2.1 s.
11. Go to the Scripts page without saving. **Pass:** the browser asks about
    unsaved changes; choose to leave. Reopen `T-001 QA`: the wizard again,
    at `1 of 4` with nothing chosen (nothing was saved).
12. Press **Cancel**.
13. **Fail:** a step's list offering a channel picked on another step, a
    missing lane without its name, or the phone view scrolling its title or
    buttons away.

### 6. A deleted channel with no saved name: the fallback view

1. Remove `Short B`'s stored label (its only lane was the body Maestro's
   `Right Pan`):
   `sqlite3 $DB "UPDATE script_channels SET label_channel_name = NULL, label_location_name = NULL, label_module_name = NULL WHERE script_id = 's1790643MRc'"`
2. Open `Short B`.
3. **Pass:** `1 of 1`, headed `Servo channel · Maestro ch 1` (the type, and
   the channel number from its event), a `Module deleted` badge, `1 event`,
   "Its module was deleted, and no name was saved for it.", and **Event
   times** listing `3.0 s`. **Reassign to** lists `Channel 0 (dome)` and
   `Channel 1 (dome)`.
4. Press **Cancel**. **Pass:** the Scripts page, with no unsaved-changes
   prompt.
5. **Fail:** a blank heading, no event times, or a prompt on Cancel.

### 7. No free channel of the kind: only Remove

1. Open `T-024 QA` (case 3 moved its GPIO lane onto the body Maestro, which
   case 5 deleted, and `QA gpio` is still off).
2. **Pass:** `1 of 3`: `CH 1 Relay · body · Maestro ch 0`, then
   `Channel 8 · body · Maestro ch 8`, then `Right Pan · body · Maestro ch 1`.
   Steps 1 and 2 (digital lanes) have no **Reassign to** list and no "or"
   line, only "There’s no free digital channel to move it to, so it can only
   be removed." and **Remove channel**. Step 3 lists `Channel 0 (dome)` and
   `Channel 1 (dome)`.
3. Press **Cancel**.
4. **Fail:** an empty list or a disabled Reassign in place of the message,
   or a digital lane offered a servo channel.

### 8. Back changes a choice; Cancel from a step and from the summary changes nothing

1. Note `Servo Test`'s channels:
   `sqlite3 $DB "SELECT label_channel_name, module_channel_id FROM script_channels WHERE script_id = 's1780245rYD' ORDER BY id"`
2. Open `Servo Test`. **Pass:** `1 of 4`: `left Pan · body · Maestro ch 4`,
   `Left Tilt …`, `Right Pan …`, `Right Tilt …`, each `3 events`; its
   `New HCR Module` lane is fine, so it has no step.
3. On step 1, choose `Channel 0 (dome)` and press **Reassign**.
   **Pass:** step 2 lists only `Channel 1 (dome)`.
4. Press **Back**. **Pass:** step 1, with `Channel 0 (dome)` chosen in the
   list and "Your choice: Reassign to Channel 0 (dome)".
5. Choose `Channel 1 (dome)` and press **Reassign**. **Pass:** step 2 now
   lists only `Channel 0 (dome)`.
6. With the keyboard: Tab to **Remove channel** and press Enter. **Pass:**
   step 3 opens, and the next Tab lands on the **Reassign to** list or, with
   no list, on **Remove channel** (focus went to the step's heading).
7. Press **Cancel** on step 3. **Pass:** the Scripts page, no prompt, and
   step 1's query prints what it did before.
8. In DevTools, set the Network tab's throttling to **Slow 3G**, then open
   `Servo Test` again. **Pass:** while the loading modal shows, no script
   name, Save or Test behind it. Set throttling back to **No throttling**. **Pass:** `1 of 4`,
   nothing chosen. Press **Remove channel** four times. On the summary,
   press **Cancel**. **Pass:** the Scripts page, no prompt, and the query
   unchanged.
9. **Fail:** Back losing the choice, a list offering the other step's pick,
   any change in the query, a prompt on Cancel, or Save or Test behind the
   loading modal.

### 9. After Apply: the repaired timeline, the unsaved prompt, and a save that opens with no wizard

1. Open `Servo Test`. Reassign step 1 to `Channel 0 (dome)` and step 2 to
   `Channel 1 (dome)`; remove steps 3 and 4. Press **Apply**.
2. **Pass:** the timeline, with Save and Test, and three lanes in any
   order: `New HCR Module`'s, `Channel 0` with `left Pan`'s three events
   (1.0, 4.0 and 8.0 s), and `Channel 1` with `Left Tilt`'s (the same
   times). No `Right Pan` or `Right Tilt` lane.
3. **Pass:** the "Unsaved changes" badge shows by Save. Reload: the browser
   asks (T-051); cancel. Click **Scripts** in the menu. **Pass:** the page asks
   about unsaved changes. Choose to stay.
4. Press Save. **Pass:** the save toast.
5. Go to the Scripts page (no prompt now) and open `Servo Test` again.
   **Pass:** the timeline, with no wizard, and the same three lanes.
6. `sqlite3 $DB "SELECT label_channel_name, label_location_name, label_module_name FROM script_channels WHERE script_id = 's1780245rYD' ORDER BY label_channel_name"`
   **Pass:** `Channel 0|dome|Dome Maestro`, `Channel 1|dome|Dome Maestro`,
   `New HCR Module|body|New HCR Module`.
7. **Fail:** the wizard on reopening, no prompt before the save, or a lane's
   events moved in time.

### 10. A refused Apply: a copied digital lane reassigned to an ESP GPIO channel

Run it on a **fresh copy** of its own (Preconditions), not after cases 3–9.
Copy saves each Maestro span's `isServo` from its channel as the channel is
now (PLAN.md Backlog, "Copy stores a type-changed lane's span…"). So a
digital lane copied after its Maestro channel became a servo carries servo
spans, which an ESP GPIO channel can't take, and the store refuses the whole
repair. The original script's spans kept `isServo: false`, so the same
reassign works there (step 8).

1. On the Modules page, in the Body Module's **GPIO Configuration**, name
   **Channel 1** `QA gpio 2` and tick its **Enabled**. In the body's
   `Maestro` module, set `CH 1 Relay` from **Output** to **Servo**. Press
   Save.
2. On the Scripts page, press Copy on `T-024 QA`. **Pass:**
   `T-024 QA (Copy)` in the list.
3. Open `T-024 QA (Copy)`. **Pass:** `1 of 1`, headed
   `CH 1 Relay · body · Maestro ch 0`, a blue `Type changed` badge,
   `3 events`, and "It was switched from digital to servo. Its digital
   events can’t play on a servo." **Reassign to** lists only
   `QA gpio 2 (body)` (`QA gpio` is in this script already).
4. Choose `QA gpio 2 (body)`, press **Reassign**, then **Apply**.
5. **Pass:** an alert titled `Repairs not applied`: "The repairs couldn’t be
   applied. Nothing was changed.", and under it, in small monospace,
   `The events of channel '…' can't move to '…': A random span on a Maestro
   servo channel cannot be converted` (the two ids are the copy's lane and
   `QA gpio 2`). Press Close.
6. **Pass:** the summary again, with **Apply** greyed out, and pressing it
   does nothing. Press **Back**: step 1, with `QA gpio 2 (body)` still
   chosen. Press **Reassign**. **Pass:** the summary, with Apply blue
   again. Press **Apply**: **Pass:** the same alert. Press Close.
7. Press **Back**, then **Remove channel**, then **Apply**. **Pass:** the
   timeline with three lanes, in any order: `QA gpio`, `Channel 7` and
   `Right Pan`. Go to the Scripts page and choose to leave without saving.
8. Open `T-024 QA` (the original). **Pass:** the same step as in step 3.
   Reassign it to `QA gpio 2 (body)` and press **Apply**. **Pass:** the
   timeline, with `QA gpio 2` holding `CH 1 Relay`'s three spans
   (7.3–17.3 s, 91.3–93.9 s and 590.0–600.0 s). Leave without saving.
9. **Fail:** a refused Apply that changes anything, an alert without the
   reason, Apply enabled (or blue though disabled) when the alert closes, or
   the original's reassign refused.
