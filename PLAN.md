# AstrOs Server — Plan

Work: .docs/releases/1.4/README.md (stories for both repos) · Backlog: .docs/BACKLOG.md · Workflow: .docs/agentic-workflow.md

## Status

Active:  1.4, planned in `.docs/releases/1.4/` for both repos. Its release-tracking initiative (T-052–T-057) moves the planning into that tree. 1.3.1 is released (2026-12-19): server PR #185 into `release`, bumped to 1.3.1 by `65f2130a`, carrying T-046–T-049 and T-051. AstrOs.ESP's latest release is still v1.3.0. `develop` is still `1.3.1-dev.1`: the post-release version bump hasn't been made
Now:     The release-tracking setup waits on two merges. T-056 (remove the old plan, task and spec files) is in review as PR #187. T-057's last piece (two code comments and a library README in AstrOs.ESP) is in review as ESP PR #76. T-052, T-053, T-054 and T-055 are done
Next:    Merge #187 and ESP #76, then close T-056 and T-057 out (status `done`, the acceptance boxes, T-056's Log entry and both checklists). Then the post-release bump of `develop` from `1.3.1-dev.1` (a chore PR), the Open checks below, and the ready 1.4 stories: T-018 → T-019, and T-020. T-050 is ready but held for full touch support's seam session. The rest of 1.4 starts with each epic's seam session
Blocked: nothing
Last:    2026-12-22 — T-052 merged (PR #186) and closed out; T-056 and T-057 PRs opened. Before that: the final cross-story review of T-052–T-057 and its fix wave (the workflow rules agree across both repos, B-ids are taken only on `develop`, B377–B379 logged); T-057, T-055, T-054 and T-053. 2026-12-19 — 1.3.1 released (PR #185)

## Open checks

- T-046: `firmware-ota-flash-ui.md` case 15 on the real bench. It passed on the mock bench (2026-12-18).
- T-048: `serial-cold-start.md` cases 1–3 on the real droid, on 1.3.1. If the first run still fails, the timeout line names the boards that stayed silent. If it passes, T-075, T-076 (firmware-robustness) and B002 take up T-048's follow-ups.
- T-049: `copy-timeline-event.md` case 9 on the bench (copied events on real servos), and case 7 step 7 (Ctrl-click) on a Mac.
- T-017: `system-readonly-mode.md` cases 19–20, not yet walked.
- T-031: the joint bench with AstrOs.Screen (its T-005 Panic Stop and T-006 Clear Panic), not yet run.
- 1.3.0: Jeff's test on a real droid with a Raspberry Pi, and the triage of what it finds. So far it found T-047 and T-048 (2026-12-18).
- ESP T-009: a 5-minute GPIO random span on the next bench. The master's gap mean read 202 ms against 225 expected (n = 130); the padawan read 225 (2026-11-22).
- 1.3.0: the RC.2 sign-off walk (phase 2), published as an artifact but not walked, since Jeff cut the release on phase 1 (2026-12-16): Maestro 16, 22, 25–29 on a relay or LED; watchdog 2–3; mobile-remote 5 on a phone.

## Log

Entries from T-052 on. Older entries are in the `PLAN.md` that T-055 replaced: see "Finding removed history" in `.docs/agentic-workflow.md`.

- 2026-12-22 T-052 — Build the release overview generator and its check (PR #186)
  - `.docs/tools/release-overview.mjs` reads every story's front matter under `.docs/releases/` and rewrites the generated blocks in the release, initiative and epic READMEs. `--check` writes nothing and exits 1 when a block is out of date or the tree fails validation. The validation covers bad front matter, misplaced or misnamed story files, unknown statuses, repos or `pr:` shapes, duplicate ids and ids at or above `next-id`, and a backlog id that sits in two stories or is still an item in `.docs/BACKLOG.md`.
  - 76 `node:test` tests in `.docs/tools/release-overview.test.mjs`. The new `Plan` workflow (`.github/workflows/plan.yml`, check `Plan / overview`) runs them and `--check` on PRs that touch `.docs/` and on pushes to `develop`. It uses Node 22.
  - `.docs/templates/task.md` starts with the story front matter and says what `planned` and `ready` need. Its `File:` line now names the release tree.
  - Seven Contract amendments from the pre-push review make the generator report what it used to drop silently, and make it write nothing when validation fails.

- 2026-12-22 T-057 — Point AstrOs.ESP at the shared release tree and remove its old plan files
  - AstrOs.ESP `develop` (doc-only commits): `.docs/completed-plans/`, `.docs/plans/`, `.docs/tasks/` and `.docs/templates/` are deleted, so its `.docs/` holds `qa/`, `protocol.md` and `agentic-workflow.md`. The last is now a pointer to this repo's workflow, to the `repo: esp` and `repo: both` stories here, and to the recipe for finding removed history.
  - Its `PLAN.md` is a title, the Work line, Status (v1.3.0 released; the 1.4 firmware stories named) and Log. Its `CLAUDE.md` Workflow section is restated for the shared tree: story files here, status as doc-only commits to this repo's `develop`, ids from `next-id`, `feature/T-NNN-<slug>` branches, push `develop` before a PR, `done` after the merge. Ids T-001 to T-016 are that repo's history; new ids are shared. Its other rules are unchanged.
  - The references in its QA plans, `protocol.md` and `scripts/README.md` to the removed files are dropped or reworded; where a reader still needs a design, the text says it was removed in T-057 and gives the `git log --diff-filter=D` search.
  - In review as ESP PR #76 (branch `feature/T-057-esp-repo-switch`): the two code comments that cited removed plans (`test/test_native/astros_string_utils_tests.cpp`, `scripts/version_gen.py`) and `lib/OtaForwarder/README`'s pointer, which the `*.md`-only sweep missed. Comments and prose only.

- 2026-12-22 T-055 — Switch PLAN.md, agentic-workflow.md and CLAUDE.md to the release tree
  - `PLAN.md` is now Status, Open checks and Log. The project sections, the task lists, Completed projects and the Log entries before T-052 are gone; "Finding removed history" in `.docs/agentic-workflow.md` finds them.
  - `.docs/agentic-workflow.md` §2–§5 describe the tree: the Quick, story and epic or initiative tiers; ids from `.docs/releases/next-id`; patch-release `fixes` folders and what happens when a release ships; seam sessions one epic deep; the new `PLAN.md` and session ritual. New subsections: "Status commits" and "Finding removed history". §1, §6 and §7 keep their content; §7 now says status lives in the stories and `PLAN.md`.
  - `CLAUDE.md`: each rule that named the task folder, the `PLAN.md` checkbox or Backlog, or "`PLAN.md` is authoritative" is restated for the tree, and a new "Story status" subsection names the generator, its `--check` and the `develop` worktree. A project branch is now named in its initiative's or epic's README; CI's Plan check doesn't run on PRs into one, so `--check` runs before each story's PR. The other rules are unchanged.
  - `.docs/templates/current_project.md` is deleted.
  - Open checks holds the seven checks the old Status, Next and task lists still owed, the 1.3.0 RC.2 sign-off walk among them. Left out, as settled when they were walked: T-038's `scripts-page.md` case 26 steps 8–11 (marked passed with Jeff; T-037's case 24 ran the same upload and Run on body), and T-032's `random-span-events.md` cases 8 and 10 (the converter tests pin both strings).
  - Dropped from Next: the notes on inserting spans by SQL, which `random-span-events.md` already holds.

- 2026-12-22 T-054 — Seed the 1.4 tree with its initiatives, epics and stub stories
  - `.docs/releases/1.4/` now holds the 1.4 plan for both repos: 10 initiatives (nine new, plus release tracking), 28 epics (27 new) and 93 planned stub stories, T-058–T-150. Next id: T-151.
  - Each stub has a title, a paragraph on why, and the full text of the backlog items it folds in. 93 items moved out of `.docs/BACKLOG.md` (305 → 212); merged duplicates came along in their survivor's "Also logged as" line. Its "Logging and diagnostics" and "Accessibility" sections emptied and went.
  - T-018, T-019, T-020 and T-050 moved in with `git mv`, as `ready`. T-050 is still held for the touch seam session.
  - `PLAN.md` § 1.4.0 moved to the every-controller-or-none, kangaroo-action-codes and full-touch-support READMEs, and the open local branches to delete-dead-code's stale-branches README. AstrOs.ESP's `PLAN.md` § "main.cpp decomposition" moved to esp-main-decomposition, with one stub per domain.
  - Placed by judgment, where design §6 doesn't say:
    - every-controller-or-none and kangaroo-action-codes had no epics, so each got one: `deployment` and `action-codes`.
    - AstrOs.ESP items: B356, B346, and B367 with B359 (the triage pairs them) in firmware-robustness; B355 and B364 in serial-link-recovery; B360 with B361 in script-command-safety; B347 with B043 and B308, and B369 with B370, in logs-you-can-trust.
    - `repo: both` where a story changes the protocol or both repos: B003 (in firmware-robustness, which design §6 marks esp), B015 with B163, B355, B219, B347's group, the controller log level, log forwarding and the Kangaroo codes.
    - Design §6 names one bullet each of B029 (`mockServiceWorker.js`), B054 (the two dispatch tables) and B262 (`supportsRandomSpan`). Those bullets moved into T-133, T-142 and T-136, and the items stay in `BACKLOG.md` with a pointer.
    - Stubs with no backlog item: 1.4.0's no-controller bullet (T-103; the partial-deployment bullet is T-104, with B050), the Kangaroo codes and their folded-in checks (T-108, T-109), and the stale branches (T-134). `PwmChannel` shares T-129 with B208.
    - The grouping of items into stubs is mine. Each epic's seam session may re-cut it.

- 2026-12-22 T-053 — Move both repos' backlogs into .docs/BACKLOG.md
  - Both `PLAN.md` Backlogs now live in `.docs/BACKLOG.md`: one section per area, P1 first, with permanent B-ids. Server items keep the 2026-12-20 triage's ids; AstrOs.ESP's are B346–B376. The next id is B377.
  - Carried over: 275 server items and 30 AstrOs.ESP items, 305 in all. 28 duplicates merged into 20 survivors, each with an "Also logged as" line and the facts only the duplicates held. Struck-through items weren't carried over.
  - Closed without merging, so not carried over:
    - B082: moot. m011 has run, and no released database held spans before it.
    - B086: accepted at review (a one-frame flicker on a fast wheel).
    - B185: no demand. Dropped from T-003, and nobody has asked for it.
    - B226: fixed by T-016. `initializeDatabase` stops on `MIGRATION_INTERRUPTED` before `createBackup` runs.
  - The AstrOs.ESP items were never triaged, so Claude triaged them with the server's rubric, with no review pass. Their "From the T-010 / T-011 reviews" bullet held seven findings, so it became seven items, 31 open in all. Two are P1: B356 (a reload drives a disabled Default High output active) and B367 (SD writes and reads don't check their errors). The `protocol.md` drift item merged into B219.
  - Found on the way: the toast container has had `aria-live` since `aacd24d9` (2026-12-01), so B150 may be done. It stays open, since the triage is Jeff's.
  - `make_backlog.py` (in `.docs/specs/release-tracking-inputs/`) builds the file from the pre-move `PLAN.md` files and `triage.txt`, and its coverage and count checks pass. The open local branches stay here until T-054.
