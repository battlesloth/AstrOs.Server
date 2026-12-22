---
id: T-058
status: planned
repo: server
backlog: [B105]
pr:
---
# T-058: Reopen the serial port when the device comes back

## Context

A USB hub drop leaves the API deaf until it restarts: it marks every controller down but never opens the port again, even when the adapter comes back a second later as the same device. It has broken two QA walks. Reopening has to drop what queued while the port was closed, or old script runs play all at once.

### B105

- **B105** · P1 · **The API never reopens a closed serial port.** `api_server.ts`'s `close` and `error` handlers log `Serial port closed` and mark every controller down (`handleSerialLinkLost`), so the UI shows the modules disconnected. But nothing opens the port again when the device comes back, so the API stays deaf until it restarts. On the bench, a USB hub drop (kernel `usb 3-5: clear tt … error -71`) re-enumerated the FTDI adapter as the same `ttyUSB0` a second later. It has broken two QA walks (T-025, T-027). Fix: reopen with a backoff once the path exists again, then re-poll the controllers. Start a new `LineResync` with the new port (T-048), and drop what was queued while it was closed: serialport sends it all at once on reopening, so old script runs would play.
  - From T-027 QA walk (2026-12-07)

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
