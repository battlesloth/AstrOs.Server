# Release tracking tree: initiatives, epics and stories in markdown

Date: 2026-12-20 · Decided with Jeff in one brainstorming session · Repos: AstrOs.Server (home of the tree) and AstrOs.ESP

## Intent

Jeff wants the 1.4 release's work laid out so he can see it at a glance: **initiatives**, then **epics**, then **stories**, in plain folders and markdown in the repo, with no Jira or Trello. Today the plan is one 1,244-line `PLAN.md` (628 lines of it backlog, 405 of it Log) plus `T-NNN` task files, and the same finding was logged up to five times without anyone noticing. The new layout has to make sense to Jeff when he browses it in VS Code or GitHub, and stay correct without anyone keeping two copies in step.

## Decisions (Jeff's)

- **Replace, don't mirror.** The tree is the only home of 1.4's work. `PLAN.md` shrinks to Status, Log and links. No status lives in two places.
- **One tree for both repos, in AstrOs.Server.** Firmware stories live here too. "No sense in keeping two sources of truth."
- **Clean out the old plan and task files.** Jeff is fine with deleting them: no human is likely to read them, and they may confuse agents.
- **1.4 scope:**
  - Named constructor fields
  - Delete dead code
  - Full touch support
  - Full accessibility pass
  - Web log viewer (change log levels on the ESP and the server on the fly; view live ESP, server and Vue logs in a page overlay)
  - Every controller or none (deployment across controllers)
  - Kangaroo action codes
  - The AstrOs.ESP `main.cpp` decomposition
  - Every P1 from the 2026-12-20 backlog triage, grouped into epics
  - Every P2 that fits one of those epics or stories
- **Status is read on GitHub's `develop`** (Jeff, 2026-12-20). Every status change is committed straight to `develop`, so `develop` always shows the true state, firmware stories included.
- **The dead-code initiative also takes a DRY review and consolidation** (Jeff, 2026-12-20).
- **Build from the triage as it stands** (Jeff, 2026-12-20). He won't send marks. The ESP items Claude triages go in without a review pass.
- **The shape** (Jeff: "looks good"):
  - a folder per initiative and per epic, a file per story;
  - a story file is the task file, with a status header;
  - the overviews are generated;
  - a single `BACKLOG.md` for both repos.

## Goals

- Jeff opens one README and sees every 1.4 initiative and epic with its progress, and can drill down by folder.
- A story is still a prompt-grade task file: Context, Contract, Task, Acceptance criteria, Out of scope, Verification, Implementation checklist.
- The `T-NNN` chain survives: story file → branch `feature/T-NNN-<slug>` → PR title `T-NNN: <title>` → Log entry.
- Status can't drift: there is one status field per story, and every rollup is generated from those fields and checked in CI.
- Agents searching the repo stop finding superseded plans and contracts.

## Non-goals

- No web board, database or external tool. Markdown and a script only.
- No change to the review gates, QA plans, branching rules or the five sizing rules.
- No rewrite of the history the old files hold. Git keeps it.
- No decomposition of the eight new initiatives here. Each gets its seam session when it starts; this design only seeds stub stories.

## Anti-goals

These would make it a failure even if it works:
- A status that must be updated in two places (README and story, or tree and `PLAN.md`).
- Overviews that someone has to edit by hand.
- An agent reading a deleted plan's half-stale contract as current.
- Losing a backlog finding in the move. Every open item either lands in a story, stays in `BACKLOG.md`, or is closed by name, with its reason, in the restructure's Log entry.

## Constraints

- Node is on every machine and CI runner. There is no root `package.json`, so the generator uses Node built-ins only.
- **Two task numbering schemes exist.** Server task numbers reach T-051 and ESP task numbers reach T-016, and the two sets are independent.
- **Jeff pushes from VS Code, never from the terminal.** So the design can't depend on pushing tags.
- The 1.3.1 release is in flight (branch `release-prep-1.3.1`). The restructure rewrites `PLAN.md` wholesale, so it lands on `develop` after the 1.3.1 release PRs merge, so neither side hits merge conflicts.
- The restructure adds a script and a CI job, so it isn't doc-only. It goes through feature branches, PRs and the pre-push review like any code change.

## Approaches considered

1. **Where the tree stands relative to `PLAN.md`.**
   - **Replace (chosen):** one source. The cost is that the workflow docs change.
   - **Beside, as a view:** nothing in the workflow changes, but every status change happens twice and drifts.
2. **ESP stories.**
   - **One tree in the server repo (chosen):** all of 1.4 in one place.
   - **A tree per repo, cross-linked:** each repo is self-contained, but 1.4 is split in two, and the log viewer would have half its epics in each.
3. **Old files.**
   - **Delete, with git history as the archive (chosen):** greps get clean.
   - **Archive folders:** about 2.6 MB of superseded contracts would stay in every agent's search results.
   - The history pointer is a `git log` recipe rather than a tag, because a tag pushed only from the terminal could be missing on other machines *(Claude's call; earlier in the session the plan was a tag)*.

## Design

### 1. Layout

```
.docs/
  releases/
    1.4/
      README.md                         ← generated rollup (hand-written intro above the markers)
      <initiative-slug>/
        README.md                       ← goal, scope, notes, links to specs (hand-written) + epic table (generated)
        design.md                       ← optional: the initiative's design doc from its seam session
        <epic-slug>/
          README.md                     ← goal (hand-written) + story table (generated)
          T-NNN-<story-slug>.md         ← a story: the task file
  tools/
    release-overview.mjs                ← the generator and checker
  BACKLOG.md                            ← everything not in a release, both repos, grouped by area
  qa/  protocol.md  agentic-workflow.md  templates/   ← kept
PLAN.md                                 ← Status, Open checks, Log, links
```

- Slugs are lowercase kebab-case. Initiative and epic folders sort alphabetically; the rollup's order comes from each README's optional `order:` front-matter field *(Claude's call)*.
- **Design docs move into the initiative's folder.** `.docs/specs/` goes away, and the folder that owns the work holds its design.
- **Patch releases** *(Claude's call)*: fixes for a patch (1.3.2, say) go in `.docs/releases/1.3.2/fixes/fixes/T-NNN-….md`, one `fixes` initiative with one `fixes` epic. That keeps every release on the same three levels, so the generator has one rule. The folder is created by the first story that needs it.
- **When a release ships:**
  - The `PLAN.md` Log gets a closing entry with the release's done counts.
  - Unfinished stories move to the next release's folder under the same initiative and epic slugs, keeping their ids. Stories cut from scope go back to `BACKLOG.md` as items.
  - The shipped release's folder is deleted. Git history keeps it (§7's recipe).

### 2. Story files

A story file is today's task template with YAML front matter added:

```markdown
---
id: T-052
status: planned          # planned | ready | in-progress | in-review | done | dropped
repo: server             # server | esp | both
backlog: [B105, B154]    # B-ids folded into this story (from BACKLOG.md); [] if none
pr:                      # e.g. "server#190" or "esp#77"; "server#190, esp#77" for both
---
# T-052: Reopen the serial port when the device comes back
```

- **planned** is a stub: title, a Context paragraph, and the full text of each folded backlog item, moved verbatim so nothing is lost. The other sections stay empty.
- **ready** means Contract, Task, Acceptance criteria, Out of scope and Verification are written and committed. This keeps today's rule that a story is written before implementation code. A story moves to ready at its epic's seam session, which may also re-cut, merge or drop stubs.
- **in-progress** is set when work on the story begins (its branch is created).
- **in-review** is set when the PR opens, together with `pr:`.
- **done** means merged, Verification green, and the owning QA plan updated.
- **Where these commits go** (Jeff: status is read on `develop`):
  - **On `develop`, as doc-only commits:** every change to a story's front matter, the stub and ready text, and the regenerated READMEs. This holds for server and ESP stories alike; an ESP session commits its status changes into the server repo.
  - **The ready text** is committed on `develop` before the story's branch is cut from it, so the branch starts with the full story. This replaces today's rule that the task file is the feature branch's first commit.
  - **On the story's branch:** only the implementation checklist and any Contract amendment made mid-work, in the story's body. A branch never edits front matter or generated READMEs, so the PR merges without touching the `develop`-side status hunks.
  - **When the server checkout is on another branch,** another session may be using it, so the agent commits through a separate `develop` worktree (`git worktree add ../AstrOs.Server-develop develop`, created on first need) *(Claude's call)*. If the main checkout is already on `develop`, it commits there.
  - **Jeff pushes `develop` from VS Code.** Status commits show on GitHub once pushed. While a feature branch is checked out, `develop` is pushed separately. The agent's close-out message says when `develop` has unpushed status commits.
- **dropped** is for a stub the seam session didn't keep. The file stays until release end, with a line saying why.
- **IDs:**
  - One sequence for both repos, starting at **T-052**: above server T-051 and ESP T-016, so no new id collides with an old one.
  - The next free id is kept in `.docs/releases/next-id`, a one-line file holding e.g. `T-052` *(Claude's call)*. Whoever creates a story takes that number and bumps the file in the same commit.
  - A counter, rather than "highest id in the tree plus one", means deleting a finished release's folder can never cause an id to be reused.
  - The generator fails if an id is reused or isn't below `next-id`. An id is assigned when the stub is created and never reused.
- **Branch and PR** live in the story's repo: `feature/T-NNN-<slug>`, PR title `T-NNN: <title>`. For a `both` story, each repo gets a branch with the same name.
- **Existing open task files move in** with `git mv` and gain front matter:
  - T-018 → named-constructor-fields, ready;
  - T-019 → delete-dead-code, ready;
  - T-020 → safety-and-reliability, ready;
  - T-050 → full-touch-support, ready but held, which its Context says.

### 3. READMEs and the generator

Every initiative and epic README has a hand-written top: goal, scope and notes. For an epic, the top also holds the backlog items it expects to absorb before stubs exist. Below that comes a generated block between `<!-- overview:start -->` and `<!-- overview:end -->`.

`node .docs/tools/release-overview.mjs` (Node ≥ 20, built-ins only):
- **Reads** every story's front matter and first `# ` heading under `.docs/releases/*/`.
- **Writes** the generated blocks:
  - **Epic README:** a table of its stories (id as a link, title, status, repo, PR) and "N of M done".
  - **Initiative README:** a table of its epics with done counts.
  - **Release README:** every initiative and its epics with progress, then a short "In progress / In review" list, then "Ready to start".
- **Validates:**
  - required keys and allowed values;
  - ids unique across the tree;
  - the file name starts with its id;
  - every epic and initiative folder has a README with the markers;
  - B-ids look like `B` + three digits and appear in at most one story;
  - no B-id in a story is still listed in `BACKLOG.md`.
- `--check` writes nothing, prints each README that would change and each validation error, and exits 1 if there are any.
- **CI:** a new `plan` job in `.github/workflows/ci.yml` runs `node .docs/tools/release-overview.mjs --check` on every PR. It needs no `npm ci`.
- **Locally:** the agent runs the generator before every commit that changes a story's front matter or a README, the same way it runs prettier today. Those commits are on `develop` (§2).

### 4. `PLAN.md` after

```markdown
# AstrOs — Plan
Work: `.docs/releases/1.4/README.md` (stories for both repos) · Backlog: `.docs/BACKLOG.md` · Workflow: `.docs/agentic-workflow.md`

## Status
Active / Now / Next / Blocked / Last, as today. Now and Next name story ids.

## Open checks
Bench and droid verifications owed by merged work, one line each.

## Log
Entries from the restructure on. Older entries: see "Finding removed history" in agentic-workflow.md.
```

- **Open checks at the time of writing:**
  - T-046's real-bench run (firmware-ota-flash-ui case 15);
  - T-048's droid test (serial-cold-start cases 1–3);
  - T-049's bench run;
  - T-017's `system-readonly-mode.md` cases 19–20;
  - T-031's joint bench with AstrOs.Screen;
  - Jeff's 1.3.0 real-droid test.
  - The builder re-reads the current `PLAN.md` for any others.
- **The ESP `PLAN.md`** becomes the same shape. Its Status covers firmware sessions, its Work line points at `../AstrOs.Server/.docs/releases/1.4/`, and it has its own Log from the restructure on.

### 5. `BACKLOG.md`

- **Sections:** one per area, using the 18 areas of the triage page (`Scripts: save, validation and upload`, `Serial link and controller commands`, …, `AstrOs.ESP (firmware repo)`).
- **Order:** within an area, P1 first, then P2, then P3, then id.
- **Item format:** `- **B105** · P1 · <bold title> — <full text>` *(Claude's call on punctuation)*, followed by an origin line (`From T-027 QA walk, 2026-12-07`). Sub-bullets are kept.
- **B-ids are permanent from here on.** They are the triage page's ids: open items in `PLAN.md` order, B001–B345, closed ones skipped. New findings take the next number.
- **Duplicates the triage merged** become one item: the survivor keeps its text and gains a line, "Also logged as B109, B189, …", with any facts only the duplicates held.
- **Struck-through (closed) items** are not carried over.
- **Items the triage closes without merging** (B082 moot, B086 accepted at review, B185 no demand, B226 probably fixed by T-016) are not carried over either. The restructure's Log entry names each with its reason. B226 is checked first: if T-016 didn't fix it, it stays in `BACKLOG.md`.
- **ESP backlog items** (25 open) were never triaged *(Claude's call: triage them now with the server's rubric)*:
  - Before the tree is built, Claude gives each one a priority, an area and an initiative, adds them to `triage.txt` / `initiatives.txt` and the triage page, and gives them B-ids after the server's highest. There is no review pass: Jeff said to build from the triage as it stands.
  - The 1.4 scope rule then applies: every P1, plus the P2s that fit an epic.
  - Candidates already visible:
    - `SERVO_TEST` with a non-numeric value aborts the master (the firmware half of B080 → script-command-safety);
    - a failed SD mount reboot-loops the boot;
    - `PANIC_STOP` has no ACK or NAK;
    - the master holds server commands for about 1 s, most of Stop All's latency;
    - the INFO-noise and false-ERROR items → logs-you-can-trust.
  - Cross-repo duplicates (such as B219 and the ESP item on `protocol.md` drift) merge under the "Also logged as" rule.
- **The four pre-workflow branches** listed at the end of today's Backlog go to delete-dead-code (stale-branches epic). They aren't backlog items.
- **Priorities and initiative tags** come from the triage page (`https://claude.ai/artifact/4dX9YPd4ca1dxrf2KWoGzN`). Its inputs are committed beside this doc in `.docs/specs/release-tracking-inputs/`: `triage.txt` (id, area, priority, reason), `initiatives.txt`, and the scripts `parse_backlog.py` and `gen.py` that read today's `PLAN.md` Backlog. They are deleted with `.docs/specs/` in the cleanup. Where `initiatives.txt` (the triage page's five-initiative view) and §6 disagree on 1.4 contents, §6 wins. Jeff will send no marks (2026-12-20).

### 6. 1.4's initial contents

Ten initiatives: Jeff's eight, plus safety-and-reliability and release-tracking. Each epic lists the backlog items it starts with (P2s that fit are included, and so are the P3s tagged to an initiative on the triage page, *Claude's call*: a "full" pass includes its small items). The stubs are created from these lists. Grouping items into stories within an epic is the builder's call: one stub per change that would be one PR.

- **safety-and-reliability** *(new; holds the P1s outside the other initiatives)*
  - serial-link-recovery: B105, B154 (+B192), B107 (+B012), B015, B163
  - mobile-stop-all: B004, B041, B018
  - run-guards: B042 (+B212), B045
  - script-command-safety: B252, B061, B116, B080
  - survive-server-restarts: B031, B032 (+B221)
  - firmware-robustness *(repo: esp)*: B001, B003
  - backups: T-020
  - fixes: B180 (compose device path), B312 (Maestro channel Test)
- **web-log-viewer**
  - logs-you-can-trust: B058 (+B109, B189, B234, B280), B159, B165, B108, B014 (+B155, B158, B164, B281), B335, B021, B043, B059, B111, B113, B191, B223, B241, B260, B298, B308, B316
  - level-control: B235, B219. Stories for the server level API and the ESP set-level command come from the seam session.
  - live-log-overlay: no backlog items yet. The seam session decides server streaming, ESP log forwarding (padawan logs cross ESP-NOW, so it needs a rate limit) and Vue console capture (local to each browser unless sent to the server).
  - secure-log-access: B011
- **every-controller-or-none**
  - Today's 1.4.0 bullets (a location with no controller; a partial deployment lets Run play mismatched copies)
  - B050, B162 (+B172), B166, B282
- **kangaroo-action-codes:** today's 1.4.0 bullets, moved verbatim.
- **full-touch-support**
  - scripter-touch: T-050, B028 (+B089, B126), B088, B095 (+B122, B129), B099, B133
  - pages-on-touch-screens: B009, B034, B072, B149, B272
  - Today's 1.4.0 text (the known gaps, the seam-session questions) moves to the initiative README.
- **accessibility-pass**
  - app-shell: B030, B035, B150 (+B156)
  - keyboard: B006, B013, B271
  - dialogs-and-notices: B039, B068, B143
  - contrast: B341
- **named-constructor-fields**
  - control-module-models: T-018, B144
  - vue-helpers: B128
- **delete-dead-code** *(title: "Delete dead code and consolidate duplication"; Jeff added the DRY review)*
  - known-dead-code: T-019, B017, B025, B053, B096, B135, B171, B208, B257, `PwmChannel` (T-018's Out of scope), and `mockServiceWorker.js` in the production web root (from B029)
  - stale-branches: `debug/serial-rx-frame-diag`, `fix/protocol-crc-doc-correction`, `feature/ota-phase2-protocol-sync`, `ota_testing`
  - dead-code-sweep: a tool-driven search for unused exports, files and dependencies across the three projects
  - dry-consolidation: one rule, one home.
    - Known duplication:
      - B106: span checks, Vue `validateSpan` vs the API's `randomSpanProblems`.
      - B145: release-time refusal rules copied into Vue.
      - B324: downgrade computed in four places.
      - B230: three different "High" thresholds for a Maestro digital point.
      - B119: the span guard not used everywhere.
      - B196: a PlaylistType traits table to replace ~7 inline checks.
      - B304: read-only reason codes listed by hand in four tests.
      - Two bullets folded into other items: B262's `supportsRandomSpan` port, and B054's two `moduleChannelType` dispatch tables that must agree.
    - Plus a tool-assisted duplicate search across the three projects (a copy-paste detector such as jscpd, the builder's pick).
    - The epic's seam session decides where rules shared by Vue and the API live: a shared module both import, or two copies pinned by agreement tests. That's an architectural choice, so it isn't made here.
    - Order: after named-constructor-fields, since both rewrite the same model files, and after known-dead-code, so nothing dead gets consolidated.
- **esp-main-decomposition** *(repo: esp; Jeff, 2026-12-20: in 1.4)*
  - Goal and recipe come from the ESP `PLAN.md` section: `main.cpp` keeps `app_main`, `init` and one-line touchpoints, following CLAUDE.md's "Extracting a domain from main.cpp", with `lib/RandomEffectsController` as the pilot.
  - extract-domains: one stub per domain:
    - interface messages (~500 lines; may split at its seam session)
    - script dispatch
    - ESP-NOW glue
    - Maestro registry
    - service and button
    - serial channels
    - thin consumer loops
- **release-tracking** *(Claude's call: the restructure itself, so its stories have a home and show as done in the rollup)*
  - setup: this design's implementation stories.

### 7. Cleanup

| Repo | Delete | Keep or rewrite |
|---|---|---|
| Server | `.docs/tasks/completed/` (48), `.docs/plans/` (28, including `plans/specs/`), `.docs/completed_plans/` (78), `.docs/specs/` (8, this file included once implemented), `.docs/code_review/` (2), `.docs/templates/current_project.md`, and `.docs/tasks/` once its four open files have moved | `.docs/qa/`, `protocol.md`, `templates/task.md` (gains front matter), `templates/failure-mode-inventory.md`, `agentic-workflow.md` (rewritten) |
| ESP | `.docs/completed-plans/` (42), `.docs/plans/`, `.docs/tasks/` (18), `.docs/templates/task.md` | `.docs/qa/`, `protocol.md`; `agentic-workflow.md` becomes a short pointer to the server's |

- **References to fix,** so nothing points at a deleted path:
  - **12 server source comments** that cite a deleted spec or plan (`spanRules.ts`, `spanSummary.ts`, `spanBarLayout.ts`, `pixiSpanEvent.ts`, `useRandomSpanForm.ts`, `types/firmware.ts`, `firmware.spec.ts`, `m011_…`, `m012_…`, `migration_6.ts`, `script_channel_label.ts`, `script_channel_state.ts`). Make each comment state the rule itself and drop the path. A `T-NNN` mention may stay.
  - **The QA plans** that cite deleted paths (`grep -l "\.docs/\(tasks\|plans\|completed_plans\|specs\|code_review\)" .docs/qa/*.md`, about 12 files) and `protocol.md`.
  - **Both repos' `CLAUDE.md`, `agentic-workflow.md` and `PLAN.md`.**
  - The 347 `T-0NN` mentions in source comments **stay**: the PR titles resolve them.
- **"Finding removed history"** goes in `agentic-workflow.md`: `git log --diff-filter=D --oneline -- <old path>` names the commit that deleted it, and `git show <that-sha>^:<old path>` prints the file. ESP's old `T-NNN` ids refer to ESP history, as its PR titles show.

### 8. Workflow docs

- **`agentic-workflow.md`** (server; the ESP copy becomes a pointer):
  - §2 tiers: Quick is unchanged. Task becomes **story**. Project becomes **initiative** or **epic**.
  - §3: the tree replaces `.docs/tasks/`, ids follow §2 above, and it gets the "Finding removed history" recipe.
  - §4: a seam session per initiative, or per epic when an initiative is large, turns stubs into ready stories. Rolling wave, one epic deep.
  - §5: the new `PLAN.md` format, and the session ritual: open by reading `PLAN.md` **and** the release README; close by updating Status and Log, with story statuses flipped as work moves.
- **Both `CLAUDE.md` files**, wherever they name `.docs/tasks/`, `completed/`, the `PLAN.md` checkbox, `PLAN.md`'s Backlog or "PLAN.md is authoritative":
  - Workflow section: story file in the tree, status flips, the generator run before committing story changes.
  - Pre-commit carve-outs: story-status-only commits replace "check-off-only updates".
  - Project-branch exception: an initiative or epic README names the project branch.
  - Branching: "Task files commit to the feature branch too" becomes "story text and status commit to `develop` (§2), and the branch is cut after the ready commit". Doc-only commits to `develop` stay allowed, which is what makes this possible.
  - "Done": the story is `done`, its QA plan is updated, and the generator has run.
- **`templates/task.md`** gains the front matter and a note on stub vs ready.
- **Claude's per-machine memory** notes that name `PLAN.md` as the single source, or describe the old task-file flow, are updated after the server PR merges. That isn't part of the repo diff.

## Left to the builder

- How to cut the implementation into stories. A suggested order:
  - (a) the generator, CI job, template and workflow docs;
  - (b) the tree, the stubs, `BACKLOG.md` and the new `PLAN.md`;
  - (c) the server cleanup and reference fixes;
  - (d) the ESP repo's cleanup, `PLAN.md`, `CLAUDE.md` and pointer.
  - (b) depends on (a). (c) and (d) follow (b).
- Generated table columns and wording, the release README's exact sections, and the front-matter parser's limits. Keep it to the keys above, so no YAML library is needed.
- How stub stories are cut within each epic, and their titles.
- Whether `BACKLOG.md` gets a short table of contents by area.
