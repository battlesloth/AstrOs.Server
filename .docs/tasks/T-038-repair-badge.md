# T-038: Flag a script that needs repair on the Scripts page, and warn on its playlists

<!-- File: .docs/tasks/T-038-repair-badge.md. Branch: feature/T-038-repair-badge, off the project branch feature/scripter-repair-wizard (PR --base feature/scripter-repair-wizard). PR title: "T-038: Flag a script that needs repair on the Scripts page, and warn on its playlists". -->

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

- [ ] `needsRepair` is true for a script with a `disabled`, `missing` or `typeChanged` channel, and false otherwise, from `getScripts`, `getScript` and `getScriptAllowingMissing`.
  - Mutation: count only `missing`.
- [ ] A playlist's `needsRepair` is true for a direct and for a nested flagged script, and false otherwise.
- [ ] A flagged script's row shows the badge (with text, and a `title`), and its Run is disabled. Upload stays enabled.
- [ ] The Playlists page and the editor show their warnings.
- [ ] Every string comes from `enUS.json`. QA plans updated.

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

<!-- Added when work starts. -->
