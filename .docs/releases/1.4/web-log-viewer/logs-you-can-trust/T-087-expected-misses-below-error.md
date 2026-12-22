---
id: T-087
status: planned
repo: server
backlog: [B021, B059, B113, B260]
pr:
---
# T-087: Log expected misses and refusals below ERROR

## Context

Several handled cases log at ERROR as if something broke: an unknown login name, a missing channel that the tolerant load expects, an API key not saved yet, and a save the API refuses. They bury real errors. T-086 works in the same repositories; the seam session may merge the two.

### B021

- **B021** · P3 · **Login: one ERROR line per unknown username** (T-039's out of scope). `UserRepository.getByUsername` logs at ERROR on every miss, so each login request naming an unknown user writes an ERROR line. (The login page always sends `admin`, so these come from API callers.) A miss at login isn't an error: log it below ERROR there (e.g. move the log from `getByUsername` to its callers), keeping the throw `changePassword` relies on for its 500. Log no username (people type passwords into it, and the logs go into bug reports). A miss on the seeded `admin` row itself is worth an ERROR: a broken database otherwise looks like a wrong password.
  - From 1.3.0-RC.1 release regression (2026-12-14)

### B059

- **B059** · P3 · **The tolerant load logs an error for every missing channel.** `getScriptAllowingMissing` tolerates the `NoResultError`, but each channel reader (`readMaestroChannel`, `readGpioChannel`, `readUartChannel`, `readI2cChannel`, `readKangarooChannel`) logs at error level before throwing it. Opening a script whose module was deleted adds one error line per missing lane (`UartRepository.readMaestroChannel`, the message alone: the `logger.error('…', err)` item above), though nothing failed; since T-037 so does each refused upload of it (`scripts-page.md` case 20), and since T-038 every load of the Scripts, Playlists and Remote Control pages (the latter two call `getScriptIdsNeedingRepair` two and three times), and of a playlist in the editor or by Copy. `getScriptIdsNeedingRepair` reads channels the same way, but stops at a script's first broken channel, so it adds at most one line per flagged script per call (only for a missing row); it logs no warning of its own, so the fix leaves those loads silent (the badge says it). Playlist saves and runs don't read channels: they load with `getStoredPlaylist`. The load's own warning (`readScriptChannels: channel row gone or type unknown; loaded as missing`, with the script, lane and channel ids) already says what happened. The span save's lookup (`loadAndValidateSpanChannels`) logs the reader's line too. Options: the readers return `undefined` for no row (`executeTakeFirst`) and their callers decide, or log a missing row below error; keep the load's warning either way.
  - From T-034 (2026-12-12)

### B113

- **B113** · P3 · **No stored API key costs two log lines per request the key check sees.** `SettingsRepository.getSetting` logs an error-level line for the missing row (without its cause, so it reads like a real DB failure), then the validator warns `API key not set`. That's every `/remotecontrol*` request, and every panic request with `x-token` and no `Authorization`, until a key is saved; a fresh install starts this way. A non-throwing lookup for the validator drops both the noise and its `NoResultError` check. (Same root as the `GET /api/settings?key=apikey` 500 below.)
  - From T-031 reviews (2026-12-05)

### B260

- **B260** · P3 · **A refused save logs at error level (T-009 review).** For a client's 400, the repository logs `refusing event …` at error (T-007's refused-save test pins the level), the controller warns, and a missing channel adds the loader's own `logger.error('GpioRepository.readGpioChannel', err)`, whose `err` pino drops (the 89-calls item). Move the refusal to `warn` when that test may change.
  - From T-007 (2026-10-27)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
