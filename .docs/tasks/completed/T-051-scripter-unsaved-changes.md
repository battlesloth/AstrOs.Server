# T-051: Keep and show the scripter's unsaved changes

<!-- File: .docs/tasks/completed/T-051-scripter-unsaved-changes.md. Branch: feature/T-051-scripter-unsaved-changes. PR title: "T-051: Keep and show the scripter's unsaved changes". -->

## Context

- Found in T-049's pre-push review, older than it (Backlog): an edit made while a save is running is marked as saved. `saveScript` (`stores/scripter.ts`) takes its snapshot when the PUT returns, of the script as it is then, not as it was sent. Leaving the page then loses the edit with no warning. Found by reading; not yet reproduced.
- Jeff, 2026-12-19: fix it, warn on a reload and on closing the tab too, and show a message at the top of the script page while there are unsaved changes.
- The warning on leaving is a router guard (`onBeforeRouteLeave` in `ScripterView.vue`), which a reload or a closed tab doesn't reach. Nothing in the app listens for `beforeunload`.
- The Remote page already has both halves: `saveRemoteControl` compares with what it sent, and the header shows an "Unsaved" badge beside Save.
- Nothing reads `isDirty` until the page is left. Shown on the page, it is worked out again on every change, so also at each step of a drag. Measured on a desktop, per change: 0.6 ms with 88 events (the largest script in the dev database has 89), 4 ms with 600, 34 ms with 3,000. So it stays a plain computed, with no delay or caching.

## Contract (pinned — do not change)

- `isDirty`, and what it compares (`editableSnapshot`): a script put back as it was has no unsaved changes, and a deployment status isn't one.
- `saveScript(): Promise<{ success, error? }>`, its PUT body, and that a failed save leaves the changes unsaved.
- The router guard and its text.
- The Remote page.

## Task

1. `saveScript` takes the snapshot of what it sends, before the PUT, and makes it the saved one only when the save succeeds and the script it sent is still the one in the store: the same object, not just the same id, since a script opened again takes its own snapshot.
2. While `ScripterView` is mounted, a `beforeunload` with unsaved changes asks the browser to confirm. The text is the browser's own. The listener goes when the page is left. The rule is the router guard's, `isDirty`, so it covers repairs applied but not yet saved. Choices still open in the repair wizard don't ask, as they don't with the guard.
3. The scripter's header shows the Remote page's warning badge, reading "Unsaved changes", before Save while `isDirty`. It takes no height, so the timeline doesn't move. Screen readers hear it when it appears: the live region comes with the header, and only the badge comes and goes. After a repair is applied, header and badge come together, so it may not be heard there.
4. Below 1024 px (`lg`) the header takes two rows (added by Jeff, 2026-12-19, during the build): the description goes under the name, and the badge under the buttons, centered on them. In one row the name gets 103 px at 768 and 230 px at 1024; the widest name in the dev database needs 166 px.
5. Opening a script, or a new one, lets go of the one before at once (from the Backlog; added after the five-agent review, as the badge made it show). Until now a script left with its changes discarded stayed in the store until the next one had loaded: its name showed, now with the badge, a reload asked about it, and on a new script Save would have saved the discarded edits.

## Acceptance criteria

- [x] An edit made while a save runs is still unsaved after it succeeds, and the next save clears it
- [x] A save with no edit during it leaves nothing unsaved; a failed one leaves the changes unsaved
- [x] A save that returns after another script, or the same one, was opened doesn't change what counts as unsaved there
- [x] Reload and close-tab ask with unsaved changes, don't without, and don't once the page is left
- [x] The badge shows after an edit, goes after a save or when the edit is put back, and isn't there on a script just opened or a new one not yet touched
- [x] While another script or a new one loads, nothing of the last one shows, can be saved or is asked about
- [x] The badge doesn't move the timeline in either layout
- [x] At 768 px and up the whole name shows, and nothing overflows; below 1024 px the description is under the name and the badge under the buttons
- [x] New QA plan `.docs/qa/scripter-unsaved-changes.md`; the Backlog item struck through
- [x] Human-gated: Jeff's QA walk of that plan

## Out of scope

- The same warnings on the Remote page, or any other.
- Blocking edits or the Save button during a save, and two saves at once.
- The other half of that Backlog item (a new script that can't be created shows no error), and a slow load that overwrites a newer one.
- The other Backlog items from T-049's review (a refused add still drawn, blank event times, the ⇄, test and delete buttons).
- iPhone and iPad: their browsers may not ask on `beforeunload`. Part of the 1.4.0 "Full touch support" item, if anything can be done.

## Verification

- In `astros_vue`: `npm run test:unit -- --run` all green, `npm run build`, format and lint clean.
- Mutations, each failing a spec:
  - the snapshot taken after the PUT
  - the snapshot kept after a failed save
  - the same-object check dropped, or made an id check
  - the `beforeunload` listener not removed, or asking with nothing unsaved
  - the badge always shown, or never
  - either load not letting go of the last script
- Playwright on a copy of the dev database, with the PUT held back: drag an event while a save runs, let it finish, and the badge stays; reload asks, and after a second save it doesn't. Screenshots at 768 and 1024 px.

## Implementation checklist

- [x] Failing specs, the bug reproduced among them, then the snapshot of what is sent
- [x] Failing specs, then the `beforeunload` question and the badge
- [x] The two-row header below 1024 px, the badge centered under the buttons (Jeff)
- [x] QA plan, and the steps of two older plans that a reload now interrupts
- [x] Five-agent review before the one code commit. Fixed: a script left with its changes discarded showed, with the badge, until the next one had loaded (Task 5); and the gaps in the specs (a new script, Save and Test, upload statuses during a save, `returnValue`)
- [x] Review of those fixes. Fixed: an older spec they had made vacuous, and stale comments. `createNewScript`'s failure no longer clears the store: it had nothing of its own to clear, and could have wiped a script opened since
- [x] 20 mutations, each failing a spec; 57 checks with Playwright on a copy of the dev database, QA cases 4 and 5 as written among them
- To the Backlog, all older than this: a new script that can't be created shows no error, a save's outcome on the wrong page, and a save that never answers leaving Test stuck
- Accepted: two saves answered out of order leave the badge on; undoing an edit during its save clears the badge until the save ends; and a Maestro event opened and saved unchanged counts as a change, as its dialog rewrites a field
- [x] Jeff's QA walk, 2026-12-19: all seven cases pass
- [x] PR #183: Copilot's review found nothing; merged 2026-12-19
