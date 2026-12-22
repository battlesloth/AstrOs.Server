# Set up the release tracking tree

> **For agentic workers:** each story below is a full task file. Implement one story per session, in the order given, through the project's normal gates (CLAUDE.md). Use superpowers:executing-plans or superpowers:subagent-driven-development for the steps in a story's Task section.

**Goal:** 1.4's work lives only in `.docs/releases/1.4/` for both repos, with generated overviews, the backlog lives in `.docs/BACKLOG.md`, `PLAN.md` is Status, Open checks and Log, and the old plan, task and spec files are gone.

**Architecture:** story files carry YAML front matter. A dependency-free Node script reads every story under `.docs/releases/` and rewrites the generated block of each README, and also validates the tree. A GitHub workflow runs its tests and its `--check` mode on pull requests and on pushes to `develop`, because status commits land on `develop` directly. Python scripts beside the design turn the triage files into `BACKLOG.md`.

**Tech stack:** Node 22 built-ins (`node:fs`, `node:path`, `node:test`, `node:assert`), GitHub Actions, Python 3 standard library (one-off migration scripts only), markdown.

**Spec:** `.docs/specs/20261220-1809-release-tracking-tree-design.md`. Triage inputs: `.docs/specs/release-tracking-inputs/`.

## Global constraints

- Layout: `.docs/releases/<version>/<initiative>/<epic>/T-NNN-<slug>.md`, with a README at release, initiative and epic level.
- Generated blocks sit between the `overview:start` and `overview:end` HTML comment markers, each on its own line. A README holds exactly one pair, so never quote the markers in a README's text.
- Story front matter keys: `id`, `status`, `repo`, `backlog`, `pr`.
  - Statuses: `planned | ready | in-progress | in-review | done | dropped`.
  - Repos: `server | esp | both`.
  - `pr` is empty or `server#N`, `esp#N`, or both joined by `, `.
- Ids come from `.docs/releases/next-id`, one line such as `T-058`. Taking an id bumps the file in the same commit, and ids are never reused.
- Commits:
  - Every change to a story's front matter, every stub or ready text, and every regenerated README is a doc-only commit on server `develop`.
  - When the server checkout is on another branch, commit through `git worktree add ../AstrOs.Server-develop develop`.
  - A story's branch changes only its body (the implementation checklist, Contract amendments).
- Node scripts use built-ins only. There is no root `package.json`; CI uses Node 22.
- Stories that rewrite `PLAN.md` wholesale (T-055) start after the 1.3.1 release PRs have merged.
- Nothing open may be lost. Every open backlog item ends in a story, in `BACKLOG.md`, or closed by name with its reason in the `PLAN.md` Log.

## Review focus

Failure modes the design implies but no step would otherwise exercise. T-052 owns a test for each:

1. Hand-written README text outside the markers must survive a regeneration byte for byte, including the trailing newline.
2. A story file saved with CRLF line endings must parse the same as LF.
3. A `T-*.md` file with no front matter must be a validation error naming the file, not a crash. Non-story files in an epic (notes, images) are ignored.
4. A story title containing `|` must not break a table: it is escaped as `\|`.
5. An initiative with no epics, or an epic with no stories (right after a seam session creates it), must render, not crash.

## Order

T-052 → T-053 → T-054 → T-055 → T-056. T-057 follows T-055: the ESP docs point at the server's rewritten workflow.

- T-052 and T-056 change code and CI, so each goes on a feature branch with a PR and the pre-push review.
- T-053, T-054, T-055 and T-057 are doc-only and commit to `develop`.

<!-- overview:start -->
**4 of 6 done**

| Story | Title | Status | Repo | PR |
|---|---|---|---|---|
| [T-052](T-052-release-overview-generator.md) | Build the release overview generator and its check | done | server | server#186 |
| [T-053](T-053-backlog-file.md) | Move both repos' backlogs into .docs/BACKLOG.md | done | both |  |
| [T-054](T-054-seed-the-1-4-tree.md) | Seed the 1.4 tree with its initiatives, epics and stub stories | done | server |  |
| [T-055](T-055-switch-the-workflow-docs.md) | Switch PLAN.md, agentic-workflow.md and CLAUDE.md to the release tree | done | server |  |
| [T-056](T-056-remove-old-plan-files.md) | Remove the old plan, task and spec files and every link to them | in-review | server | server#187 |
| [T-057](T-057-esp-repo-switch.md) | Point AstrOs.ESP at the shared release tree and remove its old plan files | in-review | esp | esp#76 |
<!-- overview:end -->
