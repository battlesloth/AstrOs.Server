---
id: T-055
status: ready
repo: server
backlog: []
pr:
---
# T-055: Switch PLAN.md, agentic-workflow.md and CLAUDE.md to the release tree

## Context

- Design §4 and §8. The tree (T-054) and `BACKLOG.md` (T-053) now hold the work, so the workflow docs and `PLAN.md` change to match.
- **Start only after the 1.3.1 release PRs have merged.** This story rewrites `PLAN.md` wholesale, and the release work edits it.

## Contract (pinned — do not change)

- **`PLAN.md`** has exactly this shape (design §4): a title, one links line, `## Status`, `## Open checks` and `## Log`.
  - **Links line:** `Work: .docs/releases/1.4/README.md (stories for both repos) · Backlog: .docs/BACKLOG.md · Workflow: .docs/agentic-workflow.md`.
  - **Status** keeps today's five fields, brought up to date.
  - **Open checks** has one line per bench or droid verification still owed by merged work. Collect them from the current `PLAN.md`: T-046 real bench, T-048 droid test, T-049 bench, T-017 `system-readonly-mode.md` cases 19–20, T-031 joint bench with AstrOs.Screen, Jeff's 1.3.0 droid test, and any others it names.
  - **Log** keeps only the entries for T-052 and later. Its first line says where older entries are (the "Finding removed history" recipe).
  - Everything else goes: the project sections, Standalone tasks and Completed projects.
- **`agentic-workflow.md`:**
  - §1 (the sizing rules), §6 (branching) and §7 (anti-patterns) keep their content.
  - §2–§5 are rewritten to design §8:
    - the tiers: Quick, story, epic/initiative;
    - the tree and ids;
    - seam sessions per initiative or epic, rolling wave one epic deep;
    - `PLAN.md`'s format and the session ritual (open by reading `PLAN.md` and `.docs/releases/1.4/README.md`).
  - §3 also carries these rules from design §1–§2:
    - the id counter `.docs/releases/next-id`: take an id and bump it in one commit; ids are never reused;
    - patch-release folders: `.docs/releases/<patch>/fixes/fixes/`;
    - when a release ships: a closing Log entry; unfinished stories move to the next release under the same slugs; cut stories go back to `BACKLOG.md`; the folder is deleted;
    - design docs live in their initiative's folder (`design.md`). There is no `.docs/specs/` any more.
  - New subsections:
    - **"Status commits":** status lives on `develop`; the worktree command; a branch never edits front matter or generated READMEs; the agent says when `develop` has unpushed status commits.
    - **"Finding removed history":** `git log --diff-filter=D --oneline -- <old path>`, then `git show <sha>^:<old path>`; ESP `T-001`–`T-016` refer to AstrOs.ESP's history.
- **`CLAUDE.md` (server):** every rule that names `.docs/tasks/`, `tasks/completed/`, the `PLAN.md` checkbox, `PLAN.md`'s Backlog or "PLAN.md is authoritative" is restated for the tree, as design §8 lists:
  - Workflow and session ritual;
  - Task rules: a "committed task file" becomes "a story with status `ready`", and "Done" becomes: story `done`, QA plan updated, generator run;
  - pre-commit carve-outs: story-status-only commits;
  - Branching: story text and status on `develop`, and the branch cut after the ready commit;
  - the project-branch exception: named in the initiative or epic README.
  
  The rules not listed here stay word for word.
- **`.docs/templates/current_project.md` is deleted.**

## Task

1. **Rewrite `PLAN.md`** to the Contract.
2. **Rewrite `agentic-workflow.md`** §2–§5 and add the two new subsections.
3. **Edit `CLAUDE.md`** rule by rule. Before you start, list every match of `grep -n "\.docs/tasks\|tasks/completed\|PLAN.md\|Backlog\|task file" CLAUDE.md`, and resolve each one.
4. **Delete `current_project.md`.**
5. **Run the generator,** flip this story to `done`, and commit doc-only to `develop`.
6. **After the commit,** outside the repo: Claude updates its own memory notes that describe `PLAN.md` as the single source or the old task flow (`feedback_plan_md_authoritative.md`, `feedback_planning_workflow.md`, and any that name `.docs/tasks/`).

## Acceptance criteria

- [ ] `grep -n "\.docs/tasks\|tasks/completed\|Standalone tasks\|PLAN.md checkbox" CLAUDE.md .docs/agentic-workflow.md .docs/templates/*.md` prints nothing.
- [ ] `grep -c '^## ' PLAN.md` is `3`, and those headings are Status, Open checks and Log.
- [ ] Every open check named in the Contract is in Open checks.
- [ ] `node .docs/tools/release-overview.mjs --check` exits 0.

## Out of scope

- Deleting old plan, task and spec files (T-056).
- The ESP repo's docs (T-057).
- Changing any rule beyond where plans and tasks live: review gates, TDD, QA and i18n rules are untouched.

## Verification

- The acceptance greps print the expected output.
- Read `CLAUDE.md`'s Workflow section start to finish as a new session would. Every file it names exists.

## Implementation checklist

<!-- Added when work starts. -->
