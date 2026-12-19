# QA: Copy a timeline event to other channels

Right-click an event on the scripter's timeline, pick "Copy to…" and tick
channels. Each one gets a copy at the same time (T-049). Only channels already
in the script and of the same type are listed. One the copy wouldn't fit on is
red and can't be ticked. Long press on touch is T-050,
held for 1.4.0.

## Preconditions

- Work on a **copy** of the dev database, never the real one:
  ```bash
  mkdir -p /tmp/astros-copy
  cp .data/database.sqlite3 /tmp/astros-copy/
  DB=/tmp/astros-copy/database.sqlite3
  ```
- Run the **built** API on the copy:
  `cd astros_api && npm run build && DATABASE_PATH=/tmp/astros-copy npm run start`.
  Case 9 needs the bench; the rest don't, and a serial port error in the log is
  fine for them.
- Vue app running: `cd astros_vue && npm run dev`. Browser at
  `http://localhost:5173`, signed in.
- Two ESP GPIO channels of Body enabled on the Modules page, named
  `Dome Lights` and `Body Lights`.
- A saved script, `T-049 copy QA`, with these lanes in this order:

  | Lane | Kind | Events |
  | --- | --- | --- |
  | Right Pan | servo | a point at 3 s; a random span, 6–10 s |
  | Right Tilt | servo | none |
  | Left Tilt | servo | none |
  | left Pan | servo | a point at 3 s; a random span, 8–12 s |
  | CH 1 Relay | Maestro digital | none |
  | Dome Lights | ESP GPIO | a High point at 3 s; a random span, 6–10 s |
  | Body Lights | ESP GPIO | a random span, 2–4 s |

- Each case starts from the saved script: reload the page without saving, and
  agree when the browser asks about unsaved changes (T-051). Only cases 4 and 9
  save; do them last, or restore the script afterwards.

## Copying

### 1. A point goes to two channels, and a taken time is blocked

1. Right-click the point at 3 s on Right Pan.
2. **Pass:** a small menu opens at the pointer with one item, "Copy to…". The browser's own menu doesn't show, and no editor opens.
3. Pick "Copy to…".
4. **Pass:** the dialog is headed "Copy the event at 3 s on Right Pan". It lists Right Tilt, Left Tilt and left Pan, in the timeline's order, each with its location. Right Pan itself and the GPIO lanes aren't there.
5. **Pass:** left Pan is red, with "There’s already an event at 3 s" under it. Clicking it ticks nothing. Copy is greyed out.
6. Tick Right Tilt and Left Tilt, and press Copy.
7. **Pass:** the dialog closes, a message says "Copied to 2 channels.", and both lanes show a point at 3 s.
8. Click the copy on Right Tilt.
9. **Pass:** its editor shows the same position, speed and acceleration as the one on Right Pan.

### 2. A span is judged by its whole length

1. Right-click the span on Right Pan and pick "Copy to…".
2. **Pass:** the heading is "Copy the span at 6–10 s on Right Pan". left Pan is red: "Overlaps a span, 8–12 s". Right Tilt and Left Tilt can be ticked.
3. Copy it to both.
4. **Pass:** both lanes show a bar from 6 s to 10 s with the same text as the original.

### 3. ESP GPIO and Maestro digital lanes copy to each other

1. Right-click the point at 3 s on Dome Lights and pick "Copy to…".
2. **Pass:** only CH 1 Relay and Body Lights are listed. Body Lights is red: "Overlaps a span, 2–4 s".
3. Copy it to CH 1 Relay, then click the copy there.
4. **Pass:** its editor says High, as the original does.
5. Close the editor. Right-click the span on Dome Lights and copy it to CH 1 Relay and Body Lights.
6. **Pass:** both lanes show a bar from 6 s to 10 s.

### 4. A copy can be moved, and survives a save

1. Copy Right Pan's point to Left Tilt. Drag the copy to the left, about half a second.
2. Press Save, then reload the page.
3. **Pass:** the copy is where you dropped it, and Right Pan's point is still at 3 s.
4. `sqlite3 $DB "SELECT c.label_channel_name, e.time, e.end_time, e.data FROM script_events e JOIN script_channels c ON c.id = e.script_channel_id JOIN scripts s ON s.id = e.script_id WHERE s.name = 'T-049 copy QA' ORDER BY 1, 2"`
5. **Pass:** the copy's `channel` is Left Tilt's own (3), not Right Pan's (1).

### 5. Nothing to copy to

1. Add a channel that is the only one of its type in the script (an audio or UART module, if one is set up), and add an event to it.
2. Right-click that event and pick "Copy to…".
3. **Pass:** the dialog says "There’s no other channel of this type in the script." and Copy is greyed out.

## The menu and the mouse

### 6. Opening and closing the menu

1. Right-click a point, a bar's middle and a bar's end handle in turn, pressing Esc after each.
2. **Pass:** the menu opens each time, and Esc closes it.
3. Open it again and click an empty part of a lane.
4. **Pass:** the menu closes and nothing else happens. A second click there opens the new-event dialog as usual. Close it. (A press on another event that turns into a drag still moves that event.)
5. Open it again and turn the mouse wheel over the timeline.
6. **Pass:** the menu closes.
7. Right-click an empty lane, the time ruler, a channel's name, **Add Channel**, and the + and − zoom buttons.
8. **Pass:** nothing opens, the browser's menu included, and the zoom doesn't change.
9. Drag left Pan's span to the right until it is at the window's right edge, and right-click it there.
10. **Pass:** the whole menu is inside the window.

### 7. Only the left button moves or opens an event

1. Press the right button on Right Pan's point, move the mouse sideways, and let go.
2. **Pass:** the point doesn't move or follow the mouse, and no editor opens. The menu may open; close it with Esc.
3. Press the middle button on the same point and drag to the left.
4. **Pass:** the timeline pans, and the point keeps its time.
5. Drag the point with the left button, then click it.
6. **Pass:** it moves, and the click opens its editor, as before.
7. On a Mac, if one is at hand: Ctrl-click the point, then move the mouse. Close the menu, and Ctrl-click an empty part of a lane.
8. **Pass:** the menu opens on the point, which stays put. On the empty lane nothing opens.

### 8. Overlapping events, and the keyboard

1. Drag Right Pan's point to the right until it overlaps the start of the span. Right-click where they overlap, below the ▲▼ control, and pick "Copy to…".
2. **Pass:** the heading names the one drawn on top.
3. Press Esc. Right-click the span, clear of the point, pick "Copy to…" and press Tab a few times.
4. **Pass:** the focus goes through Right Tilt, Left Tilt and Cancel, skips left Pan (red), and never reaches the page behind.
5. Tick a channel with Space, then press Esc.
6. **Pass:** the dialog closes and nothing was copied.

## Bench

### 9. Copies run with the original

1. With the bench connected, copy Right Pan's point and span to Right Tilt. Save.
2. Upload the script to the controllers, and run it from the Scripts page.
3. **Pass:** Right Pan and Right Tilt move together at 3 s. From 6 s to 10 s both move at random, each in its own pattern.

## Covered by unit tests

- The copy rule (`spanRules.spec.ts`): a point on a span's start, inside it and on its end; spans over points and spans, and touching; two points at the same stored time, and 0.1 s apart; the earliest of several.
- The store (`scripter.copy.spec.ts`): the channels listed, and left out when they need repair; every refusal leaves the script unchanged; new ids; the original untouched; every channel type, and GPIO ↔ Maestro digital for points and spans; the copies are the store's own objects; an event whose dialog left its time blank counts as 0 s, as it is drawn and saved.
- The dialog, the menu and the view (`AstrosCopyEventModal.spec.ts`, `AstrosScriptEventMenu.spec.ts`, `ScripterView.copy.spec.ts`): every reason text, the click that closes the menu, and the error message for a refusal. If the timeline can't draw a copy, every copy is taken out of the script again.
- The timeline (`AstrosPixiView.spec.ts`): a right-click or a Ctrl-click on a lane, a zoom button or Add Channel does nothing.
- The boxes (`useEventBoxes.spec.ts`): the left button only, and a press the menu takes (a Mac's Ctrl-click) never moves or opens the event.
- The timeline's right-click handling (`AstrosPixiView.spec.ts`), with a stand-in for Pixi's hit test: the browser's menu never shows, and the event hit is the one reported. Which box is on top, and the handles, are by hand (cases 6 and 8).
