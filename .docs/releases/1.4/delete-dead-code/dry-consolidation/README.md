---
order: 4
---
# One rule, one home

Rules that Vue and the API (or two places in one project) each copy by hand drift apart silently: change one side and its tests, and every test stays green while the other side disagrees. Give each rule one home, and search for the duplication nobody has logged yet.

Open question for this epic's seam session: where rules shared by Vue and the API live. Either a shared module both projects import, or two copies pinned by agreement tests (one table of cases that both suites run). That is an architectural choice, so no stub here makes it.

Order: after named-constructor-fields, since both rewrite the same model files, and after known-dead-code, so nothing dead gets consolidated.

<!-- overview:start -->
**0 of 8 done**

| Story | Title | Status | Repo | PR |
|---|---|---|---|---|
| [T-136](T-136-share-span-rules.md) | Share the span rules between Vue and the API | planned | server |  |
| [T-137](T-137-share-release-time-rules.md) | Share the release-time refusal rules between Vue and the API | planned | server |  |
| [T-138](T-138-one-digital-high-threshold.md) | Use one High threshold for a Maestro digital point | planned | server |  |
| [T-139](T-139-one-downgrade-check.md) | Work out a firmware downgrade in one place | planned | server |  |
| [T-140](T-140-playlist-type-traits.md) | Give playlist types one traits table | planned | server |  |
| [T-141](T-141-read-only-reason-codes.md) | Keep one runtime list of read-only reason codes | planned | server |  |
| [T-142](T-142-channel-type-dispatch-tables.md) | Make the two channel-type dispatch tables agree | planned | server |  |
| [T-143](T-143-duplicate-code-search.md) | Search the three projects for duplicated code | planned | server |  |
<!-- overview:end -->
