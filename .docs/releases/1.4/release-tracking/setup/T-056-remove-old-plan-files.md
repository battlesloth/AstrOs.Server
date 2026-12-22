---
id: T-056
status: in-progress
repo: server
backlog: []
pr:
---
# T-056: Remove the old plan, task and spec files and every link to them

<!-- Branch: feature/T-056-remove-old-plan-files. PR title: "T-056: Remove the old plan, task and spec files and every link to them". -->

## Context

- Design §7. Jeff (2026-12-20) chose deletion over archive folders: git history keeps the files, and leaving about 2.6 MB of superseded plans and contracts in every search confuses agents.
- T-053 and T-054 have consumed the triage inputs, and T-055 has written the "Finding removed history" recipe, so nothing still needs these files.
- Source comments change, so this isn't doc-only. It needs a branch, a PR and the pre-push review.

## Contract (pinned — do not change)

- **Deleted:**
  - `.docs/tasks/` (only `completed/` is left after T-054);
  - `.docs/plans/`;
  - `.docs/completed_plans/`;
  - `.docs/specs/` (the release-tracking design and its inputs included);
  - `.docs/code_review/`.
- **Kept:** `.docs/qa/`, `.docs/protocol.md`, `.docs/agentic-workflow.md`, `.docs/templates/`, `.docs/releases/`, `.docs/tools/` and `.docs/BACKLOG.md`.
- **Comment rewrites:** each source comment that cites a deleted path is rewritten to state the rule it was pointing at, in one or two lines, with no path. A `T-NNN` mention may stay. No code changes. The sites:
  - `astros_vue/src/utils/spanRules.ts:6`
  - `astros_vue/src/utils/spanSummary.ts:5`
  - `astros_vue/src/utils/spanBarLayout.ts:2`
  - `astros_vue/src/pixiComponents/pixiSpanEvent.ts:26`
  - `astros_vue/src/composables/useRandomSpanForm.ts:25`
  - `astros_vue/src/types/firmware.ts:176`
  - `astros_vue/src/stores/__tests__/firmware.spec.ts:1898`
  - `astros_api/src/dal/migrations/m011_random_span_speed_range.ts:9`
  - `astros_api/src/dal/migrations/m012_script_channel_labels.ts:9`
  - `astros_api/src/dal/migrations/migration_6.ts:21`
  - `astros_api/src/models/scripts/script_channel_label.ts:5`
  - `astros_api/src/models/scripts/script_channel_state.ts:4`
  - Recheck the line numbers with the grep in step 1.
- **Doc references** in `.docs/qa/*.md` and `.docs/protocol.md`: drop the link, or replace it with the `T-NNN` that built the feature.
- **The release-tracking initiative README** keeps its pointer to the deleted design through the recipe, as written.

### Contract amendments (2026-12-22, pre-push review)

1. Step 1's grep may also print R6's allowed hits: the release-tracking epic files, the `agentic-workflow.md` recipe lines, `PLAN.md` Log entries from T-053 on, and `.docs/templates/task.md:3` until PR #186 merges.
2. "No non-comment line in any `.ts`" allows one test title: `AstrosPlaylistRow.spec.ts:36`, which now names `.docs/BACKLOG.md`.
3. The acceptance scope widens to the name-cited references (spec §, FMI §, "PLAN.md Backlog") that the pre-push reviews found, in source comments, QA plans and `ci.yml`.

## Task

1. Run `grep -rnE "\.docs/(tasks|plans|completed_plans|specs|code_review)" --include=*.ts --include=*.vue --include=*.md --include=*.mjs --include=*.yml . | grep -v node_modules` and save the list.
2. Delete the five folders with `git rm -r`.
3. Rewrite each comment site, reading the deleted file from the parent commit (`git show HEAD~1:<path>`) to state its rule correctly.
4. Fix the QA plan and `protocol.md` references.
5. Re-run step 1's grep. Only the release-tracking README's recipe line may remain.
6. **Pre-commit per CLAUDE.md**, in each sub-project touched:
   - API: `npm run prettier:write && npm run lint:fix`, then `npm run build` and `npx vitest run`.
   - Vue: `npm run format && npm run lint`, then `npm run build` and `npx vitest run`.
   - Smoke test: `npm run typecheck`.
   - Then `superpowers:requesting-code-review` and commit.
7. Run `/pr-review-toolkit:review-pr`, then open the PR with `--base develop`. Status flips to `in-review` with `pr:` set, on `develop`.

## Acceptance criteria

- [ ] Step 1's grep prints only the release-tracking README's recipe line.
- [ ] The recipe works on a deleted spec:
  ```
  sha=$(git log --diff-filter=D --format=%h -1 -- .docs/specs/20261022-0748-random-span-events-design.md)
  git show $sha^:.docs/specs/20261022-0748-random-span-events-design.md | head -1
  ```
  prints the spec's title.
- [ ] API, Vue and smoke-test gates are green, and CI passes on the PR.
- [ ] No non-comment line changes in any `.ts` or `.vue` file: `git diff develop -- '*.ts' '*.vue'` shows comment lines only.

## Out of scope

- AstrOs.ESP (T-057).
- Rewording the `T-NNN` mentions in comments. PR titles resolve them.
- Any code change a rewritten comment brings to mind. Note it in `.docs/BACKLOG.md` instead.

## Verification

- The acceptance grep and the recipe check above.
- `gh pr checks` is green.

## Implementation checklist

<!-- Added when work starts. -->
