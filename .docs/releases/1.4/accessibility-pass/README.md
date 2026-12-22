---
order: 6
---
# Full accessibility pass

Every page should work from the keyboard and with a screen reader, as the a11y rules in `CLAUDE.md` ask. Jeff (2026-12-14): every accessibility issue waits for this pass, not for a release. The stories so far come from the 1.3.0 regressions and reviews.

Scope: the Vue app, every page.

For the seam session:

- Whether to audit every page against the rules, with a story per page, beyond the items found so far.
- Which screen readers and browsers to test with.
- Whether an automated check (axe, say) joins the Vue tests or CI, so new pages don't regress.

<!-- overview:start -->
**0 of 7 stories done**

| Epic | Done | Open |
|---|---|---|
| [App shell](app-shell/README.md) | 0 | 2 |
| [Keyboard](keyboard/README.md) | 0 | 2 |
| [Dialogs and notices](dialogs-and-notices/README.md) | 0 | 2 |
| [Contrast](contrast/README.md) | 0 | 1 |
<!-- overview:end -->
