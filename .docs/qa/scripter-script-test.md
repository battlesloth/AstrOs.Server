# QA: Scripter — Script Test modal (upload + run)

**Preconditions:** server running against real hardware with the Body and Core
controllers UP on the Status page (Dome optional); a saved script with at least
one channel event (e.g. "Servo Test"); a browser on `/scripter/<id>` with the
WebSocket connected and the console open.

## Test cases

Skipped random spans (the upload's warning toasts, shown over this modal) are
covered by `random-span-events.md` case 15.

1. **Test on a previously uploaded script.** Precondition: the Scripts page shows
   green Body/Core badges with dates for this script (it has been uploaded
   before). Click **Test**. Expected: "Saving script..." interrupt, then the
   Script Test modal opens; Body and Core captions read "Uploading"; **Run** is
   disabled; no console errors — specifically none of
   `Cannot access 'setCaption' before initialization`,
   `reading 'subTree'`, `reading 'nextSibling'`.
2. **Per-location ack.** Expected: each assigned location flips to "Success"
   only when its own controller acks; the other stays "Uploading" meanwhile.
   Run stays disabled until every assigned location reads "Success"; then the
   status line reads "Upload Complete." and Run enables.
3. **Unassigned location.** With no Dome controller assigned. Expected: Dome
   caption reads "Not Assigned" from the start; completion does not wait for it.
4. **Run.** Click **Run**. Expected: the script runs on the droid; the modal
   closes.
5. **Repeat without reload.** Click **Test** again on the same script. Expected:
   captions start at "Uploading" again (not a carried-over "Success"), Run is
   disabled again until both acks arrive; no console errors.
6. **New script.** New Script → add a channel and an event → **Test**. Expected:
   same flow as case 1 (a new script carries NOT_UPLOADED entries for every
   location).
7. **Scripts page badges.** After case 2, open the Scripts page. Expected: the
   Body/Core badges show the new upload timestamp (tooltip).
8. **Cancel mid-upload.** Click **Test**, then **Cancel** before the acks arrive.
   Expected: modal closes; late acks update the Scripts page badge without
   console errors.

## Negative / edge

- **Failed ack** (controller NAKs, or serial timeout): the location caption reads
  "Failed". Known gap: Run may still enable because the completion check is
  sum-based (Backlog, from T-002) — record, do not block on it.
- **Route-leave prompt.** After a Test with no edits, navigating away must NOT
  prompt "unsaved changes" — the upload-status reset does not dirty the script.
- **Previously deployed, now unassigned location** (controller removed after an
  earlier upload): the stale entry is ignored; the caption stays "Not Assigned"
  and it does not block completion.
- **Late ack from a cancelled run.** Acks carry no run id. If **Test** is clicked
  again while a previous run's ack is still in flight, that ack can flip its
  location to "Success" early in the new run. Known gap (Backlog, from the T-002
  review); avoid back-to-back Test clicks when reading results.
- **Upload request rejected** (serial port unavailable → 503 without a reason
  code, a 500, a 423 during a firmware flash, or offline; e.g. stop the serial
  link or the API, then click **Test**): the status line and each assigned
  location's caption read "Failed", an unassigned location keeps "Not
  Assigned", Run is disabled (whether acks arrive before or after the failure),
  and neither a skipped-span warning nor an error toast shows. Before
  T-010 the modal stayed at "Uploading script..." (its catch could never run,
  since the store answers a failure instead of throwing).
- **Upload refused** (T-026: the server can't convert a point event, so it
  answers 422 and posts nothing). Use the database copy and the fixture
  script of `scripts-page.md` § Refused upload (`$DB`, the API started, `QA
  gpio` and N as its preconditions say; regression 1.3.0-RC.1: the fixture
  need not be `T-008 QA`). Open the scripter on that script, and only then
  disable its GPIO point's channel:
  `sqlite3 $DB "UPDATE gpio_channels SET enabled = 0 WHERE name = 'QA gpio'"`
  (for another script, disable its point's own channel).
  Opened after the channel is disabled, the script opens in the repair
  wizard instead of the timeline (`scripter-repair-wizard.md`), which is why
  the order matters. Click **Test**: the
  save lands, then the upload is refused. Expected: the captions as above
  (Failed, or Not Assigned for an unassigned location), Run disabled, and one red toast over
  the modal for 10 s: "Script not uploaded: N event(s) use a channel that is
  disabled or can't be found. Check the Modules page", N being the script's
  point events on that channel (1 for `T-008 QA`). No ack arrives.
  Re-enable the channel afterwards.
- **No assigned locations** (degenerate — migration_0 seeds Body → master, but the
  assignment can be cleared through the locations API): the modal stays at
  "Uploading script..." with Run disabled; use Cancel. Known gap (Backlog).
- **Console noise (expected, Backlog):** `[intlify] Not found 'Saving script...'`,
  the `<Suspense>` single-root warning on route load, and
  `Script status update skipped: script <id> not found in store` (logged when the
  scripter was opened by direct navigation, so the scripts-list store is empty)
  are known and harmless.
