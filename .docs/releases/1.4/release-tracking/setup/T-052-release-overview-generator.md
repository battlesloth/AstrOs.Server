---
id: T-052
status: done
repo: server
backlog: []
pr: server#186
---
# T-052: Build the release overview generator and its check

<!-- Branch: feature/T-052-release-overview-generator. PR title: "T-052: Build the release overview generator and its check". -->

## Context

- The release tree's overviews (release, initiative and epic READMEs) are generated from the story files' front matter, so status lives in one place (design §3).
- This story builds the generator, its tests and its CI check.
- It also adds the front matter to the task template, because the template and the generator share the format.
- The six bootstrap READMEs and stories in `.docs/releases/1.4/release-tracking/` already exist with empty generated blocks. This story fills them.
- **Change from the design (Claude's call; Jeff reviews it with this plan):** the check runs in its own workflow, not as a job in `ci.yml`.
  - `ci.yml` runs on pull requests only, and status commits land on `develop` without one.
  - So the check also runs on pushes to `develop`.

## Contract (pinned — do not change)

- **Files:**
  - `.docs/tools/release-overview.mjs` (the script and module);
  - `.docs/tools/release-overview.test.mjs` (its tests);
  - `.github/workflows/plan.yml`.
- **CLI:** `node .docs/tools/release-overview.mjs [--check] [--root <dir>]`.
  - The root defaults to two folders above the script, which is the repo root.
  - Without `--check`, it rewrites each README whose generated block differs.
  - It prints each validation error as `<path relative to root>: <message>` on stderr and exits 1 if there are any.
  - With `--check`, it writes nothing, prints `out of date: <path>` for each README that would change, and exits 1 if any would change or validation fails.
  - It exits 0 otherwise.
- **Exports** (JSDoc types; tests use them):
  - `parseFrontMatter(text: string): { data: Record<string, string | string[]>, body: string } | null`. It returns `null` when the text doesn't start with `---` on its first line. A value of `[a, b]` is a list, an empty value is `''`, and a trailing ` # …` comment is dropped. `\r\n` is treated as `\n`.
  - `loadReleases(root: string): Release[]` reads `.docs/releases/*/`, where every subfolder is a release. Two things are not releases: the `next-id` file, and any folder without a `README.md`.
  - `validate(releases: Release[], opts: { nextId: string, backlogText: string | null }): string[]`.
  - `renderEpic(epic: Epic): string`, `renderInitiative(initiative: Initiative): string` and `renderRelease(release: Release): string` each return the text between the markers, not the markers themselves.
  - `replaceBlock(readme: string, inner: string): string` throws when the start or end marker is missing or appears twice.
  - `run(opts: { root: string, check: boolean }): { changed: string[], errors: string[] }`.
  - Types:
    - `Story = { id, status, repo, backlog: string[], pr, title, file, rel }`. `file` is the base name, and `rel` is the path from the release folder.
    - `Epic = { slug, title, order, readme, stories: Story[] }`.
    - `Initiative = { slug, title, order, readme, epics: Epic[] }`.
    - `Release = { version, readme, initiatives: Initiative[] }`.
    - `readme` is the README's path.
- **Titles:**
  - A story's title is the first `# ` heading after its front matter, with a leading `T-NNN: ` removed.
  - A README's title is its first `# ` heading, or the folder slug if it has none.
- **`order:`** is an optional integer in an initiative's or epic's README front matter. Sort by `order` (missing = last), then by slug.
- **Rendering:**
  - Ids sort numerically, so T-100 comes after T-099.
  - `done` counts stories with status `done`. `total` counts every story except `dropped`.
  - `|` in a title is written `\|`.
  - Links are relative to the README.
  - **Epic block:**
    ```
    (blank line)
    **{done} of {total} done**
    (blank line)
    | Story | Title | Status | Repo | PR |
    |---|---|---|---|---|
    | [T-052](T-052-release-overview-generator.md) | Build the release overview generator and its check | ready | server |  |
    (blank line)
    ```
    Dropped stories still get a row. An epic with no stories renders `\n_No stories yet._\n`.
  - **Initiative block:**
    ```
    (blank line)
    **{done} of {total} stories done**
    (blank line)
    | Epic | Done | Open |
    |---|---|---|
    | [Set up the release tracking tree](setup/README.md) | 0 | 6 |
    (blank line)
    ```
    An initiative with no epics renders `\n_No epics yet._\n`.
  - **Release block:**
    - It opens `\n**{done} of {total} stories done** across {n} initiatives.\n\n### Initiatives\n\n`.
    - Then each initiative is a line `- [Title](slug/README.md): {done} of {total} done`, with its epics beneath as `  - [Title](slug/epic/README.md): {done} of {total} done`.
    - Then come `### In progress`, `### In review` and `### Ready to start`. Each lists `- [T-NNN](slug/epic/file.md) Title (repo)`, followed by ` · {pr}` when `pr` is set, or `_None._` when it's empty.
    - Sections are separated by one blank line, and the block ends with `\n`.
- **Validation:** each rule yields one error string.
  - A required key is missing.
  - `status`, `repo` or `pr` has a value outside the allowed ones.
  - `id` isn't `T-` plus at least three digits.
  - The file name doesn't start with `{id}-`.
  - An id appears twice anywhere under `.docs/releases/`.
  - An id's number isn't below `next-id`'s.
  - A backlog id isn't `B` plus three digits.
  - A backlog id is in two stories.
  - A backlog id appears in `.docs/BACKLOG.md` as an item. An item line starts with `- **B105**`; this check is skipped when the file is absent.
  - A `T-*.md` file has no front matter.
  - A `T-*.md` file isn't exactly at `<release>/<initiative>/<epic>/`.
  - A README is missing its markers.

### Contract amendments (2026-12-22, pre-push review)

1. Front matter that would be dropped silently is a problem on its story or README: a non-blank line that isn't `key: value` (such as a YAML list item), a repeated key, and a value starting with `#` followed by a non-space (such as `pr: #12`).
2. An unreadable `T-*.md` file or README, a README that is a folder, and a broken symlink are validation errors (`cannot read … (<code>)`), never a crash.
3. The walk covers all of `.docs/releases/`, dot-folders and README-less folders included: a `T-*.md` there is misplaced. Symlinks are not followed, and a symlink named like a story or inside an epic is reported. A name like `t-058-x.md`, `T058-x.md` or `T-054-x.markdown` is reported. Other non-story files are ignored.
4. `run` writes nothing when validation fails. It still returns `changed` and the errors, and the CLI exits 1.
5. A missing `.docs/releases/` folder is an error.
6. `pr` is exactly `server#N`, `esp#N` or `server#N, esp#N`.
7. The CLI compares `import.meta.url` with the real path of `process.argv[1]`, so a symlinked script path still runs. A malformed `backlog: [B1` gives one error. `[` and `]` in epic and initiative titles are escaped as link text.

## Task

1. **Write the tests first** in `.docs/tools/release-overview.test.mjs`, using `node:test` and `node:assert/strict`. A helper `makeTree(files: Record<string, string>): string` writes a fixture repo under `fs.mkdtempSync(os.tmpdir())` and returns its root.

   | Test | Assertion |
   |---|---|
   | `parses scalar, list, empty and commented values` | `{ id: 'T-052', backlog: ['B105', 'B154'], pr: '', status: 'planned' }` from `id: T-052`, `backlog: [B105, B154]`, `pr:`, `status: planned   # comment`; `backlog: []` gives `[]` |
   | `parses CRLF like LF` | the same `data` from the `\r\n` version (review focus 2) |
   | `returns null without front matter` | `parseFrontMatter('# T-060: x')` is `null` |
   | `story title drops the id prefix` | `# T-052: Build it` becomes `Build it` |
   | `orders epics by order then slug` | `order: 1` on `b` sorts it before `a` |
   | One test per validation rule above, named for the rule | the returned errors include the file's path and the rule's message; a valid tree gives `[]` |
   | `a T file without front matter is an error, other files are ignored` | `notes.md` gives no error; `T-060-x.md` without front matter gives one (review focus 3) |
   | `epic counts leave out dropped stories and sort ids numerically` | `**1 of 2 done**`, with the T-099 row before T-100 |
   | `escapes pipes in titles` | `a \| b` (review focus 4) |
   | `renders empty epics and initiatives` | `_No stories yet._` and `_No epics yet._` (review focus 5) |
   | `run preserves text outside the markers byte for byte` | the text before and after the markers, including a missing trailing newline, is unchanged (review focus 1) |
   | `run is idempotent` | a second `run` returns `changed: []` |
   | `check reports stale READMEs and writes nothing` | `changed` lists the README, and its file bytes are unchanged |
   | `cli exits 1 on a stale tree and 0 after a run` | `spawnSync(process.execPath, [script, '--check', '--root', root])` gives status 1, then 0 after a run without `--check` |

2. **Run** `node --test .docs/tools/release-overview.test.mjs` and confirm every test fails, because the module doesn't exist yet.
3. **Implement** `.docs/tools/release-overview.mjs` to the Contract. Guard the CLI with `if (import.meta.url === pathToFileURL(process.argv[1]).href)`.
4. **Run** `node --test .docs/tools/release-overview.test.mjs` again: all pass.
5. **Run** `node .docs/tools/release-overview.mjs` on the real tree. It fills the six bootstrap READMEs' blocks, and `--check` then exits 0.
6. **Add `.github/workflows/plan.yml`:**
   - `name: Plan`;
   - triggered `on.pull_request.branches: [main, develop, release]` and `on.push.branches: [develop]`, each with `paths: ['.docs/**', '.github/workflows/plan.yml']`;
   - one job, `overview`, on `ubuntu-latest`:
     - `actions/checkout@v4`;
     - `actions/setup-node@v4` with `node-version: 22`;
     - `node --test .docs/tools/release-overview.test.mjs`;
     - `node .docs/tools/release-overview.mjs --check`.
7. **Add the front matter block** from design §2 to the top of `.docs/templates/task.md`, with the status comments. Add one comment line: a stub (`planned`) has a title, Context and its backlog items' text; `ready` needs every section above the Implementation checklist.
8. **Pre-commit** per CLAUDE.md. No sub-project's prettier or lint covers `.docs/tools/`, so run `node --check` on both `.mjs` files. Then run `superpowers:requesting-code-review` on the diff and commit.
9. **Before the PR:** run `/pr-review-toolkit:review-pr`, then open the PR with `--base develop`.

## Acceptance criteria

- [x] `node --test .docs/tools/release-overview.test.mjs` passes, with every test in the Task table present.
- [x] `node .docs/tools/release-overview.mjs --check` exits 0 on `develop` with this branch merged.
- [x] Mutation check: changing T-053's `status:` without regenerating makes `--check` exit 1 and name `.docs/releases/1.4/release-tracking/setup/README.md` and `.docs/releases/1.4/README.md`.
- [x] The `Plan` workflow runs and passes on the PR.
- [x] `.docs/templates/task.md` starts with the front matter block.

## Out of scope

- Populating the tree (T-054), `BACKLOG.md` (T-053) and the workflow docs (T-055).
- Any change to `ci.yml`'s jobs.
- Reading GitHub for PR state. `pr:` is written by hand.

## Verification

- `node --test .docs/tools/release-overview.test.mjs` is green.
- `node .docs/tools/release-overview.mjs --check; echo $?` prints `0`.
- The mutation in the acceptance criteria prints `out of date:` lines and `1`.
- `gh pr checks` shows `Plan / overview` passing.

## Implementation checklist

Written at close-out: the branch never added this section.

- [x] Tests first, then `.docs/tools/release-overview.mjs` to the Contract, the bootstrap READMEs filled, and `.github/workflows/plan.yml` (`84b1209a`).
- [x] The template's front matter block and its ready line (`84b1209a`, `37ac6aaa`).
- [x] Per-commit review fixes: empty keys are validated, folders named like stories are skipped, and the check is named `Plan / overview` (`75bc3b4b`).
- [x] Pre-push review fixes: the generator reports what it used to drop, writes nothing when validation fails, and has tests for each finding (`28f44a03`, `4966c173`). Contract amendments 1–7 (`37ac6aaa`).
- [x] PR #186 merged (2026-12-22). Verification on `develop`: 76 tests pass; `--check` exits 0; the T-053 mutation prints three `out of date:` lines (the release, initiative and epic READMEs) and exits 1; `Plan / overview` passed on the PR.
- [x] `PLAN.md` Log entry; status `done`; overviews regenerated with `develop`'s own generator.
