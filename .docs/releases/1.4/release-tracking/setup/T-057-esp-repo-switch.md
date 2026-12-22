---
id: T-057
status: in-review
repo: esp
backlog: []
pr: esp#76
---
# T-057: Point AstrOs.ESP at the shared release tree and remove its old plan files

## Context

- Design §4, §7 and §8. Jeff (2026-12-20): one tree, in the server repo ("no sense in keeping two sources of truth").
- After T-053 and T-054, the ESP backlog and the main.cpp decomposition already live in the server repo. This story makes the ESP repo's docs say so, and removes its old plans.
- Depends on T-055: the ESP docs point at the server's rewritten workflow.
- The ESP `CLAUDE.md` allows doc-only commits straight to `develop`, and this story is doc-only.

## Contract (pinned — do not change)

- **Deleted** from AstrOs.ESP:
  - `.docs/completed-plans/`;
  - `.docs/plans/`;
  - `.docs/tasks/`;
  - `.docs/templates/task.md`, and `.docs/templates/` if that leaves it empty.
- **Kept:** `.docs/qa/` and `.docs/protocol.md`.
- **`.docs/agentic-workflow.md`** becomes a short pointer:
  - the workflow is `../AstrOs.Server/.docs/agentic-workflow.md`;
  - stories for this repo are the `repo: esp` or `repo: both` files under `../AstrOs.Server/.docs/releases/`;
  - removed history is found with the recipe there.
- **`PLAN.md`:**
  - the title, the line `Work: ../AstrOs.Server/.docs/releases/1.4/README.md (stories for both repos; this repo's are repo: esp)`, `## Status` and `## Log`;
  - Status is brought up to date;
  - Log starts with this story's entry, then a line pointing at the recipe for older entries.
- **`CLAUDE.md` (ESP):** the Workflow section is restated for the shared tree.
  - Story files live in the server repo.
  - Status changes are doc-only commits to server `develop`, through `../AstrOs.Server-develop` when the server checkout is on another branch.
  - Ids come from the server's `.docs/releases/next-id`.
  - Branches stay `feature/T-NNN-<slug>` in this repo.
  - "Task IDs here are independent of AstrOs.Server's" is replaced by "Ids T-001 to T-016 are this repo's history; new ids are shared."
  - Every other rule is unchanged.
- **References** to deleted paths in `.docs/protocol.md` and other kept files are dropped, or replaced with the `T-NNN` that built the feature.

## Task

1. In AstrOs.ESP, run `grep -rnE "\.docs/(tasks|plans|completed-plans)|PLAN\.md" --include=*.md --include=*.cpp --include=*.hpp --include=*.h --include=*.py --include=*.yml . | grep -v .pio` and save the list.
2. Delete the folders with `git rm -r`.
3. Rewrite `agentic-workflow.md`, `PLAN.md` and `CLAUDE.md`'s Workflow section to the Contract.
4. Fix the remaining references from step 1.
5. Re-run the grep. Only the pointer lines in `CLAUDE.md`, `PLAN.md` and `agentic-workflow.md` may remain.
6. Commit doc-only to ESP `develop`.
7. In the server repo, flip this story to `done`, run the generator, and commit doc-only to `develop`.

## Acceptance criteria

- [ ] The step-5 grep prints only the pointer lines.
- [ ] `git -C ../AstrOs.ESP ls-files .docs` lists only `.docs/qa/`, `.docs/protocol.md` and `.docs/agentic-workflow.md`.
- [ ] Every path that ESP's `CLAUDE.md` names exists, in the ESP repo or in the server repo.
- [ ] Server `node .docs/tools/release-overview.mjs --check` exits 0.

## Out of scope

- Firmware code.
- The ESP `CLAUDE.md`'s non-workflow rules: build, flashing, known-fragile areas, the main.cpp extraction recipe.

## Verification

- The acceptance commands above.
- Read ESP `CLAUDE.md`'s Workflow section as a new firmware session would. It finds the next story through `../AstrOs.Server/.docs/releases/1.4/README.md`.

## Implementation checklist

Written at PR time. The work began before `repo: esp` checklists had a home (server `develop`). The commits below are AstrOs.ESP's.

- [x] The old plan, task and template folders removed (`d4ec98b`).
- [x] `agentic-workflow.md`, `PLAN.md` and `CLAUDE.md`'s Workflow section point at the shared tree (`ceaefc5`). The QA plans, `protocol.md` and `scripts/README.md` drop their references to the removed files (`1cfd7e7`).
- [x] Review fixes:
  - `protocol.md`'s pointer is fixed, and its spec-citing lines are byte-identical to the server's (`17ec5bd`, `caf0b99`).
  - `CLAUDE.md` matches the server's workflow rulings (`2a713d0`, `e4254d1`, `116e7cc`).
  - The removed code review can be recovered from `code-review-phase-a.md` (`ac9ae54`).
- [x] The code comments that cited removed plans, and `lib/OtaForwarder/README`'s pointer, are on branch `feature/T-057-esp-repo-switch` (`ec5e002`, `624f226`): ESP PR #76. The README was found by a whole-repo sweep at PR time, because step 1's grep covers no extension-less files.
- [ ] ESP PR #76 merged. Then the acceptance commands and Verification run again on ESP `develop`, and the status goes to `done`.
