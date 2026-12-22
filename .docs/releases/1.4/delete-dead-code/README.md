---
order: 8
---
# Delete dead code and consolidate duplication

Delete the code nothing uses, and give each rule that is copied by hand (between Vue and the API, or within one of them) a single home. Jeff added the DRY review to this initiative (2026-12-20).

Order:

- known-dead-code first. T-019 waits for T-018 (named-constructor-fields).
- dry-consolidation after named-constructor-fields, since both rewrite the same model files, and after known-dead-code, so nothing dead gets consolidated.
- stale-branches and dead-code-sweep can run at any time.

For the seam sessions:

- The tools for the dead-code sweep (unused exports, files and dependencies) and for the duplicate search (a copy-paste detector such as jscpd).
- Where rules shared by Vue and the API live: a shared module both import, or two copies pinned by agreement tests. That is dry-consolidation's open question.

<!-- overview:start -->
**0 of 17 stories done**

| Epic | Done | Open |
|---|---|---|
| [Known dead code](known-dead-code/README.md) | 0 | 7 |
| [Stale branches](stale-branches/README.md) | 0 | 1 |
| [Dead code sweep](dead-code-sweep/README.md) | 0 | 1 |
| [One rule, one home](dry-consolidation/README.md) | 0 | 8 |
<!-- overview:end -->
