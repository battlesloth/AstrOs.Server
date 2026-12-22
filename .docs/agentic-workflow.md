# Agentic Development Workflow

**Scope:** how work gets decomposed, sized, tracked, and verified in this repo when the implementer is a coding agent (Claude Code). This doc owns the rationale; `CLAUDE.md` carries the condensed standing orders loaded every session. Adopted 2026-08-14, adapted from the VTT project's workflow doc. Since 2026-12-22 (T-055) the work of both repos, AstrOs.Server and AstrOs.ESP, is tracked in the release tree (§3).

---

## 1. Sizing replaces estimating

Story points estimate human effort; agents don't have velocity in that sense. What survives from estimation is the thing points secretly enforced: a **complexity cap on any single unit of work**. For humans the failure mode of an oversized story is schedule overrun. For agents it's **context exhaustion and drift** — too many concerns in one session, earlier decisions fall out of the working set, and the agent quietly contradicts itself. Agents don't run out of weeks; they run out of coherent context.

Decomposition keeps its second job: **forced design thinking**. Splitting a big task is how the seams get discovered, and the seams are where the design lives.

### The five sizing rules

A task is correctly sized when **all** of these hold. If any fails, decompose further.

1. **One session, with headroom.** The task fits comfortably in a single focused agent session.
2. **Zero unmade architectural decisions.** Implementation choices only. If an architectural decision lurks inside, split until it surfaces as its own human-reviewed step. Decisions surface to Jeff; they don't get made mid-implementation.
3. **Independently verifiable.** A concrete check proves the task is done: tests pass, a bench behavior holds, a command produces a specific result. **Verifiability is to agents what estimability is to humans** — an unverifiable task is one an agent can plausibly hallucinate completing. Verification is written down before work starts.
4. **Pinned interfaces.** The contracts the task touches are fixed before it begins. In this repo the hardest contracts cross the repo boundary: `SerialMessageType` and the wire protocol must match AstrOs.ESP firmware, and remote-config JSON must stay M5Stack-compatible. If a contract doesn't exist yet, the *first* task is "design and pin the contract" — a review-gated task producing a document, not code.
5. **Reviewable by the human.** Small enough that Jeff will actually read the diff. Review capacity is the bottleneck, not generation capacity.
   - Size the whole diff, not just the feature code. A required field added to a type that many specs build (`Script`, `Playlist`) edits every one of those specs: count them before pinning the field. T-038 (2026-12-14) had about 340 lines of feature code in a 59-file PR, 19 of those files one-line fixture edits. If the count pushes a task past what Jeff will read, split it; T-038 would have split cleanly by page (the Scripts page, then the playlists).

---

## 2. Three tiers

| Tier | When | Artifact |
|------|------|----------|
| **Quick** | Small, minimally invasive fixes during bench testing or feature review — CSS, copy, spacing, typos | None. Fix it on the active branch. If it grows, stop and promote to a story. |
| **Story** | Anything else that passes the five sizing rules as one unit | One file in the release tree: `.docs/releases/<version>/<initiative>/<epic>/T-NNN-<slug>.md` |
| **Epic / initiative** | Work that fails the sizing rules and must split into several stories | An epic is a folder of stories, and an initiative a folder of epics, each with a README. A seam session (§4) turns their stubs into ready stories. |

An initiative is a goal for a release, such as the web log viewer or the accessibility pass. An epic is a part of it that one seam session can decompose. A story is one session, one branch and one PR.

Quick-tier changes don't appear in the tree or `PLAN.md` — git history covers them.

---

## 3. The work lives in the repo

Stories are effectively **prompts**, so they belong versioned next to the code, written with agent-grade context. A three-line card is a bad prompt.

### The release tree

```
.docs/
  releases/
    next-id                    ← the next free story id, e.g. T-151
    <version>/                 ← 1.4, or a patch release such as 1.3.2
      README.md                ← the release overview
      <initiative>/
        README.md              ← goal, scope and notes; the epic table
        design.md              ← optional: the initiative's design doc
        <epic>/
          README.md            ← goal; the story table
          T-NNN-<slug>.md      ← a story
  tools/
    release-overview.mjs       ← the generator and its check
  BACKLOG.md                   ← open findings no release has taken, both repos
PLAN.md                        ← Status, Open checks, Log (§5)
```

- **One tree for both repos.** A story's `repo:` (`server`, `esp` or `both`) says where its branch and PR go. An AstrOs.ESP session commits its stories' status into this repo.
- **Slugs** are lowercase kebab-case. A README's optional `order:` front matter sets its place in the overviews.
- **READMEs** have a hand-written top (goal, scope, notes; an epic's top may list the backlog items it expects to absorb) and a generated block between the `overview:start` and `overview:end` comment markers. `node .docs/tools/release-overview.mjs` rewrites every generated block from the stories' front matter and validates the tree. Never edit inside the markers by hand. `node .docs/tools/release-overview.mjs --check` writes nothing, prints each README that would change and each validation error, and exits 1 if there are any. CI runs it as `Plan / overview` on PRs into `main`, `develop` and `release` that touch `.docs/`, and on such pushes to `develop`.
- **Design docs** live in their initiative's folder, as `design.md`. There is no separate specs folder any more.
- **`.docs/BACKLOG.md`** holds the findings and ideas no release has taken yet, from both repos: one section per area, P1 first. Each item has a permanent B-id; the next free one is named at the top of the file. B-ids are taken only on `develop`, like story ids. A branch that finds something notes it in the PR body, and the item is logged on `develop`. A story that folds in an item moves its full text into the story and lists its id in `backlog:`, and the item leaves `BACKLOG.md` in the same commit.
- **Patch releases.** A fix for a patch release (1.3.2, say) is a story in `.docs/releases/<patch>/fixes/fixes/`: one `fixes` initiative with one `fixes` epic, so every release has the same three levels. The first story that needs the folder creates it, and with it `<patch>/README.md`, `<patch>/fixes/README.md` and `<patch>/fixes/fixes/README.md`. Each has a title and the two overview marker lines. While a patch release is open, the session ritual reads its README too.
- **When a release ships:**
  - `PLAN.md`'s Log gets a closing entry with the release's done counts.
  - Unfinished stories move to the next release's folder under the same initiative and epic slugs, keeping their ids. Stories cut from scope go back to `BACKLOG.md` as items.
  - The shipped release's folder is deleted. Git keeps it ("Finding removed history" below).
  - `PLAN.md`'s Work line, and the release README named in the session ritual (§5 and `CLAUDE.md`), move to the next release. So do the paths that hard-code `1.4` in AstrOs.ESP's `CLAUDE.md` and `PLAN.md`, and in this file (`.docs/agentic-workflow.md`).

### Story ids

- Ids are `T-NNN`, one sequence for both repos. The next free id is in `.docs/releases/next-id`. Whoever creates a story takes that id and bumps the file in the same commit.
- An id is assigned when the stub is created and never reused, even after its release folder is deleted. The generator fails if an id is used twice or isn't below `next-id`.
- The id links story → branch (`feature/T-NNN-<slug>`) → PR title (`T-NNN: <title>`) → Log entry. A `both` story gets a branch with the same name in each repo.
- The shared sequence starts at T-052. Server `T-001`–`T-051` are this repo's history, and AstrOs.ESP's `T-001`–`T-016` are that repo's.

### Story files

A story is a task file from [`.docs/templates/task.md`](./templates/task.md) with YAML front matter:

```markdown
---
id: T-052
status: planned          # planned | ready | in-progress | in-review | done | dropped
repo: server             # server | esp | both
backlog: [B105, B154]    # B-ids folded into this story (from BACKLOG.md); [] if none
pr:                      # e.g. "server#190" or "esp#77"; "server#190, esp#77" for both
---
# T-052: <title>
```

- **planned** is a stub: a title, a Context paragraph, and the full text of each backlog item it folds in. The other sections stay empty.
- **ready** means Context, Contract, Task, Acceptance criteria, Out of scope and Verification are written and committed. A story becomes ready at its epic's seam session (§4).
- **in-progress** is set when work on the story begins (its branch is cut). A doc-only story is `in-progress` from its first work commit after the ready text.
- **in-review** is set when the PR opens, together with `pr:`. A story with two PRs lists `server#N` first in `pr:`, whatever order they opened in; it is `in-review` from the first PR, and `done` when both have merged.
- **done** means merged, Verification green, and the owning QA plan updated. It is set after Jeff merges the PR, by the first session that sees the merge. A doc-only story with no PR is done when its Verification is green.
- **dropped** is for a stub a seam session didn't keep (dropped or merged into another story). The file stays until the release ends, with a line saying why. In the same commit its `backlog:` becomes `[]`, and its why-line names where each item went (`T-NNN`, or back to `.docs/BACKLOG.md`).

The sections:

- **Context** — why this work exists; links to the design, log analyses, bench findings.
- **Contract (pinned — do not change)** — the interfaces this task touches but must not alter. If the contract seems wrong, stop and raise it; never adapt it silently.
- **Task** — what to do, stated tightly.
- **Acceptance criteria** — checkboxes the agent ticks as each is verified, before the PR opens.
- **Out of scope** — not decoration: the guardrail that keeps an agent from "helpfully" wandering into adjacent work and colliding with a task that hasn't happened yet. Adjacent improvements go in a note, or in `.docs/BACKLOG.md` on `develop`, not the diff.
- **Verification** — the concrete commands/bench checks that prove completion. Written before work starts.
- **Implementation checklist** — added when work *starts* (not at authoring time), on the story's branch; checked off and committed as work proceeds. Card and plan are one document. A `repo: esp` story's Implementation checklist and Contract amendments are doc-only commits on server `develop`. A `both` story keeps them on its server branch.

Everything above the checklist is written and committed **before implementation code**, on `develop`, with `status: ready` — that is the "commit the plan first" rule in its new form. For modules involving filesystem state, concurrency, network I/O, crash-recovery, or cross-process state, the story also gets a failure-mode inventory (see `CLAUDE.md`).

### Status commits

Status is read on GitHub's `develop`, so `develop` always shows the true state, firmware stories included.

- **On `develop`, as doc-only commits:** every change to a story's front matter, every stub or ready text, every regenerated README and every `PLAN.md` edit. Run `node .docs/tools/release-overview.mjs` before each such commit, the way prettier runs before a code commit, and commit the READMEs it rewrites with the change. The generator works on the checkout it sits in, so in the `develop` worktree run its copy: `node ../AstrOs.Server-develop/.docs/tools/release-overview.mjs`.
- **The ready text** is committed on `develop` before the story's branch is cut from `develop`, so the branch starts with the full story. Bring `develop` up to date with `origin/develop` first, then `git switch --no-track -c feature/T-NNN-<slug> develop`.
- **On the story's branch:** only the story's body changes: the implementation checklist and any Contract amendment made mid-work. A branch never edits front matter, generated READMEs or `PLAN.md`, so the PR merges without touching the status changes on `develop`. A doc-only story has no branch: its checklist and status flips are all on `develop`. A `repo: esp` story's Implementation checklist and Contract amendments are doc-only commits on server `develop`. A `both` story keeps them on its server branch.
- **When the server checkout is on another branch,** another session may be using it, so commit through a separate `develop` worktree: `git worktree add ../AstrOs.Server-develop develop`, created on first need. If the main checkout is on `develop`, commit there. The develop worktree `../AstrOs.Server-develop` exists only while the main checkout is on another branch. Remove it (`git worktree remove ../AstrOs.Server-develop`) once the main checkout is back on `develop`. Update `develop` in whichever checkout has it; if local status commits have diverged from `origin/develop`, ask Jeff to push before you merge.
- **Jeff pushes `develop` from VS Code.** Status commits show on GitHub once pushed. While a feature branch is checked out, `develop` is pushed separately. The agent's close-out message says when `develop` has unpushed status commits.
- **Unpushed `develop` commits ride along.** A story's branch cut from `develop`, and a project branch that `develop` is merged into, carry every `develop` commit not yet on GitHub (`git log --oneline origin/develop..develop`). Before Jeff pushes such a branch or its PR opens, name them and ask him to push `develop` first, or the PR's diff includes them.

### Finding removed history

Shipped releases' folders, and the plan, task and spec files from before the tree, are deleted. Git keeps them. To read a deleted file:

```bash
git log --diff-filter=D --oneline -- <old path>   # names the commit that deleted it
git show <sha>^:<old path>                        # prints the file as it was before that commit
```

- `PLAN.md` was rewritten, not deleted. Its project sections, its task lists and its Log before T-052 are in the version T-055 replaced: `git log --oneline -- PLAN.md` lists the commit `docs(T-055): rewrite PLAN.md to Status, Open checks and Log`, and `git show <sha>^:PLAN.md` prints the file as it was before it.
- A `T-NNN` below T-052 in this repo is a server id; its PR title (`T-NNN: <title>`) and the old files above explain it. AstrOs.ESP's `T-001`–`T-016` refer to AstrOs.ESP's history: run the recipe in that repo.

### QA lifecycle

Completing a story includes updating the owning feature's manual QA plan in `.docs/qa/` (creating it if the feature is new) — hands-on steps with expected results, runnable by someone who didn't build it. There is no per-task QA intermediate; the feature plans are the living regression suite.

### Review gates (unchanged)

Pre-commit review (`superpowers:requesting-code-review`) and the pre-push toolkit (`/pr-review-toolkit:review-pr`) run exactly as specified in `CLAUDE.md`. Copilot review on a PR is Jeff's manual option at the gate, not a standing rule.

---

## 4. Decomposition workflow (epics and initiatives)

Every story starts as a `planned` stub in its epic: a title, why the work matters, and the full text of the backlog items it folds in. Before any implementation:

1. **Seam session** (Jeff + agent, via `superpowers:brainstorming`), one per initiative, or one per epic when the initiative is large: split its scope against the five sizing rules until every piece passes. The session may re-cut, merge or drop stubs, and add stories with new ids. In the same commit a dropped or merged stub's `backlog:` becomes `[]`, and its why-line names where each item went (`T-NNN`, or back to `.docs/BACKLOG.md`). Design questions surfacing here is the point. Contracts get pinned into `.docs/` (`protocol.md`, the initiative's `design.md`).
2. **Write the ready text** of each story — context, pinned contract, acceptance criteria, out-of-scope, verification — and commit it on `develop` with `status: ready` and the regenerated READMEs.
3. **Order by dependency**, noting which stories pin contracts later stories consume. Put the order in the epic's README.
4. **Implement one story per session.** Fresh session per story unless stories are trivially small and share context.
5. **Review gate per story**: Jeff reads the diff on the PR, verification runs green, the story flips to `done`. No batching reviews across stories — that reintroduces the oversized diff through the back door.

A story that turns up outside a seam session (a bench finding, a request from Jeff) goes in the epic it fits, in the release it ships in, or in a patch release's `fixes` epic. If no epic fits, ask Jeff.

**A derived field stays off the type a save accepts.** When a contract adds a value worked out on read and never stored (a flag computed from other rows), pin it on a read-only type the read endpoints return (say, a `ScriptListEntry extends Script { needsRepair }`), not on the shared model. On the shared model, every spec that builds one gains the field, the save type requires a value it ignores, and any path that must not work the value out (playback, a hot loop) needs its own type and tests to keep it out. T-038 paid all three: the fixture edits, `upsertScript` still requiring `needsRepair`, and the `StoredPlaylist` split with `api_server.run_playlist.test.ts`, added after its pre-push review.

**Rolling wave, one epic deep.** Fully decompose an epic at its seam session, when its work is about to start, not before — stories written ahead of their contracts and spike results are thin cards. Other epics stay as `planned` stubs and scope lines in their READMEs. Exception: **cross-epic and cross-repo contracts pin early** (serial protocol changes shared with AstrOs.ESP, DB migration shapes) — contracts early, tickets late.

---

## 5. PLAN.md and the session ritual

Project state must be **externalized into artifacts the agent maintains as part of every story's definition of done**. Agent output is bursty and sessions are discontinuous; Jeff's memory doesn't grow because the codebase did. `PLAN.md` and the release README are the human's primary interface to the project — and the agent's, since per-machine agent memory is now a cache: **when memory and the repo disagree, the repo wins.** A story's status is its front matter on `develop`. `PLAN.md` holds what the tree doesn't: the session-level status, the checks merged work still owes, and the Log.

Format:

```markdown
# AstrOs Server — Plan

Work: .docs/releases/1.4/README.md (stories for both repos) · Backlog: .docs/BACKLOG.md · Workflow: .docs/agentic-workflow.md

## Status

Active:  <release and initiatives in progress, or "none">
Now:     <story ids in progress, or "—">
Next:    <story ids that follow>
Blocked: <blockers incl. cross-repo (AstrOs.ESP) waits, or "none">
Last:    <date — last completed outcome>

## Open checks

- <a bench or droid verification still owed by merged work>

## Log

<one line saying where older entries are>

- YYYY-MM-DD T-NNN — <title>
  - <short sub-bullets, one idea each>
```

- Nothing else goes in `PLAN.md`: the stories live in the tree, and the backlog in `.docs/BACKLOG.md`.
- **Verified stories are the unit of progress** — not lines, commits, or sessions.
- **Open checks** has one line per bench or droid verification that merged work still owes. Add a line when a story merges with a check left to run; remove it once the check has run.
- The **Log** is newest first: add each entry at the top. One dated entry per completed story, plus releases and process/tooling changes. Review rounds on an open PR are not logged individually — that detail survives in PR threads and branch commits. Quick-tier fixes stay out entirely. Story entries go only in this repo's Log; AstrOs.ESP's `PLAN.md` Log holds firmware-only events: releases, RCs and version bumps.

**Session ritual:**

- **Open:** read `PLAN.md` and the current release's README (`.docs/releases/1.4/README.md`) as they are on `develop` (the `develop` worktree, or `git show develop:<path>`, when this checkout is on another branch), and state status back (active work, stories in progress, next) before touching code. If the summary surprises Jeff, something is wrong *before* any code is written.
- **During:** flip story statuses on `develop` as work moves ("Status commits" in §3).
- **Close:** on `develop`, update the Status block and Open checks; add the Log entry at the top for any completed story; say whether `develop` has unpushed status commits. A session that ends without this is not finished.

---

## 6. Branching

The existing model in `CLAUDE.md` (feature branches off `develop`, PR to `develop`, Jeff merges, merge commits) already provides the property this workflow needs: one task = one branch = one reviewable diff, and `git log --first-parent develop` reads as the task log. The only changes:

- Branch naming carries the task ID: `feature/T-NNN-<slug>`.
- PR titles carry it too: `T-NNN: <title>`, with verification evidence in the body.
- One task per branch — a branch quietly accumulating several tasks is batched review wearing a git costume.

Merging remains Jeff's act; the agent never pushes (Jeff pushes via VS Code). The doc-only direct-to-`develop` carve-out is unchanged: a change is doc-only when it is limited to prose (`CLAUDE.md`, `README.md`, `PLAN.md`, `.docs/`). `.docs/tools/` is code: a change there rides a branch, a PR and the pre-push review.

---

## 7. Anti-patterns

- **Estimating anyway.** The only estimate that matters is one-session / not-one-session.
- **Thin cards.** "Fix the remote" as a task with no contract, criteria, or scope fence — the agent fills gaps with plausible inventions.
- **Batched review.** Letting several tasks land, then reviewing. Recreates the 2,000-line diff the sizing rules exist to prevent.
- **Contract design smuggled into implementation tasks.** The most expensive agent failure is a confidently implemented wrong contract — doubly so here, where the other side of the contract is firmware in another repo.
- **Status in agent memory.** Memory is per-machine and silently drifts (the Remote Redesign tracker was three shipped phases behind reality at bootstrap). Status lives in the repo, in the stories' front matter and `PLAN.md`; memory holds only non-repo facts.
- **A session that ends without updating `PLAN.md`.** That's how the drift starts.
