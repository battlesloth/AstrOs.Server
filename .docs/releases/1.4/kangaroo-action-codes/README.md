---
order: 4
---
# Kangaroo action codes

The server and Vue number Kangaroo actions differently from the firmware, so every Kangaroo action in a script or a Test runs as another one. Jeff (2026-12-02): make them match, even if that takes a database migration.

From `PLAN.md` § 1.4.0, moved here (T-054):

- **Kangaroo actions match the firmware's codes** (Jeff, 2026-12-02: "fix it so they match, even if that means a database migration"; nobody in the wild uses a Kangaroo, and Jeff bench-tests on his own). From the T-026 pre-push review:
  - Today the server and Vue `KangarooAction` is `none=0, start=1, home=2, speed=3, position=4, positionIncremental=5`, and the firmware's (AstrOs.ESP `AnimationCommon.hpp`) is `START=0, HOME=1, SPEED=2, POSITION=3, SPEED_INCREMENTAL=4, POSITION_INCREMENTAL=5`. `kangarooAsString` sends the server's number unchanged, so Start runs as home, Home as speed, Speed as position and Position as speed-incremental, in scripts and in `convertCommand` (the scripter's channel Test). Each repo's tests pin its own side.
  - The fix: the server and Vue take the firmware's numbers (they are the wire codes, never renumbered), a migration rewrites stored Kangaroo events' `ch1Action` / `ch2Action`, and protocol § C gets the action table in both repos. Open for the seam session: what `none` becomes, since 0 is the firmware's START.
  - Folded in: a Kangaroo event with both actions `none` (`kangarooAsString` returns `''`, dropping the event and its delay, so every later event on that controller fires early; the modal's defaults create one), and a blank speed or position (`v-model.number` stores `""`, `?? 0` doesn't replace it, and the firmware's `std::stoi("")` in `SerialCommand.cpp` aborts and reboots the controller when the command is due).
  - Proposals for the seam session, not decided: both `none` sends a placeholder that keeps the delay, and the modal won't save one; a blank field the action needs refuses the upload as `SCRIPT_EVENT_INVALID`; a field the action doesn't use is sent as 0, since the firmware parses all four; a blank speed on Position is left out (`p<pos>`, the Kangaroo's own default).
  - Bench: Jeff's Kangaroo; a USB-serial adapter on its UART shows the text the ESP sends (`1,start`, `1,home`, `1,s500`, `1,p1000 s200`).

For the seam session: what `none` becomes, since 0 is the firmware's START, and the proposals in the list above.

<!-- overview:start -->
**0 of 2 stories done**

| Epic | Done | Open |
|---|---|---|
| [Match the firmware's action codes](action-codes/README.md) | 0 | 2 |
<!-- overview:end -->
