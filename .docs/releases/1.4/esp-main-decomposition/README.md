---
order: 9
---
# AstrOs.ESP main.cpp decomposition

Goal (Jeff, 2026-10-30): `main.cpp` keeps `app_main`, `init` and one-line touchpoints; the logic moves into domain libs. It is in 1.4 (Jeff, 2026-12-20).

Moved from AstrOs.ESP's `PLAN.md` § "main.cpp decomposition" (T-054):

- Recipe: AstrOs.ESP's `CLAUDE.md`, "Extracting a domain from main.cpp".
- Pilot: `lib/RandomEffectsController` (ESP T-009, ESP PR #65).
- Each domain is its own story with no behavior change, verified by a diff of the moved bodies with the renames mapped back, both board builds, and the domain's QA cases.
- The stories are the plan's candidates, largest first (line counts as of 2026-10-30, `main.cpp` at 2361 lines). Each stub holds its candidate's line.

For the seam session:

- Interface messages (~500 lines) may split into more than one story.
- Where script dispatch and the ESP-NOW glue land: the plan says they likely join `AnimationController` and `AstrOsEspNow`.
- The order of the extractions, and whether any of them waits for safety-and-reliability's firmware fixes in the same code.

<!-- overview:start -->
**0 of 7 stories done**

| Epic | Done | Open |
|---|---|---|
| [Extract the domains from main.cpp](extract-domains/README.md) | 0 | 7 |
<!-- overview:end -->
