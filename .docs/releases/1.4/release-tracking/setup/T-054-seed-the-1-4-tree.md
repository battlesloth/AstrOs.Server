---
id: T-054
status: done
repo: server
backlog: []
pr:
---
# T-054: Seed the 1.4 tree with its initiatives, epics and stub stories

## Context

- Design §6 lists 1.4's ten initiatives, their epics, and the backlog items each epic starts with.
- This story creates those folders and READMEs and a stub story for each change that would be one PR. It moves each folded item's text out of `.docs/BACKLOG.md` into its stub.
- It also moves the four open task files (T-018, T-019, T-020, T-050) into the tree.
- Stubs are `planned`. They become `ready` at their epic's seam session, which may re-cut, merge or drop them.
- Depends on T-052 (the generator) and T-053 (`BACKLOG.md`, and the ESP triage).

## Contract (pinned — do not change)

- **Folders and slugs:** exactly design §6's, with initiative titles as given there. For example, delete-dead-code is titled "Delete dead code and consolidate duplication".
  - Initiative README `order:` values give this order in the rollup:
    1. safety-and-reliability
    2. web-log-viewer
    3. every-controller-or-none
    4. kangaroo-action-codes
    5. full-touch-support
    6. accessibility-pass
    7. named-constructor-fields
    8. delete-dead-code
    9. esp-main-decomposition
    10. release-tracking (already `order: 99`)
- **Initiative README:** `# <Title>`, then a goal paragraph, scope notes, and the questions for its seam session, then the markers.
  - **Text that moves verbatim from `PLAN.md` § "1.4.0 (planned, after the 1.3.0 release)":**
    - The every-controller-or-none bullets go to that README.
    - The Kangaroo bullets go to kangaroo-action-codes.
    - The "Full touch support" text (its known gaps and seam-session questions) goes to full-touch-support.
  - **For web-log-viewer:** Jeff's goal (change log levels on the ESP and the server on the fly; view live ESP, server and Vue logs in a page overlay) and design §6's seam-session questions.
  - **For esp-main-decomposition:** the goal, recipe and pilot from AstrOs.ESP `PLAN.md` § "main.cpp decomposition".
- **Epic README:** `# <Title>`, a goal paragraph, then the markers.
  - The stale-branches epic README lists the four branches from `PLAN.md`'s "Open local branches", with their one-line descriptions.
  - The dry-consolidation README states the open question for its seam session: shared module or agreement tests.
- **Stub story:**
  - Front matter: `status: planned`, `repo` per design §6 (esp for firmware-robustness and esp-main-decomposition), and `backlog: [...]` listing every B-id it folds in. That includes each merged duplicate's survivor; the duplicates' ids stay in its "Also logged as" line.
  - Title: imperative and one line.
  - `## Context`: one paragraph on why, then each folded item's full text from `BACKLOG.md`, moved (cut, not copied), each under `### B###` with its origin line.
  - The other template sections stay as empty headings.
- **Stories that need no backlog item** are created as stubs with `backlog: []`:
  - esp-main-decomposition: the seven domain extractions;
  - web-log-viewer: the level-control and live-log-overlay stories design §6 names;
  - delete-dead-code: dead-code-sweep and the DRY tool search.
- **Moved task files** are moved with `git mv`, keeping their body, and gain front matter:
  - T-018 → `named-constructor-fields/control-module-models/T-018-named-constructor-fields.md`, `ready`.
  - T-019 → `delete-dead-code/known-dead-code/T-019-delete-timeline-rendering.md`, `ready`.
  - T-020 → `safety-and-reliability/backups/T-020-prune-backups-by-migration.md`, `ready`.
  - T-050 → `full-touch-support/scripter-touch/T-050-event-menu-long-press.md`, `ready`. Its Context gains one line: "Held for the touch seam session (Jeff, 2026-12-19)."
- **Ids:** taken in order from `.docs/releases/next-id`, which is bumped to one past the last id used.

## Task

1. **Create the ten initiative folders** with their READMEs, moving the `PLAN.md` § 1.4.0 text verbatim.
2. **For each epic in design §6,** in the order listed, create the folder and README. Then cut its backlog items into stubs, grouping items that one PR would fix together.
   - Add the ESP P1s, and the ESP P2s that fit an epic, from T-053's triage; the `SAFE` and `ESPMAIN` tags show where.
   - Design §6 names the likely places:
     - firmware-robustness;
     - script-command-safety, for the firmware half of B080;
     - logs-you-can-trust.
3. **`git mv` the four task files** and add their front matter.
4. **Move "Open local branches"** from `PLAN.md` into the stale-branches README.
5. **In `PLAN.md`:**
   - Remove § "1.4.0 (planned, after the 1.3.0 release)" and its T-050 line.
   - Remove the T-018, T-019 and T-020 lines from Standalone tasks.
   - Add `1.4 work: .docs/releases/1.4/README.md (T-054).` under Status.
6. **In AstrOs.ESP `PLAN.md`:** replace § "main.cpp decomposition" with `Moved to AstrOs.Server .docs/releases/1.4/esp-main-decomposition/ (T-054).` Doc-only, so it commits to ESP `develop`.
7. **Run the generator,** then `--check`. The check also proves no folded B-id is still in `BACKLOG.md`.
8. **Flip this story** to `done`. Commit doc-only to server `develop`.
9. **Split point:** if this outgrows one session, stop after the first four initiatives in `order`. Leave the rest of step 2 for a new story, taking the next id.

## Acceptance criteria

- [x] All ten initiatives and every epic in design §6 exist, each README with its markers.
- [x] Every B-id design §6 names (and each ESP item tagged `SAFE`/`ESPMAIN`, or placed by step 2) is in exactly one story's `backlog:` and is no longer an item in `.docs/BACKLOG.md`.
  - Except B029, B054 and B262: design §6 names one bullet of each, so those bullets moved (into T-133, T-142 and T-136) and the items stay in `.docs/BACKLOG.md`, each with a pointer.
- [x] `git log --follow --oneline .docs/releases/1.4/named-constructor-fields/control-module-models/T-018-named-constructor-fields.md` shows T-018's commits from before the move.
- [x] `PLAN.md` no longer has the 1.4.0 section, or the T-018, T-019 and T-020 lines.
- [x] `node .docs/tools/release-overview.mjs --check` exits 0 (run with T-052's branch generator, `--root` this checkout, until T-052 merges).

## Out of scope

- Writing any stub's Contract, Acceptance criteria or Verification. That's each epic's seam session.
- Seam-session decisions (the shared module vs. agreement tests, log forwarding, touch scope).
- `PLAN.md`'s new shape (T-055).

## Verification

- `node .docs/tools/release-overview.mjs --check; echo $?` prints `0`.
- `.docs/releases/1.4/README.md` lists ten initiatives in the order above.
- A count of `^- \*\*B` in `.docs/BACKLOG.md` before and after differs by exactly the number of B-ids in the new stories' `backlog:` lists (not counting "Also logged as" ids).

## Implementation checklist

- [x] Initiatives safety-and-reliability (with T-020), web-log-viewer, every-controller-or-none, kangaroo-action-codes and full-touch-support (with T-050; PLAN.md § 1.4.0 out), accessibility-pass and named-constructor-fields (with T-018), delete-dead-code (with T-019; open local branches out) and esp-main-decomposition, committed in five steps.
- [x] AstrOs.ESP `PLAN.md` § "main.cpp decomposition" points here.
- [x] Verification: `--check` exits 0; the rollup lists ten initiatives in order; `BACKLOG.md` items 305 → 212, and the stories' `backlog:` lists hold 93 ids; every removed `BACKLOG.md` line is in the tree.
- [x] `PLAN.md` Log entry; status `done`; overviews regenerated.
