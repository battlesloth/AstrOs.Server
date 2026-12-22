# QA: First command after a cold start

The first script or playlist after a full power cycle must play (T-048).

**Preconditions:** the real droid: server on the Raspberry Pi, master on the
Pi's UART (`/dev/ttyAMA0`), every controller registered and one short script
uploaded. The fault has never been seen on the USB-connected bench, so a pass
there shows nothing.

## Test cases

1. **First script after a full power cycle.**
   1. Turn the droid fully off, the Pi included. Wait 10 seconds, then turn it on.
   2. Open the AstrOs page and wait until every controller shows UP. Don't sync,
      upload or run anything.
   3. Run the script. Expected: it plays the first time.
   4. Run it again. Expected: it plays again.
   5. Repeat steps 1–3 twice more. Expected: the first run plays each time.
2. **First playlist after a full power cycle.** As case 1, with a playlist in
   step 3. Expected: it starts with its first script.
3. **The log.** On the Pi:

   ```
   grep -ahE 'Starting up serial|dispatching script|RUN_SCRIPT_NAK|Timeout for message|Serial port (error|closed)|Error sending serial|Invalid message' /home/astros/.config/astrosserver/logs/* | tail -40
   ```

   Wait at least 5 seconds after the last run before running it. Expected: no
   `Timeout for message` of type 11 (a script run) and no `RUN_SCRIPT_NAK` after
   the `dispatching script` lines of cases 1 and 2. A timeout line looks like
   this in the file:

   ```
   "msg":"Timeout for message: {\"controllerStatus\":{\"00:00:00:00:00:00\":false},\"id\":\"6e4c…\",\"type\":11,\"metaData\":\"s1790243cbd\"}"
   ```

## If the first run still doesn't play

Keep the output of case 3 and look at what follows that run's
`dispatching script`. In a type 11 timeout line, `controllerStatus` lists each
controller's address with `true` (answered) or `false` (silent):

- No `dispatching script`: the server never sent the run.
- `Serial port error`, `Serial port closed` or `Error sending serial message`:
  the server couldn't write to the port.
- Every controller is `false`: the master (`00:00:00:00:00:00`) most likely never
  read the message, since it passes it on to the others.
- Some are `true`: the master read it, and the fault is at or on the way to the
  ones that are `false`.
- `RUN_SCRIPT_NAK`: that controller refused the run (it counts as answered).
- `controllerStatus` is `{}`: no controller is assigned to a location.
- None of these: every controller accepted the run, and the fault is in playing
  it.

Read only type 11 lines this way. A channel's Test in the scripter (type 15)
always logs a timeout with its controller `false`, even when it worked
(a `.docs/BACKLOG.md` item, "Direct commands: false timeout ERROR").

## Negative / edge

- **Script Test and the Test buttons** still work, the first time and repeatedly.
- **A firmware update** right after a power cycle completes as usual.
- **A controller other than the master switched off.** Run a script. Expected:
  the others play it, and the type 11 timeout line shows `false` for the one that
  is off.
