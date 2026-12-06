# QA: Panic-State Sync + Clear

Clients can clear a server panic-stop and always know the current panic state (on load/refresh + real time). Mobile Stop-All morphs to Clear-Panic; desktop shows a Clear-Panic button under the droid when panicked.

## Preconditions
- API + Vue running; serial/controllers reachable.
- Two clients handy: a mobile browser (mobile UA or window < 768px → `/mobile`) and a desktop browser on the Status page.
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

- **Key.** The Utility page shows the stored API key (generate one there if none is set). Below, `KEY` is that key and `API` is `http://localhost:3000/api`. The server caches the key for 60 s: after generating a new one, wait a minute (or restart the API) before step 12, or the new key gets 401 (PLAN.md Backlog).
- **Panic state.** `curl -s $API/panicState` reads it; it needs no credential.

12. `curl -s -X POST -H "x-token: $KEY" $API/panicStop` → `{"message":"success"}`. The API log shows `panic stop`, `panicState` reads `{"inPanicStop":true}`, and an open web UI shows the panicked state (mobile **Clear Panic**, desktop **Clear Panic Stop**).
13. `curl -s -X POST -H "x-token: $KEY" $API/panicClear` → `{"message":"success"}`. `panicState` reads `{"inPanicStop":false}`, and the web UI returns to **Stop All**.
14. Repeat 12 with `-H "x-token: wrong"` → `Unauthorized` (401; add `-w '%{http_code}'` to see it). `panicState` stays `false`, and the log has no `panic stop`.
15. `curl -s -o /dev/null -w '%{http_code}' -X POST -H "x-token: $KEY" $API/directcommand` → `401`: a JWT-only route doesn't take the API key.
16. Steps 1–2 and 4 still work from the web UI, which sends its JWT.

## Edge cases
- Clearing when already cleared: idempotent, no crash (redundant broadcast is harmless).
- An empty `x-token` gets 401 even when the stored key is empty or unset: an unset or empty key authenticates nothing (T-031). curl drops `-H "x-token:"`; send an empty header with `curl -s -o /dev/null -w '%{http_code}' -X POST -H "x-token;" $API/panicClear` → `401`. That holds on `/remotecontrol` and `/remotecontrolsync` too, which before T-031 accepted an empty `x-token` while the stored key was empty, and answered 500 while no key was stored.
- A request with both an `Authorization` header and `x-token` is judged by its JWT alone; a valid key doesn't rescue a bad JWT.
- Panic button cooldown (~2.2s) after a hold-fire applies to both stop and clear — rapid re-press is briefly ignored.
