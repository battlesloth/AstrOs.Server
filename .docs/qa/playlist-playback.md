# QA: Playlist playback — script timing, repeat, and interrupts

The Playlists page's list layout (its own scroll area, pinned table header,
keyboard focus, read-only mode) shares its cases with the Scripts page: see
`scripts-page.md` § Layout, cases 10–15.

**Preconditions:** server running against real hardware with the Body controller UP
on the Status page; the API log visible (`docker logs -f <container>` or the log
file); the Body ESP serial console open if available. Two scripts saved **and
uploaded** to their controllers:

- **"Forty-five"** — a single event at 45.0 s on a Body channel with a visible or
  audible action (e.g. a sound or a servo move).
- **"Interrupt"** — a single event at ~0.5 s on a Body channel with a distinct action.

The API logs `dispatching script <id> from animation queue` each time the queue
sends a script; the ESP logs `Queue is full` when it drops a `SCRIPT_RUN`.

## Test cases

1. **Upgrade migrates stored durations.** Create and save "Forty-five" on a
   pre-T-004 build (1.0.1); check `sqlite3 database.sqlite3 "SELECT name,
   duration_ds FROM scripts"` shows Forty-five at `45`. Boot the new build
   against that DB **without re-saving the script**. Expected: the log shows
   `migration "8_fix_script_duration_units" was executed successfully` and
   `migration_8: recomputed duration_ds (deciseconds) for N script(s)` (only
   logged when at least one script exists; N counts every row, including
   disabled scripts the UI hides); a backup
   `database.sqlite3.backup-7_rename_remote_config_key` exists beside the DB; the
   same query shows Forty-five at `450`. Run case 2 next, still without
   re-saving — existing users get the fix only through this migration.
2. **Infinite loop cadence.** Create a playlist `Sequential, Repeatable`,
   **Repeat - Infinite**, with one Script track "Forty-five"; Run it and let it
   play ≥ 5 minutes. Expected: `dispatching script` lines for Forty-five arrive
   every ~45 s (not every ~4.5 s); the 45 s action fires once per dispatch; the
   ESP console never shows `Queue is full`.
3. **Interrupt the loop.** While case 2 runs, ~10 s into a pass, run "Interrupt"
   (remote button or Scripts page). Expected: the current pass's 45 s action
   fires, then "Interrupt" plays right after it; the loop does not resume (no
   further Forty-five dispatches in the log); no `Queue is full`.
4. **Wait after a script.** Playlist `Sequential`: Script "Forty-five", Wait
   5.0 s, Script "Interrupt"; Run. Expected: Interrupt is dispatched ~50 s after
   the start (45 s script + 5 s wait), not ~9.5 s.
5. **Re-save changes the cadence.** Move Forty-five's event to 30.0 s, save,
   re-upload, and repeat case 2. Expected: dispatches every ~30 s.
6. **Direct run then queued script.** Run "Forty-five" from the Scripts page,
   then immediately run "Interrupt". Expected: Interrupt waits for Forty-five
   (scripts are uninterruptible) and is dispatched ~45 s after Forty-five.

## Negative / edge

- **Script with no events in an infinite loop** — its duration is 0 ms. Since
  T-005 the loop is padded to one pass per second (cases 14–18); before T-005
  it re-sent the script every tick. If a flood is ever seen, **Panic Stop**
  clears the ESP queue.
- **Recovering a droid stuck in a pre-fix backlog** (ESP still replaying queued
  copies of a looped script after an upgrade): **Panic Stop**, then clear the
  panic. Expected: the ESP queue empties and the droid goes idle.
- **Downgrade** (running a pre-T-004 build against a migrated DB): the old build
  boots normally and times *unedited* scripts correctly (it already read
  deciseconds). Any script **saved** on the old build goes back to seconds —
  10× short, the flood this plan tests for — and after upgrading again,
  migration 8 does not re-run, so that script stays wrong until it is re-saved
  on the new build. Expected: re-save such scripts after re-upgrading (known
  risk, T-004; a `.docs/BACKLOG.md` item).
- **Last event's own run time** is not counted: in case 4 the Wait starts when
  Forty-five's action *starts*, so a long action overlaps the Wait (Backlog).
  This is for point events; a random span counts at its end (T-007).

## Interrupts, gaps, nested tracks, and repeat display (T-003)

**Preconditions:** as above, plus two short scripts — **"Short A"** and **"Short B"** — each with
a single event at 3.0 s (so each track lasts 3 s), and a **Sequential** playlist **"Nested"** with
tracks Short A, Short B, plus a second Sequential, Repeatable playlist saved with **Repeat -
None** (for case 13). Cases 7–12 are verifiable from the API log alone (the
`dispatching script <id> from animation queue` lines and their timestamps); with the droid
attached, also watch that the actions match. Case 13 is a UI check.

7. **Interrupt, per type.** For each type — Sequential, Interruptible; Sequential, Repeatable
   (Count 2, then Infinite); Shuffle; Shuffle with Repeat (Count 2, then Infinite); Shuffle with
   Delay; Shuffle with Delay and Repeat (Count 2, then Infinite) — make a playlist of Short A,
   Short B (delay types: Random Delay off, Delay 5.0 s), Run it, and ~1 s into the first track
   run "Interrupt". Expected: "Interrupt" is dispatched when that first track ends (~3 s after
   Run); the playlist never dispatches again — not after "Interrupt", not via repeat.
8. **Sequential waits.** Same with a **Sequential** playlist. Expected: "Interrupt" is
   dispatched only after Short B ends (~6 s after Run).
9. **Nested-only infinite loop.** Sequential, Repeatable, **Repeat - Infinite**, one Playlist
   track "Nested"; Run and let it play ≥ 3 passes. Expected: Short A / Short B alternate every
   ~3 s pass after pass; the API stays up (no restart, and no `RangeError` in `docker logs` —
   crashes reach stderr/`docker logs`, never the log file).
   Then, during a pass's **Short A**, run "Interrupt". Expected: Short B still plays, then
   "Interrupt" (the nested playlist is one track); the loop stops.
10. **Gap at the repeat boundary.** Shuffle with Delay and Repeat, **Repeat - Infinite**, Random
    Delay off, Delay 5.0 s, one track Short A; Run. Expected: dispatches every ~8 s (3 s track +
    5 s gap) — never back-to-back. During a gap, run "Interrupt". Expected: it is dispatched when
    the gap ends; no further Short A.
11. **Interrupt in a gap within a pass.** Shuffle with Delay, Random Delay off, Delay 5.0 s,
    tracks Short A, Short B; Run. When the first track's dispatch appears, wait ~4 s (into the
    5 s gap after it), then run "Interrupt". Expected: "Interrupt" is dispatched when the gap
    ends; the *other* Short track never plays (before T-003 it played first — the track picked
    before the gap).
12. **Fixed vs random delay.** Shuffle with Delay, tracks Short A, Short B: turn Random Delay
    **on** with Min 2.0 / Max 15.0 and save; then turn it **off**, set Delay 2.0, save, Run.
    Expected: the second Short is dispatched **~5 s** after the first (3 s track + 2 s gap) —
    never later (before T-003 it could be anywhere from ~5 to ~18 s). Repeat a few runs. Then,
    on a new Shuffle with Delay playlist (Short A, Short B) with Random Delay **never** on:
    Delay 10.0, save, Delay 2.0, save, Run. Expected: again ~5 s between dispatches, not up to ~13 s.
13. **Repeat dropdown display.** Set a playlist to Sequential, Repeatable + **Repeat -
    Infinite**, save; switch its type to **Sequential**. Expected: the repeat dropdown reads
    "Repeat - None" (disabled) and the count box is empty. Switch back to Sequential,
    Repeatable. Expected: "Repeat - Infinite" again. Save, reload, and check both states again.
    Then, **without reloading**, open that playlist and then another repeat-type playlist whose
    repeat is None. Expected: the second shows "Repeat - None" (not the first playlist's
    "Infinite").

### Negative / edge (T-003)

- **Panic during a gap or nested track.** During case 10's gap or case 9's nested track, press
  **Panic Stop**. Expected: no further dispatches; after clearing the panic, running
  "Interrupt" dispatches it once and nothing from before the panic returns.
- **Interrupt during a Wait track** (Sequential, Interruptible: Short A, Wait 10.0 s, Short B;
  run "Interrupt" ~2 s into the Wait) switches when the Wait ends, not immediately — by design
  (`.docs/BACKLOG.md` B181: "Interrupt during a Wait track, shuffle gap, or repeat-pass
  padding waits for the silence to end…").

## Zero-length loops (T-005)

**Preconditions:** as above, plus **"Instant"** — a script with a single event at **0.0 s**
(its length is 0) — and **"Empty"** — a script with no events. The API log shows each
`dispatching script <id> from animation queue` line with a timestamp, and one
`Repeat pass shorter than the minimum; padding` warning per padded playlist run.

14. **Zero-length script loop.** Sequential, Repeatable, **Repeat - Infinite**, one track
    "Instant"; Run for ~10 s. Expected: dispatches ~1 s apart (≈10 lines, not thousands);
    exactly **one** padding warning. Repeat with "Empty". Stop with Panic Stop or "Interrupt".
15. **Zero-length nested loop.** Make a Sequential playlist "Instants" of Instant, Instant;
    then Sequential, Repeatable, Infinite with one Playlist track "Instants". Expected: each
    pass dispatches Instant twice back-to-back, passes ~1 s apart; the API stays up.
16. **Short pass.** Sequential, Repeatable, Infinite, tracks: a script with one event at 0.3 s.
    Expected: dispatches ~1 s apart (the 0.3 s pass is padded by ~0.7 s). Then a pass longer
    than 1 s (e.g. "Short A", 3 s) keeps its own cadence (~3 s) with **no** padding warning.
17. **0 s Wait-only loop.** Sequential, Repeatable, Infinite, one Wait track of 0.0 s. Expected:
    no dispatches and no CPU spike (`top`/`docker stats` on the SBC stays flat); run "Interrupt"
    — it is dispatched within ~1 s.
18. **Interrupt during padding.** During case 14's loop, run "Interrupt" between two Instant
    dispatches. Expected: "Interrupt" is dispatched when the current 1 s pass ends (≤ ~1 s),
    and the loop does not resume.
19. **Invalid delay.** Shuffle with Delay and Repeat, Infinite, one track "Instant", Delay set to
    an absurd value (e.g. 9999999 s). Expected: one `Invalid playlist delay settings; using a
    safe value` warning and **no** flood (no dispatch after the first, since the delay is
    clamped to ~24.8 days). Running "Interrupt" during that gap waits for the gap to end (switch
    at gap end, by design), so only Panic Stop ends it — not a bug.

## Playlists that play a script needing repair (T-038)

The Playlists page flags a playlist that plays a script needing repair
(`scripts-page.md` § Scripts that need repair), through its own Script track or
a nested Playlist track. The flag is an amber `A script needs repair` badge
after the playlist's name. Play stays enabled, although a playlist's run, like
a remote's, plays the controllers' stored copy of a script that needs repair:
blocking those runs is a `.docs/BACKLOG.md` item, "Remote triggers run a script
that needs repair". The playlist editor marks each Script track whose script
needs repair with the Scripts page's `Needs repair` badge.

**Preconditions:** the QA database copy and the built API of `scripts-page.md`
§ Scripts that need repair; no hardware needed. Note `CH 1 Relay`'s id (a body
Maestro channel that `Short A`, `Point three` and six QA scripts use):
`sqlite3 $DB "SELECT id FROM maestro_channels WHERE name = 'CH 1 Relay'"`.

20. **Direct and nested playlists are flagged.**
    1. Disable `CH 1 Relay`:
       ```
       sqlite3 $DB "UPDATE maestro_channels SET enabled = 0 WHERE id = '<CH 1 Relay id>'"
       ```
    2. Open (or reload) the Playlists page.
    3. **Pass:** the badge is on `Nested`, `Seq AB`, `Shuffle delay AB` and
       `Fixed delay AB` (each plays `Short A`), on `Short pass loop` (it plays
       `Point three`), and on `Nested Loop`, whose only track is the playlist
       `Nested`.
    4. **Pass:** `Seq Test`, `Infinite Test`, `Wait Test`, `Instant Loop`,
       `Absurd delay` and `Wait loop` have no badge.
    5. **Pass:** every row's Play button is enabled.
    6. **Fail:** `Nested Loop` has no badge (the nested track isn't followed).
21. **The editor marks a Script track whose script needs repair.**
    1. Open `Nested`.
    2. **Pass:** the `Short A` track shows the `Needs repair` badge beside its
       script picker, with "Open the script to fix its channels" on hover. The
       `Short B` track shows none.
    3. Open `Nested Loop`.
    4. **Pass:** its `Nested` track, a Playlist track, shows no badge (the
       Contract marks Script tracks only; marking a Playlist track is a
       `.docs/BACKLOG.md` item, B046).
    5. Open `Seq AB` and pick `Point three` for its `Short B` track.
    6. **Pass:** that track now shows the badge. Leave without saving.
22. **Restored.** Re-enable `CH 1 Relay`, then reload the Playlists page:
    ```
    sqlite3 $DB "UPDATE maestro_channels SET enabled = 1 WHERE id = '<CH 1 Relay id>'"
    ```
    **Pass:** no playlist has the badge.

**Covered by tests (T-038):** a playlist is flagged for a script needing
repair on its own track, one level and two levels down, and in a cycle already
stored; not for an ok script, a Wait track, an empty playlist or a deleted
nested playlist; a stored cycle still ends; the flag clears once the script is
fixed; a save's flag isn't stored, and a copy keeps it. `getPlaylist` and
`getAllPlaylists` each work the flag out once, `getPlaylist` only about the
scripts its playlist reaches; `getStoredPlaylist` and the cycle check on save
never do (`playlist_repository.needs_repair.test.ts`). Playback loads nested
playlists with `getStoredPlaylist` (`playlist_converter.test.ts`), and Play and
a remote trigger queue a nested playlist without working the flag out
(`api_server.run_playlist.test.ts`). When working the flag out fails, the
editor's load and Copy answer 500, log the playlist's id, and Copy copies
nothing (`playlist_controller.test.ts`). The row's badge, Play left
enabled (`AstrosPlaylistRow.spec.ts`). The track's badge only on a Script
track whose script needs repair, following a change of script in the picker
and the store's script list (`AstrosPlaylistTrack.spec.ts`).
