# T-033: Save a label on each script channel

<!-- File: .docs/tasks/completed/T-033-script-channel-labels.md (completed 2026-12-11; PR pending). Branch: feature/T-033-script-channel-labels, off the project branch feature/scripter-repair-wizard (PR --base feature/scripter-repair-wizard). PR title: "T-033: Save a label on each script channel". -->

## Context

- **Project:** the 1.4.0 scripter repair wizard (PLAN.md § Scripter repair wizard; spec `.docs/specs/20261202-1059-scripter-repair-wizard-design.md`, § Decisions and § Seam session). This is the first of six tasks, T-033–T-038.
- **Why:** when a module is deleted on the Modules page, `removeStaleUartModules` (and the I2C equivalent) delete its channel rows. The script's `script_channels` rows are left pointing at nothing. Each row stores only `channel_type`, `parent_module_id`, `module_channel_id` and `module_channel_type`, so the script no longer knows the channel's name or location. The wizard must name a missing channel ("Right Pan · body · Maestro") and sort its step by location. Without that, a script with five servos on a deleted Maestro shows five near-identical steps, and the wrong pick sends real moves to the wrong servo (spec § Decisions, Jeff 2026-12-02: option "b with a fallback").
- **Seam session (2026-12-11):** the label is live where it can be. A channel that still exists is labelled from its current rows. Save writes the label from the stored rows, never from the request. A missing channel saved again keeps the label it had.
- **Needs:** nothing. It is the first task on the project branch.

## Contract (pinned — do not change)

- **Migration `m012_script_channel_labels`**, registered in `PRODUCTION_MIGRATIONS` (`dal/database.ts`). If `develop` takes `m012` before the project PR, renumber it then (CLAUDE.md § Branching & PRs, project branch).
  - It adds three nullable `TEXT` columns to `script_channels`: `label_channel_name`, `label_location_name` and `label_module_name`. A row has a label when `label_channel_name` is not null.
  - It backfills every row whose channel still exists, and leaves the others null.
  - It is typed against a frozen schema (`M012Db`), as m011 is, and imports no live repository code.
  - All updates run in one transaction. A row that already has a `label_channel_name` is left alone, so `up` can re-run.
  - It never fails over one row. An unknown `module_channel_type`, or a channel whose module or location row can't be found, leaves that row's label null. The rows a lookup error left out are named, with their scripts, in one `warn`. A row left out because its channel is simply gone is expected, and is not warned about.
- **`ScriptChannelLabel`**, in `astros_api/src/models/scripts/script_channel_label.ts`, with a Vue mirror in `astros_vue/src/models/scripts/scriptChannelLabel.ts`:

  ```ts
  export interface ScriptChannelLabel {
    channelName: string;               // the name the scripter shows for the channel
    locationName: LocationName | null; // 'body' | 'core' | 'dome'; null if the location's name is none of those
    moduleName: string | null;         // the UART or I2C module's name; null for a GPIO channel
  }
  ```

  The columns map to the fields one to one. A label needs every row its line below reads: the channel, and where named, its module and location. With one of them missing there is no label (amended 2026-12-11 at the start of work, Jeff approved the same day: the comment above said a missing location row gives a null `locationName`, while the migration bullet leaves the whole label null; every parent link cascades on delete since migration 6, so only a hand edit with foreign keys off can orphan a channel).

  | `module_channel_type` | `channelName` | `locationName` from | `moduleName` |
  |---|---|---|---|
  | `GpioChannel` | `gpio_channels.name` | `gpio_channels.location_id` | null |
  | `MaestroChannel` | `maestro_channels.name` | its board's UART module | the UART module's `name` |
  | `KangarooX2Channel` | the UART module's `name` | the UART module | the UART module's `name` |
  | `UartChannel` (generic serial, HCR) | the UART module's `name` | the UART module | the UART module's `name` |
  | `I2cChannel` | the I2C module's `name` | the I2C module | the I2C module's `name` |

- **`ScriptChannel.label: ScriptChannelLabel | null`**, in both models (`models/scripts/script_channel.ts`, Vue `models/scripts/scriptChannel.ts`).
- **Save (`ScriptRepository.upsertScript`):**
  - It writes the live label for each script channel whose channel exists.
  - For a script channel whose channel is gone, it keeps the label stored under the same script channel id before the save (read before the transaction), or null.
  - It ignores the request's `label`.
- **Read (`getScript`):** the live label when the channel exists; otherwise the stored label; otherwise null. `getScript` still throws for a missing channel row until T-034. Until then the stored label is read only where the channel row exists but its live label can't be (an orphan or an unknown type). (Corrected 2026-12-11 at the per-commit review, Jeff approved the same day: this said the stored label was reached only through the repository function below.)
- **One live-label function:** `readScriptChannelLabel(db: Kysely<Database>, moduleChannelType: string, moduleChannelId: string): Promise<ScriptChannelLabel | undefined>`, in `dal/repositories/script_channel_label.ts`. It returns undefined when the channel row is gone. Save and read both use it. The migration has its own frozen SQL for the same table.
- The label never changes conversion, upload or the timeline.

## Task

- **API:**
  - The migration and its registration.
  - `ScriptChannelLabel` and `readScriptChannelLabel`.
  - Save and read as in the Contract. `copyScript` re-saves through `upsertScript`, so a copy gets live labels with no change of its own.
- **Vue:** the model mirror and the field. The store's `addChannel` sets `label: null` (the next save writes the live one). Nothing reads it yet: T-036 shows it.
- **Smoke test:** add `label: null` to any fixture that builds a `ScriptChannel` (`astros_smoke_test/src/core/fixtures`), so its typecheck passes.
- **QA:** create `.docs/qa/scripter-repair-wizard.md` with its preconditions (a copy of the QA database; scripts on a Maestro, GPIO channels, a Kangaroo or serial module) and case 1, labels after the upgrade:
  1. Start the built API on a fresh copy of a pre-`m012` database.
  2. Read `SELECT channel_type, module_channel_type, label_channel_name, label_location_name, label_module_name FROM script_channels`.
  3. Rename a Maestro channel on the Modules page, then open and save a script that uses it.

## Acceptance criteria

- [x] `m012` adds the three columns. It backfills a row of each `module_channel_type` in the table (a test compares the backfill with `readScriptChannelLabel` on the same seeded database), and leaves a missing channel's label null with no warning. A row whose module or location row is gone stays null and is named in the one `warn`. A row that already has a label is untouched, and a second `up` changes nothing.
  - Mutations: drop one type's backfill; overwrite an existing label.
- [x] `dal/database.test.ts`'s naming and order rules pass with `m012` registered.
- [x] Save writes the live label, ignores the request's, and keeps the stored label for a script channel whose channel is gone.
  - Mutation: take the request's label.
- [x] `getScript` returns the live label after a channel is renamed, before and after a save.
- [x] Copy gives each copied channel the live label.
- [x] The QA plan exists with case 1.

## Out of scope

- The channel state and the tolerant load: T-034.
- Showing the label anywhere: T-036.
- Labels for channels deleted before 1.4.0: they stay null and get the "what's left" fallback (spec § My calls).
- A warning on the Modules page before a module that scripts use is deleted (PLAN.md Backlog).

## Verification

- `cd astros_api && npx vitest run`; `npm run prettier:write && npm run lint:fix`; `npm run build`.
- `cd astros_vue && npx vitest run`; `npm run format && npm run lint`; `npm run build`.
- `cd astros_smoke_test && npm run prettier:write && npm run lint:fix && npm run typecheck`.
- **By hand:** QA case 1 on a fresh copy of the QA database with the built API.
  - Expected: the backup line, then `m012` runs with no warning.
  - Every row whose channel exists has a label that matches the Modules page.
  - After the rename and the save, the renamed channel's row carries the new name.

## Failure-mode inventory

The migration is the only stateful part.

| Condition | Response |
|---|---|
| A crash during the backfill | One transaction: every row is left in the old state or in the new one. Kysely's migrator records `m012` only after `up` returns. |
| A crash between the commit and Kysely's migration record | After an upgrade, the next boot restores the backup and `up` runs on the old table (T-016). After a fresh install, `up` re-runs on the file as it was left, so each `ADD COLUMN` is skipped when its column already exists (Kysely's `db.introspection.getTables()`), and the backfill skips rows that already have a label. |
| An unknown `module_channel_type`, or a module or location row that is gone | Leave that row's label null and name it in the one `warn`; m012 never fails over it. An orphan (a module or location row gone, which only a hand edit with foreign keys off can cause) then fails the boot's post-migration `foreign_key_check` (`database.ts`), as after any migration: the backup is restored and the server stays read-only until the row is fixed (T-016). Only an unknown type ends with a writable server. |
| A channel that is gone (a module deleted before 1.4.0) | Leave its label null with no warning: this is the expected fallback case. |
| A database written by a newer server | T-006's check refuses it before any migration runs. |

## Implementation checklist

Builder's choices (2026-12-11, at the start of work):

- One label rule for the migration and `readScriptChannelLabel` (Contract amended above). `readScriptChannelLabel` returns undefined for a gone channel, an orphaned one and an unknown `module_channel_type` alike; the migration tells them apart only to decide whether to warn.
- `m012` adds each column only when it's missing, then backfills in one transaction: Kysely runs SQLite migrations without a transaction (m010's header), so a crash can leave the columns added and the migration unrecorded.
- A stored `label_location_name` that isn't body, core or dome reads back as null.
- Copy carries live labels only. `copyScript` gives each channel a new id, so a copied channel whose live label can't be read (an orphan or an unknown type) gets no label, not the source's stored one. Copy keeps the strict load (T-034), so a gone channel can't reach it.

- [x] RED → GREEN: `readScriptChannelLabel` for each `module_channel_type`; undefined for a gone channel, an orphaned one and an unknown type
- [x] RED → GREEN: `m012` adds the columns and backfills each type (matching `readScriptChannelLabel`); a gone channel stays null with no warning; an orphan or unknown type stays null and is named in the one warning; an existing label is kept; a second `up` changes nothing; registered, and `database.test.ts` passes
- [x] RED → GREEN: save writes the live label, ignores the request's, and keeps the stored one for a gone channel; `getScript` returns the live label after a rename; copy
- [x] Vue: the mirror and the field; `addChannel` sets `label: null`. Smoke typecheck
- [x] QA: `.docs/qa/scripter-repair-wizard.md` with case 1
- [x] Mutations, each caught: m012 dropping the Kangaroo backfill; m012 overwriting an existing label; save taking the request's label; save dropping the stored fallback
- [x] Pre-commit: API, Vue and smoke gates; per-commit review (2026-12-11): nothing Critical.
  - Fixed (Important): on a database that hasn't run m012 (the server opens one read-only after a failed backup or a failed migration restored), the label columns read as `undefined`, and `labelFromColumns` built `{ locationName: null }` with no `channelName`. It now treats a missing column as no label; test on an m011 database.
  - Fixed: a stored location name that isn't body, core or dome reads as null, now pinned by a test (the cast mutation survived before). A swap in the scripter drops the lane's label, which named its old channel (the API writes the new one on save).
  - Fixed: QA case 1 lists the serial rows, and saves `Short B` again after the rename back. Comments: `types.ts` (a label needs only `label_channel_name`), both `ScriptChannel.label` comments ("from the module tables"), the Failure-mode inventory's column check, the Contract's claim about when the stored label is read.
  - Kept as pinned (Jeff, 2026-12-11; PLAN.md Backlog): the stored-label fallback matches the script channel id only. A stale tab that repoints a lane at another channel that is gone would keep the old channel's label. Matching the stored row's `module_channel_type` and `module_channel_id` as well would close it, but it changes the Contract's "stored under the same script channel id".
  - Seen: a flaky `chunk_streamer.test.ts` end-timeout timer test failed once under full-suite load (passed 5/5 alone and in the next full run; this diff doesn't touch `src/firmware`).
- [x] Pre-push `/pr-review-toolkit:review-pr` (2026-12-11, five agents, against `feature/scripter-repair-wizard`): nothing Critical in the code.
  - Fixed: both new error logs passed the error after a message string, which pino drops. They now log `{ err, … }` with the channel or the script; tests RED → GREEN (a read on a renamed-away table; a save on a pre-m012 database, which fails before any write).
  - Fixed: the label column types derive from `ScriptChannelsTable` (`labelToColumns` returns all three; `labelFromColumns` needs all three keys, each possibly undefined). Renaming a column in `types.ts` now fails the build at every use site, where two of them compiled before.
  - Fixed, doc drift: an orphan doesn't fail m012 but does fail the boot's post-migration foreign-key check (m012 header, inventory row 3); the re-run story (an upgrade restores the backup first); both `ScriptChannel.label` comments and `labelsToSave`'s; `readScriptChannelLabel`'s rows; `types.ts` (read through `labelFromColumns`); QA case 1 (`serial test`, the dev-database fallback, `jq` and `grep -a` for the log, `body`, and the plans' `### N.` case format).
  - Tests added, each mutation-checked: a location row gone for every type (live read); an orphan of every type named in m012's warning; an earlier `up` that added only one column; the backfill's one transaction (a trigger aborts the fourth update); a second `up` after a rename; literal labels for every backfilled row; a repointed lane's label; both lanes of a two-lane trade (Vue). The "before m012" tests build from the migrations that sort before m012. `label: null` on the API's typed test fixtures (30, in 7 files; `tsc` skips test files).
  - Deferred (Minor): read the labels inside the save's transaction (a rename between the read and the write saves the label one rename behind, seen only if the channel is then deleted unsaved); a warning on the read path for an orphan or unknown type; an `info` line with m012's counts; `readonly` label fields; tying `LABEL_COLUMNS` to `M012Db`; a Vue drift spec for the label's fields. Notes for T-035 (`label` is in `editableSnapshot`) and T-036 (heading) are in those task files.
  - Per-commit review of the fix pass: nothing Critical. Fixed: a Backlog line claimed the module-delete label write would also close the stale-tab item (it can't: that lane is repointed only by the stale save); the error-log count (86, mostly `src/dal`, with the variants named); the transaction test checks every row and pins the rowid order it relies on (mutation re-checked); `ReadLabelColumns` and `types.ts` say a `selectAll()` row leaves a missing column out, while an explicit select fails; `ReadLabelColumns` is no longer exported; both Vue label tests check that the load kept the labels, and the trade that the ids swapped.
- [x] By-hand Verification (QA case 1, 2026-12-11), on a fresh copy of the QA database with the built API:
  - Steps 1–4 pass: the pre-migration backup, then `m012` ran with no warning; all 46 script channels have labels that match the Modules page.
  - Steps 5–9 pass, driven with Playwright at Jeff's request (his first pass renamed the channel twice but never saved `Short B`: no `PUT /scripts` in the log, `last_modified` still 0). Renamed `Right Pan` → `Right Pan B` and saved (`PUT /api/locations/` 200); saved `Short B` (`PUT /api/scripts` 200, "Script saved successfully."): label `Right Pan B`. Renamed back and saved `Short B` again: label `Right Pan`. No warning or error in the API log.
