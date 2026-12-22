---
order: 7
---
# Named constructor fields

Long lists of positional parameters let a swap compile: `MaestroChannel` takes 11, and swapping `minPos` and `maxPos` type-checks and only shows up on hardware. Every new field also breaks callers in three projects. Jeff (2026-11-26): a refactor, across the app, to named fields where it makes sense. It changes no behaviour.

Scope: T-018 is written and ready, for the nine control-module model classes in the API. The other stories are smaller type fixes of the same kind, in the API and in Vue.

For the seam session:

- Which other constructors and functions with adjacent same-type parameters qualify. T-018's survey covered the control-module classes.
- Order: delete-dead-code's consolidation rewrites some of the same model files, so it comes after this initiative.

<!-- overview:start -->
**0 of 3 stories done**

| Epic | Done | Open |
|---|---|---|
| [Control-module models](control-module-models/README.md) | 0 | 2 |
| [Vue helpers](vue-helpers/README.md) | 0 | 1 |
<!-- overview:end -->
