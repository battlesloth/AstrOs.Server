# T-038: Flag a script that needs repair on the Scripts page, and warn on its playlists

<!-- File: .docs/tasks/completed/T-038-repair-badge.md (completed 2026-12-14; PR #163). Branch: feature/T-038-repair-badge, off the project branch feature/scripter-repair-wizard (PR --base feature/scripter-repair-wizard). PR title: "T-038: Flag a script that needs repair on the Scripts page, and warn on its playlists". -->

## Context

- **Project:** the 1.4.0 scripter repair wizard, last of six. PLAN.md § Scripter repair wizard, the "The Scripts page flags a script that needs repair" item.
- **Jeff, 2026-12-11:** a badge on the script, and a warning on a playlist that holds one. It comes after the wizard.
- **Seam session, approved:** the Scripts page's Run is disabled for a flagged script.
  - Run plays the controllers' stored copy. For a type-changed channel that sends servo moves to what is now a digital output.
  - For a disabled Maestro channel, the firmware ignores its moves (AstrOs.ESP T-015), so the script plays in part.
  - Remote triggers are unchanged: PLAN.md Backlog.
- **One rule:** "needs repair" means a channel whose `scriptChannelState` (T-034) isn't `ok`, the same rule that opens the wizard.
  - Upload stays enabled. T-037 refuses what can't play, with a message that says what to do.
  - A disabled channel with no point events uploads and still shows the badge, since the wizard would open for it.
- **Needs:** T-034 (`scriptChannelState`), and T-036, so that the badge points at a wizard that exists.

## Contract (pinned — do not change)

- **`Script.needsRepair: boolean`**, in both models, true when any of the script's channels has a `scriptChannelState` other than `ok`.
  - `getScripts()` sets it for every script in the list, which today returns no channels.
  - `getScript` and `getScriptAllowingMissing` set it from their channels.
  - A save ignores it in the request.
- **`Playlist.needsRepair: boolean`**, in both models, true when the playlist holds a Script track whose script needs repair, directly or through a nested Playlist track (cycles are already refused on save).
  - `getAllPlaylists()` and `getPlaylist()` set it. A save ignores it in the request.
  - A track whose script was deleted isn't a repair: `deleteTracksByScriptId` removes those tracks.
    - Note (the project review, 2026-12-14): it is `deleteScript` that removes them, in its own transaction; `deleteTracksByScriptId` has no production caller. The rule stands.
- **Scripts page** (`AstrosScriptRow`):
  - A flagged script shows a warning badge. Its text is `scripts.needs_repair` ("Needs repair"), and its `title` is `scripts.needs_repair_hint` ("Open the script to fix its channels"). The text is visible, not colour alone.
  - Its Run button is disabled, with that hint as its `title`.
  - Upload, Edit, Copy and Delete are unchanged.
- **Playlists page** (`PlaylistsView`): a flagged playlist shows the same kind of badge, `playlists.needs_repair` ("A script needs repair").
- **Playlist editor** (`PlaylistEditorView`): each Script track whose script needs repair is marked with the script badge's text. The editor's script list (its track picker) carries `needsRepair`.

## Task

- **API, TDD:**
  - `needsRepair` on the script loads and the playlist loads. The script list works it out with the T-034 function, from each script's channel rows and their module channels.
  - One query per script channel is acceptable at droid scale (tens of scripts). Say so in a comment, so nobody makes it worse unknowingly.
- **Vue:** the fields, the badges, Run disabled, the editor's marks, and the i18n keys, with component specs.
- **Smoke test:** add `needsRepair: false` to any fixture that builds a `Script` or `Playlist`.
- **QA:**
  - `scripts-page.md`: a flagged script shows the badge, Run is disabled, and Upload refuses with T-037's toast. Once repaired and saved, the badge is gone and Run works.
  - `playlist-playback.md`, or the playlist editor's plan if there is one: the playlist badge and the track mark, direct and nested.

## Acceptance criteria

Ticked at the project review, 2026-12-14: the Verification run and the Implementation checklist record each one.

- [x] `needsRepair` is true for a script with a `disabled`, `missing` or `typeChanged` channel, and false otherwise, from `getScripts`, `getScript` and `getScriptAllowingMissing`.
  - Mutation: count only `missing`.
- [x] A playlist's `needsRepair` is true for a direct and for a nested flagged script, and false otherwise.
- [x] A flagged script's row shows the badge (with text, and a `title`), and its Run is disabled. Upload stays enabled.
- [x] The Playlists page and the editor show their warnings.
- [x] Every string comes from `enUS.json`. QA plans updated.

## Out of scope

- Run from remote triggers (AstrOs.Screen, the mobile remote, a playlist's run): PLAN.md Backlog.
- Blocking Upload: T-037's refusal covers it.
- The Modules page warning before deleting a module that scripts use (PLAN.md Backlog).
- Splitting this task: if the playlist half balloons, stop and propose moving it to its own task.

## Verification

- `cd astros_api && npx vitest run`; `npm run prettier:write && npm run lint:fix`; `npm run build`; smoke `npm run typecheck`.
- `cd astros_vue && npx vitest run`; `npm run format && npm run lint`; `npm run build`.
- **QA walk with Jeff:** the new cases, on the built API with a fresh copy of the QA database.

## Implementation checklist

API, test-first (`astros_api/`):

- [x] `Script.needsRepair` on the model. `loadScript` (both loads) sets it from its channels: any `channelState` other than `ok`. `copyScript`'s result takes its source's value: Copy loads with the strict `getScript`, so a disabled or type-changed lane is copied with the script.
- [x] `ScriptRepository.getScriptIdsNeedingRepair(scriptIds?)`:
  - Reads the enabled scripts' channel rows in one query, all of them or only the given ids.
  - Reads each row's channel with `readModuleChannelIfPresent`, one query per script channel, stopping at a script's first broken one, and judges it with `scriptChannelState`. A comment says that is acceptable at droid scale.
  - `getScripts` sets `needsRepair` from it.
- [x] `GET /api/scripts/all-names` (the playlist editor's track picker) adds `needsRepair` to each entry.
- [x] `Playlist.needsRepair` on the model. `PlaylistRepository`:
  - Reads the enabled playlists' tracks in one query.
  - Walks each playlist's Script tracks, and its nested Playlist tracks through that graph, to the scripts it reaches. A visited set ends a cycle already stored; a nested playlist that was deleted adds nothing, as at playback.
  - Asks `getScriptIdsNeedingRepair` about those scripts. `getAllPlaylists` and `getPlaylist` set the field; `copyPlaylist`'s result keeps it.
- [x] Per-commit review fix: working the flag out reads every channel a playlist reaches, so only the loads that return it do it. `getStoredPlaylist(id)` (type `StoredPlaylist`, no `needsRepair`) serves the cycle check on save, the converter's nested tracks and `runPlaylist` (the remote triggers too); `getPlaylist` is it plus the flag, for the editor and Copy. `PlaylistRepository` imports `ScriptRepository` through `src/…`, the specifier its specs spy through.
- [x] Specs (`script_repository.needs_repair.test.ts`, `playlist_repository.needs_repair.test.ts`, `scripts_controller.test.ts`, `playlist_converter.test.ts`):
  - Each of `disabled`, `missing` and `typeChanged` flags the script, from `getScripts`, `getScript` (where it loads) and `getScriptAllowingMissing`; `ok` doesn't.
  - A request's `needsRepair: true` isn't stored.
  - A playlist is flagged for a direct, a nested and a two-deep flagged script. It isn't flagged for an `ok` script, a Wait track or a deleted nested playlist, and a stored cycle still ends.
  - Mutation, over the whole API suite after the pre-push fixes: count only `missing` (at both sites): 23 specs fail (15 in `script_repository.needs_repair.test.ts`, 7 in `playlist_repository.needs_repair.test.ts`, 1 in `scripts_controller.test.ts`). Not following nested tracks: 6 fail. No `visited` guard: the suite hangs (the walk never yields), so a stored cycle can't pass silently, though it doesn't fail either (PLAN.md Backlog: CI timeouts).
- [x] Fixtures: the API's `tsc` excludes specs, so only the five production sites failed the build. The specs' own fixtures do now: 34 `Script` literals in 9 spec files get the field, and the `Playlist` fixtures in 4 become `StoredPlaylist`; checked with a scratch tsconfig over every spec: 221 type errors, as on the project branch.
- [x] Each missing channel's reader logs at error level (PLAN.md Backlog, "The tolerant load logs an error for every missing channel"). Since T-038 the Scripts, Playlists and Remote Control pages' loads and the editor's playlist load do too. Noted in that item; the fix stays out of scope.
- [x] Pre-push review fixes:
  - Types: `StoredPlaylist` is the base interface and `Playlist extends` it; the save path (`upsertPlaylist`, the cycle check) takes a `StoredPlaylist`, so it can't read the flag. The converter takes `Pick<PlaylistRepository, 'getStoredPlaylist'>`, so playback can't call `getPlaylist`.
  - `getScriptIdsNeedingRepair` logs a failed channel read with the script, lane type and channel ids, then rethrows: the Contract's rule has no state for an unreadable channel. The editor's GET and Copy log the playlist id.
  - Specs, each mutation-checked: the failed read (rejects, logs the ids, fails the Scripts list); a deleted module on the list path; the read stopping at a script's first broken channel; no query for an empty list; the ids `getPlaylist` asks about, on a playlist that reaches only some of the scripts; the two playlist routes' logs; `runPlaylist` and `remoteControl` queueing a nested playlist without calling `getPlaylist` or `getScriptIdsNeedingRepair` on either of `ScriptRepository`'s module instances (`api_server.run_playlist.test.ts`); the editor's track mark following the picker's in-place write and the store's list.

Vue, with component specs (`astros_vue/`):

- [x] `Script.needsRepair`, `Playlist.needsRepair`, `ScriptData.needsRepair`. A new script or playlist starts `false`; mocks and fixtures get the field (the repair specs' fixtures work it out from their channels, as the API does).
- [x] `enUS.json`: `scripts.needs_repair`, `scripts.needs_repair_hint`, `playlists.needs_repair`.
- [x] One `AstrosScriptRepairBadge` (`components/scripts/scriptRepairBadge/`): `badge-warning` with the `io-warning` icon and its text, so the three places stay in step.
- [x] `AstrosScriptRow`: the badge (its text, with the hint as its `title`) beside the name, which truncates before it. Run is disabled with the hint as its `title`. A disabled DaisyUI button takes no pointer events, so a `tooltip` wrapper shows the hint on hover, as in `AstrosWriteButton`. Upload, Edit, Copy and Delete are unchanged.
- [x] `AstrosPlaylistRow` (the Playlists page's rows): the playlist badge.
- [x] `AstrosPlaylistTrack` (the editor's tracks): a Script track whose script needs repair, by the store's `scripts`, shows the script badge's text.
- [x] Stories updated: `NeedsRepair` on both rows, `ScriptNeedsRepair` on the track (the mock `Script 2` needs repair).

Smoke test and QA:

- [x] `astros_smoke_test`: `npm run typecheck` (no fixture builds a `Script` or `Playlist` today).
- [x] `scripts-page.md` cases 25–26: the badge, Run disabled, Upload refused with T-037's toast, the badge leading to the wizard, and the badge gone once repaired and saved. On the QA database `T-004 QA` is flagged already (its `CH 1 Relay` lane was saved as servo; the channel is digital).
- [x] `playlist-playback.md` cases 20–22: the playlist badge, and the track mark, direct and nested.
- [x] Verification, at `1868b4f5`: API `npx vitest run` 1,707 pass, Vue 2,160 pass; prettier, lint, both builds and the smoke test's `npm run typecheck` clean.
- [x] QA walk with Jeff (2026-12-14), the built API on a fresh copy (`/tmp/astros-t038`): `scripts-page.md` cases 25 and 26 and `playlist-playback.md` cases 20–22, all marked passed by Jeff.
  - 25, `Channel 7` disabled: `T-024 QA`'s badge and hint, Run disabled with the hint; its upload refused (`422`) with case 23's toast; its copy flagged too (the copy was left in the database copy, not deleted); re-enabled, no badge.
  - 20–22, `CH 1 Relay` disabled: the badge on the playlists that play `Short A` or `Point three`, `Nested Loop` (through `Nested`) included, Play enabled on every row; the editor's Script-track marks; re-enabled, no badge.
  - 26, `Channel 7` switched to digital: the badge again, the wizard with `Type changed`, then Remove channel, Apply and Save (`PUT /scripts` 200; `T-024 QA` no longer holds a `Channel 7` lane); no badge, Run enabled. Steps 8–11 (the upload and Run on body) did not run on hardware: the bench was off the USB (the API's serial port had closed at 23:20 the night before, and no `/dev/ttyUSB*` or `/dev/ttyACM*` was present), so the upload timed out (`Timeout for message … type 8`) and no Run was sent. Recorded as Jeff marked it: T-038 changes neither path (its only `api_server.ts` change is `runPlaylist`; `loadScript` now also sets `needsRepair`, which neither path reads), and T-037's case 24 uploaded and ran `T-024 QA` on body with every channel `ok`.
- [x] Close out: task file to `completed/`, PLAN.md checkbox, Status and Log.
