# QA: Panic-State Sync + Clear

Clients can clear a server panic-stop and always know the current panic state (on load/refresh + real time). Mobile Stop-All morphs to Clear-Panic; desktop shows a Clear-Panic button under the droid when panicked.

## Preconditions
- API + Vue running; serial/controllers reachable.
- Two clients handy: a browser on the mobile remote (`/mobile`, opened by its address, or by the navbar's Mobile view button on a phone or an Android tablet, or in a window under 768 px) and a desktop browser on the Status page.
- Tail the API log: `tail -f ~/.config/astrosserver/logs/astros-*` (look for `panic stop`).

## Trigger + morph (mobile)
1. On mobile, hold **Stop All** (~600ms) → API log shows `panic stop`; the button **morphs** to a blue **Clear Panic** (not red), caption reads "Hold to re-enable control".
2. Hold the **Clear Panic** button (~600ms) → API logs the clear; the button morphs back to red **Stop All**.

## Real-time cross-client sync
3. With the desktop on the Status page, trigger panic from mobile → within a moment the desktop shows the panic-stop hint ("The droid is in panic stop — control is disabled until cleared.") + a **Clear Panic Stop** button under the droid (no refresh).
4. Click **Clear Panic Stop** on desktop → the mobile button morphs back to **Stop All** live (no refresh).
5. Open a second mobile/desktop client while panicked → it shows the panicked state immediately (WS on-connect snapshot).

## Load / refresh awareness
6. Trigger panic, then **hard-refresh** the mobile view → it still shows **Clear Panic** (GET `/api/panicState` hydrate + on-connect snapshot).
7. Hard-refresh the desktop Status page while panicked → the **Clear Panic Stop** button is present on first paint.

## Clear from either surface
8. Trigger from mobile, clear from desktop → both reflect cleared. Trigger from one device, clear from the same device → reflects cleared.

## Read-only / flash interplay
9. Put the server in read-only mode (DB recovery) → **Stop All and Clear still work** (panic is exempt from the read-only write-guard).
10. During an active firmware flash, panic stop/clear are **intentionally blocked** (423) to protect the in-flight transfer — verify the action is rejected (no serial interleave). (Edge; only if a flash is easy to start.)

## Failure feedback
11. Disconnect the server, then hold Clear on mobile → an **error toast** ("Couldn't clear panic") appears; the desktop Clear button likewise toasts on failure.

## API key (AstrOs.Screen)
T-031: `/panicStop` and `/panicClear` also accept the API key in an `x-token` header, for AstrOs.Screen, which can't hold a JWT. The web UI keeps its JWT. Every other route keeps its own credential.

- **Key.** The Utility page shows the stored API key (generate one there if none is set). Below, `KEY` is that key and `API` is `http://localhost:3000/api`. The server caches a key for 60 s from its last lookup: if a key was already stored and looked up in the last minute, a newly generated one can get 401 until then. Wait a minute or restart the API before step 12 (`.docs/BACKLOG.md` B110). A first key works at once.
- **Panic state.** `curl -s $API/panicState` reads it; it needs no credential.

12. `curl -s -X POST -H "x-token: $KEY" $API/panicStop` → `{"message":"success"}`. The API log shows `panic stop`, `panicState` reads `{"inPanicStop":true}`, and an open web UI shows the panicked state (mobile **Clear Panic**, desktop **Clear Panic Stop**).
13. `curl -s -X POST -H "x-token: $KEY" $API/panicClear` → `{"message":"success"}`. `panicState` reads `{"inPanicStop":false}`. Mobile returns to **Stop All**, and the desktop **Clear Panic Stop** button disappears.
14. Repeat 12 with `-H "x-token: wrong"` → `Unauthorized` (401; add `-w '%{http_code}'` to see it). `panicState` stays `false`, and the log has no `panic stop`.
15. `curl -s -o /dev/null -w '%{http_code}' -X POST -H "x-token: $KEY" $API/directcommand` → `401`: a JWT-only route doesn't take the API key.
16. Steps 1–4 still work from the web UI, which sends its JWT.

## Edge cases
- Clearing when already cleared: idempotent, no crash (redundant broadcast is harmless).
- An empty `x-token` gets 401 even when the stored key is empty or unset: an unset or empty key authenticates nothing (T-031). Before T-031, `/remotecontrol` and `/remotecontrolsync` accepted an empty `x-token` while the stored key was empty, and answered 500 while no key was stored. The UI can't blank the key, so this needs the database:
  1. Note the key (Utility page). Blank it: `sqlite3 $DB "UPDATE settings SET value='' WHERE key='apikey'"`, where `$DB` is the API's `database.sqlite3` (`~/.config/astrosserver/`, or under `DATABASE_PATH`). Restart the API, so no cached key answers instead.
  2. curl drops `-H "x-token:"`; send an empty header with `-H "x-token;"`. `curl -s -o /dev/null -w '%{http_code}' -X POST -H "x-token;" $API/panicClear` → `401`. Both remote routes are GET: `curl -s -o /dev/null -w '%{http_code}' -H "x-token;" "$API/remotecontrol?id=x"` → `401`, and the same for `$API/remotecontrolsync` → `401`.
  3. Repeat 2 after deleting the row (`DELETE FROM settings WHERE key='apikey'`) and restarting: still `401` each, not 500.
  4. Put the noted key back: `sqlite3 $DB "INSERT INTO settings (key, value) VALUES ('apikey', '<noted key>')"`, and restart the API. The Screen keeps working with it.
- A request with both an `Authorization` header and `x-token` is judged by its JWT alone; a valid key doesn't rescue a bad JWT.
- Panic button cooldown (~2.2s) after a hold-fire applies to both stop and clear — rapid re-press is briefly ignored.
