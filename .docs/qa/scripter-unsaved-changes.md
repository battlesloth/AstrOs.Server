# Scripter: unsaved changes

The badge, the warnings on leaving, and an edit made while a save runs (T-051).

## Preconditions

- Signed in, in Chrome, Edge or Firefox on a computer. The browser words its own reload and close-tab warning, and some don't show one at all until you have clicked on the page.
- A script with at least one event on the timeline, on a copy of the database: cases 1, 3, 4, 5 and 6 save over it. No boards are needed.

## Test cases

### 1. The badge follows the changes

1. Open the script.
2. **Pass:** there is no badge beside Save.
3. Drag an event to another time.
4. **Pass:** a pale orange "Unsaved changes" badge shows beside Save, and the timeline doesn't jump.
5. Press Save.
6. **Pass:** "Script saved successfully." shows, and the badge goes.
7. Add a letter to the script's name, then delete it.
8. **Pass:** the badge shows, then goes.

### 2. Leaving with unsaved changes

1. Drag an event, and don't save.
2. Reload the page.
3. **Pass:** the browser asks whether to leave or reload. Cancel it: the page stays, with the event where you dragged it.
4. Close the tab.
5. **Pass:** the browser asks again. Cancel it.
6. Open **Scripts** from the menu.
7. **Pass:** "You have unsaved changes. Discard them?" shows, and the browser's own question doesn't. Press OK.
8. On the Scripts page, reload.
9. **Pass:** nothing asks.

### 3. Leaving with nothing unsaved

1. Open the script and reload it.
2. **Pass:** nothing asks.
3. Drag an event, press Save, wait for "Script saved successfully.", and reload.
4. **Pass:** nothing asks, and the event is where you dragged it.

### 4. An edit made while a save runs

1. In Chrome or Edge, open the developer tools (F12), and on the Network tab set the throttling to **3G** (**Slow 3G** in older versions).
2. Drag an event and press Save. Before "Script saved successfully." shows, drag the event somewhere else.
3. **Pass:** after the message, the "Unsaved changes" badge is still there.
4. Press Save, wait for the message, and set the throttling back to none.
5. **Pass:** the badge is gone. Reload: nothing asks, and the event is where the second drag left it.

### 5. A save that fails

1. On the Network tab, set the throttling to **Offline**.
2. Drag an event and press Save.
3. **Pass:** an error shows, and the badge stays after you close it.
4. Set the throttling back to none and press Save.
5. **Pass:** the badge goes.

### 6. A narrow window

1. Close the developer tools. With an unsaved change on the script, make the window steadily narrower.
2. **Pass:** below 1024 px wide the header goes to two rows: the description under the name, and the badge centered under Save and Test. The whole name shows.
3. Press Save, then drag an event.
4. **Pass:** the badge goes and comes back, and the timeline doesn't jump.
5. Make the window wide again.
6. **Pass:** the header is one row, and the timeline fills the window.

### 7. Opening another script after discarding changes

1. Change a script's name, don't save, open **Scripts** from the menu and press OK.
2. Create a new script.
3. **Pass:** it opens as "New Script", with no badge, and the name you discarded never shows.
4. Change its name. **Pass:** the badge shows.
5. Open **Scripts**, press OK, and open the first script again.
6. **Pass:** it has its old name, and no badge.

## Covered by unit tests

- The store (`scripter.save.spec.ts`): what is unsaved after a save with and without an edit during it, after one that fails, and after one that ends once another script, or the same one, was opened. Opening a script lets go of the last one at once.
- The page (`ScripterView.unsaved.spec.ts`): the reload warning only with unsaved changes and only while the page is open, the badge, with the live region screen readers need, the Save and Test buttons, and a new script opened after a discard.
