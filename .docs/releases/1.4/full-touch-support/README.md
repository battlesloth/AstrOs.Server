---
order: 5
---
# Full touch support

The app should work with a finger on a phone, a tablet or a touchscreen, starting with the scripter, which has no touch handling of its own.

From `PLAN.md` § 1.4.0, moved here (T-054):

- **Full touch support** (Jeff, 2026-12-19: a target for 1.4). Needs a seam session, starting with a try on a real touchscreen: the scripter has no touch handling of its own, and no check on one is recorded. Known gaps, from reading the code:
  - The timeline pans only with the middle mouse button. On touch that leaves the scrollbars, and there's no pinch zoom, only the zoom buttons.
  - The ▲▼ control over stacked events shows on hover, so a finger may not be able to reach a covered event.
  - A bar's resize handles are 8 px wide, which is small for a finger.
  - For the seam session: whether this covers only the scripter or every desktop page, and which devices and browsers to support.

T-050 (open the event menu with a long press) was written on 2026-12-19 and is held for this seam session: read it again there, since the other gestures may change its Contract. It is in scripter-touch.

<!-- overview:start -->
**0 of 10 stories done**

| Epic | Done | Open |
|---|---|---|
| [Touch in the scripter](scripter-touch/README.md) | 0 | 6 |
| [Pages on touch screens](pages-on-touch-screens/README.md) | 0 | 4 |
<!-- overview:end -->
