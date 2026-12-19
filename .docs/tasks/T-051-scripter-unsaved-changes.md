# T-051: Keep and show the scripter's unsaved changes

<!-- File: .docs/tasks/T-051-scripter-unsaved-changes.md. Branch: feature/T-051-scripter-unsaved-changes. PR title: "T-051: Keep and show the scripter's unsaved changes". -->

## Context

- Found in T-049's pre-push review, older than it (Backlog): an edit made while a save is running is marked as saved. `saveScript` (`stores/scripter.ts`) takes its snapshot when the PUT returns, of the script as it is then, not as it was sent. Leaving the page then loses the edit with no warning. Found by reading; not yet reproduced.
- Jeff, 2026-12-19: fix it, warn on a reload and on closing the tab too, and show a message at the top of the script page while there are unsaved changes.
- The warning on leaving is a router guard (`onBeforeRouteLeave` in `ScripterView.vue`), which a reload or a closed tab doesn't reach. Nothing in the app listens for `beforeunload`.
- The Remote page already has both halves: `saveRemoteControl` compares with what it sent, and the header shows an amber "Unsaved" badge beside Save.
- Nothing reads `isDirty` until the page is left. Shown on the page, it is worked out again on every change, so also at each step of a drag. Measured on a desktop, per change: 0.6 ms with 88 events (the largest script in the dev database has 89), 4 ms with 600, 34 ms with 3,000. So it stays a plain computed, with no delay or caching.

## Contract (pinned — do not change)

- `isDirty`, and what it compares (`editableSnapshot`): a script put back as it was has no unsaved changes, and a deployment status isn't one.
- `saveScript(): Promise<{ success, error? }>`, its PUT body, and that a failed save leaves the changes unsaved.
- The router guard and its text.
- The Remote page.

## Task

1. `saveScript` takes the snapshot of what it sends, before the PUT, and makes it the saved one only when the save succeeds and the script it sent is still the one in the store: the same object, not just the same id, since a script opened again takes its own snapshot.
2. While `ScripterView` is mounted, a `beforeunload` with unsaved changes asks the browser to confirm. The text is the browser's own. The listener goes when the page is left. The rule is the router guard's, `isDirty`, so it covers repairs not yet saved in the repair wizard too.
3. The scripter's header shows an amber badge, "Unsaved changes", before Save while `isDirty`. It takes no height, so the timeline doesn't move. Screen readers hear it when it appears: the live region is always there, and only the badge comes and goes.

## Acceptance criteria

- [ ] An edit made while a save runs is still unsaved after it succeeds, and the next save clears it
- [ ] A save with no edit during it leaves nothing unsaved; a failed one leaves the changes unsaved
- [ ] A save that returns after another script, or the same one, was opened doesn't change what counts as unsaved there
- [ ] Reload and close-tab ask with unsaved changes, don't without, and don't once the page is left
- [ ] The badge shows after an edit, goes after a save or when the edit is put back, and isn't there on a script just opened or a new one not yet touched
- [ ] The badge doesn't move the timeline, and the header fits at 768 px
- [ ] New QA plan `.docs/qa/scripter-unsaved-changes.md`; the Backlog item struck through
- [ ] Human-gated: Jeff's QA walk of that plan

## Out of scope

- The same warnings on the Remote page, or any other.
- Blocking edits or the Save button during a save, and two saves at once.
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
- Playwright on a copy of the dev database, with the PUT held back: drag an event while a save runs, let it finish, and the badge stays; reload asks, and after a second save it doesn't. A screenshot at 768 px.
