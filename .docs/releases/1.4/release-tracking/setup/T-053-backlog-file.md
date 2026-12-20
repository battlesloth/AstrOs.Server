---
id: T-053
status: ready
repo: both
backlog: []
pr:
---
# T-053: Move both repos' backlogs into .docs/BACKLOG.md

## Context

- Design §5: one backlog file for both repos, grouped by area, with permanent B-ids. It replaces `PLAN.md`'s 628-line Backlog and the ESP `PLAN.md`'s Backlog.
- The server items were triaged on 2026-12-20. Jeff said to build from that triage as it stands.
- The ESP items were never triaged. This story triages them with the same rubric, with no review pass.
- Inputs: `.docs/specs/release-tracking-inputs/`, which holds `triage.txt`, `initiatives.txt`, `parse_backlog.py` and `gen.py`.
- **B226 has been checked.** `initializeDatabase` stops on `MIGRATION_INTERRUPTED` (`astros_api/src/dal/database.ts:266`) before `createBackup` runs (`:361`), so T-016 fixed it and its Close stands.

## Contract (pinned — do not change)

- **File:** `.docs/BACKLOG.md`.
  - It opens with `# Backlog` and a two-line intro: what goes here; 1.4 work lives in `.docs/releases/1.4/`; new findings take the next B-id, recorded at the end of the intro as `Next id: B###`.
  - Then one `## <area name>` section per area, using `gen.py`'s `CATS` names and order, with sections left out when empty.
- **Item format:**
  ```
  - **B105** · P1 · <the item's first line, as in PLAN.md, starting with its own bold title when it has one>
    - From <origin group, e.g. "T-027 QA walk (2026-12-07)">
    - <the item's sub-bullets, unchanged>
  ```
  Within an area, items are ordered P1, P2, P3, then by id.
- **B-ids:**
  - Server items keep the triage's ids (B001–B345 in `PLAN.md` order; the four "Open local branches" entries are B342–B345, which are not items).
  - ESP items take B346 onwards, in ESP `PLAN.md` Backlog order.
  - Struck-through items get no id and aren't carried over.
- **A merged duplicate (Close, "Merged into"/"Duplicate of")** doesn't appear as an item. Its survivor gains a sub-bullet `- Also logged as B109, B189, …`, plus a sub-bullet for each fact only the duplicate held, written by hand.
- **Closed without merging:**
  - B082 (moot)
  - B086 (accepted at review)
  - B185 (no demand)
  - B226 (fixed by T-016)
  - any ESP item the triage closes this way
  
  None appear. The `PLAN.md` Log entry for this story names each one with its reason.

## Task

1. **Parse the ESP backlog.**
   - Extend `parse_backlog.py` with `--start <n>` (the first B-number) and `--group <text>` (the origin for items without a "From" line). The default behaviour doesn't change.
   - Run it on `../AstrOs.ESP/PLAN.md` with `--start 346 --group "AstrOs.ESP backlog"`.
   - The free-standing "Cross-repo: measured 2026-09-07 …" paragraph belongs to the item about the master holding each command for 1 s. Attach it there by hand.
2. **Triage each ESP item.**
   - Append a line per item to `triage.txt`, in its existing format, with area `ESP`.
   - Priority follows the rubric on the triage page (P1: the droid can do the wrong thing, work is lost, a real deployment breaks, or a failure hides from the logs).
   - A cross-repo duplicate is `Close` with `Merged into B###`; for example, the `protocol.md` drift item merges into B219.
   - Tag the items that join 1.4 in `initiatives.txt` (new keys: `SAFE` for safety-and-reliability, `ESPMAIN` for esp-main-decomposition). T-054 places them using design §6, where §6 wins over `initiatives.txt`.
3. **Write `make_backlog.py`** in the inputs folder. Arguments: `<PLAN.md> <ESP PLAN.md> <triage.txt> <out BACKLOG.md>`. It writes the file to the Contract, including every "Also logged as" line.
   - Assert that it **covers** every open item: each B-id in `triage.txt` is either an item in the output, or a `Close` line.
   - Assert that the **counts match:** items in the output = open items − Close lines.
4. **Do the hand pass** on each survivor with merged duplicates: add any fact only a duplicate held. Example: B058's count of 86 sites, against B189's 89 and B234's note on the template-message sites.
5. **In `PLAN.md`,** replace the `## Backlog (unscheduled candidates)` section's items with one line: `Moved to .docs/BACKLOG.md (T-053).` Keep the "Open local branches" list where it is, under a `### Open local branches` heading; T-054 moves it.
6. **In AstrOs.ESP's `PLAN.md`,** replace the Backlog section's items with `Moved to ../AstrOs.Server/.docs/BACKLOG.md, area "AstrOs.ESP (firmware repo)" (AstrOs.Server T-053).`
   - Doc-only, so it commits to ESP `develop`.
   - Leave the main.cpp decomposition section; T-054 and T-057 handle it.
7. **Append a `PLAN.md` Log entry** for T-053. It names the items closed without merging, each with its reason, and gives the counts: server items carried over, ESP items carried over, merged, closed.
8. **Flip this story** to `done` and run the generator (`node .docs/tools/release-overview.mjs`). Commit doc-only to server `develop`.

## Acceptance criteria

- [ ] `make_backlog.py`'s coverage and count asserts pass.
- [ ] `grep -c '^- \*\*B[0-9]\{3\}\*\*' .docs/BACKLOG.md` equals the count the script reports.
- [ ] No struck-through item, no merged duplicate and no closed item appears as an item.
- [ ] Both `PLAN.md` Backlog sections point at `.docs/BACKLOG.md`.
- [ ] The Log entry names every item closed without merging.
- [ ] `node .docs/tools/release-overview.mjs --check` exits 0.

## Out of scope

- Moving items into stories (T-054).
- Rewording items, beyond the hand pass on merged facts.
- Changing any priority Jeff's triage set.

## Verification

- `python3 -I .docs/specs/release-tracking-inputs/make_backlog.py PLAN.md ../AstrOs.ESP/PLAN.md .docs/specs/release-tracking-inputs/triage.txt .docs/BACKLOG.md` prints its counts and exits 0.
- Spot-check that B105, B058 (with its "Also logged as" line) and the first ESP item each read correctly in `BACKLOG.md`.

## Implementation checklist

<!-- Added when work starts. -->
