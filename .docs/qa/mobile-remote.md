# QA: Mobile Remote View

The full-screen live remote at `/mobile`, with command sending. Nothing switches to it by itself (T-045): on a phone or an Android tablet, or in a window under 768 px, the navbar offers a **Mobile view** button, and the remote's **Desktop view** button goes back to the Status page.

## Preconditions
- API + Vue running (`astros_api` + `astros_vue npm run dev`), serial/controllers reachable for command verification.
- A saved remote-control config with at least one page that has a **script** button and a **playlist** button (configure via desktop `/remote`).
- Tail the API log for command confirmation: `tail -f ~/.config/astrosserver/logs/astros-*`.
- For cases 1–5: a laptop whose screen splits into two windows under 768 px each (at 125% scaling, a 1920 px screen is 1536 px wide, so each half is about 768, and under it once the window frame is taken off; check with `innerWidth`), and a phone on the same network.
- For the phone, the dev server must listen beyond localhost: `npm run dev -- --host`, then open `http://<laptop-ip>:5173`. Or use a container install.
- Without a phone, Chrome DevTools device mode stands in (**Toggle device toolbar**). In **Responsive**, type the width: under 768 px the Mobile view button shows whatever the user-agent. Responsive may send a mobile user-agent of its own (check `navigator.userAgent`), and then the button shows at any width, so judge the 768 line in a real window (cases 2–4). A device preset (an iPhone) sends a phone's user-agent but fixes the width; its rotate button gives the landscape width.
- To read a window's width, run `innerWidth` in its DevTools console. The line is 768: the button shows below it, and at any width for a phone's or tablet's user-agent (not an iPad's, which reports a Mac).
- The Mobile view label hides in a window under 390 px wide, leaving the phone icon. The Desktop view label shows only on a top bar at least 412 px wide; narrower, the button is a monitor icon.

## Detection & routing

### 1. A wide window gets no Mobile view button
1. On the laptop, maximize the browser window (wider than 768 px), and log in.
2. **Pass:** the Status page opens, with the drawer button and the AstrOs wordmark on the left of the navbar, and nothing at its right end.
3. Open **Scripts**, then **Firmware**, from the drawer.
4. **Pass:** neither page shows a Mobile view button.
5. In the address bar, change the path to `/mobile`, and press Enter.
6. **Pass:** the mobile remote opens and stays open.
7. **Fail:** the app goes back to `/`, as before T-045.
8. Reload the page.
9. **Pass:** it stays on the mobile remote.

### 2. A half-screen window: nothing switches, and the button shows
1. Open the app in a second window. Snap the two windows side by side, so each is under 768 px.
2. In one window, open the drawer and click **Logout**, then log in.
3. **Pass:** the Status page opens, not the mobile remote. The navbar's right end shows a phone icon and **Mobile view**.
4. Open **Scripts**, then **Playlists**, then **Firmware**, from the drawer.
5. **Pass:** each page opens, and none of them moves to the mobile remote. Each shows the Mobile view button.
6. Reload the Firmware page.
7. **Pass:** it stays on Firmware.
8. **Fail:** any page in this window lands on `/mobile`, as before T-045.

### 3. Resizing across 768 px shows and hides the button
1. In the half-screen window, on the Status page, drag the window's edge wider until it passes 768 px.
2. **Pass:** the Mobile view button disappears as the window crosses the line, without a reload. The page stays on Status.
3. Drag the edge back until the window is under 768 px.
4. **Pass:** the button comes back, again without a reload.

### 4. Mobile view opens the remote, and Desktop view leaves it
1. In the half-screen window, click **Mobile view**.
2. **Pass:** the mobile remote opens at `/mobile`: full screen, with no navbar or drawer. Its top bar shows the AstrOs wordmark, the connection button (Connected / Offline), then a blue **Desktop view** button at the right end.
3. Click **Desktop view**.
4. **Pass:** the Status page opens at `/status`, with the navbar.
5. Click **Mobile view** again. Tap the connection button to switch to the droid status screen, then click **Desktop view**.
6. **Pass:** the Status page opens at `/status`.
7. Click **Mobile view** once more, then drag the window wider than 768 px.
8. **Pass:** the page stays on the mobile remote, and the Desktop view button is still there.
9. Click **Desktop view**.
10. **Pass:** the Status page opens, with no Mobile view button (the window is wide now).

### 5. A phone: nothing switches, `/mobile` survives a reload, and the narrow bars fit
Steps 1–8 run on the phone (or in device mode, Responsive at 390 px). Steps 9–16 run in device mode on the laptop.
1. Sign out if signed in, then open `/mobile` by its address.
2. **Pass:** the login page opens.
3. Log in.
4. **Pass:** the Status page opens, not the mobile remote (login always lands on Status). The navbar's right end shows the phone icon, with **Mobile view** beside it on a screen at least 390 px wide.
5. Open **Scripts** from the drawer.
6. **Pass:** the Scripts page opens, cramped but usable, with the Mobile view button.
7. Tap **Mobile view**, then reload the page.
8. **Pass:** the mobile remote opens, and stays open after the reload.
9. On the laptop, open DevTools device mode, choose **Responsive**, and set the width to 320. Sign in if asked. On a desktop page, click the phone icon (Mobile view; its label is hidden at this width).
10. **Pass:** the top bar holds the wordmark, the connection button and the monitor icon on one row, with nothing cut off. The monitor icon is the Desktop view button.
11. Click the monitor icon.
12. **Pass:** the Status page opens. At 320 px, the navbar shows the phone icon with no label, and nothing in the navbar runs past the right edge.
13. Click the phone icon, then set the width to 412.
14. **Pass:** the Desktop view button shows its label beside the monitor icon, and the top bar is still one row, the same height as at 320 px.
15. Choose an iPhone preset (for example iPhone 12 Pro), and rotate it to landscape (844 px wide). Click **Desktop view**.
16. **Pass:** the Status page opens, and its navbar still shows **Mobile view**: a phone's user-agent gets the button at any width.
17. Choose **Responsive** again, set the size to 280 × 653 (a folding phone's cover screen), and click the phone icon.
18. **Pass:** the connection button and the monitor icon move to a second row under the wordmark, at the right end, both whole, and **Stop All** is whole at the bottom.

## Top bar: connection button
6. With the server connected: the top bar's connection button is **green** and reads **"Connected"** on the Remote screen.
7. Kill the API (or drop the network): within ~3s the connection button turns **red** and reads **"Offline"**. Restore → back to green/Connected.
8. Tap the connection button → switches to the **Status** screen; it now reads **"Remote"** and keeps its connection color.
9. Tap it again → returns to the **Remote** screen.

## Status screen
10. Status screen shows the droid image (dome/core/body coloring matching the desktop Status view) and a **Logout** button. On short screens the droid scales down so the **Logout** button stays visible below it — no scrolling.

11b. **Command failure feedback:** with the server unreachable, tap a remote button → an **error toast** appears (the optimistic "sent" toast is corrected by a failure toast); Stop All failure shows a longer error toast; a failed config load on entry shows a "Couldn't load the remote layout" toast.

## Commands (Remote screen)
11. Tap a **script** button → API log shows `running script <id>`; the droid/servo reacts. Component shows its press toast.
12. Tap a **playlist** button → API log shows `running playlist <id>` + `dispatching script ... from animation queue`.
13. Press-and-hold **Stop All** (~600ms) → API log shows `panic stop`; running animation halts. During the ~2.2s cooldown, button taps are ignored.
14. Paginate (swipe / arrows / dots) across multiple pages; presses on each page target the correct script/playlist.

## Logout

### 15. Logout from the mobile remote
1. On the phone (or in device mode), on the mobile remote, tap the connection button to switch to the droid status screen, then tap **Logout**.
2. **Pass:** the login page opens.
3. Open `/mobile` by its address.
4. **Pass:** the login page opens: the token is gone.
5. Log in.
6. **Pass:** the Status page opens, not the mobile remote. Tap **Mobile view** to return to the remote.

## Remote layout

### 16. Unsaved Remote page edits stay off the mobile remote
1. In the half-screen window, open **Remote** from the drawer. Pick a button on the first page that has a script, note its name, and assign it a different script. Don't save: the page shows **Unsaved**.
2. Click **Mobile view**.
3. **Pass:** that button shows the saved name you noted, not the script you just assigned.
4. Click **Desktop view**, open DevTools' **Network** panel, then open **Remote** again and assign the same button a different script without saving. In the Network panel, right-click the `remoteConfig` request and choose **Block request URL**.
5. Click **Mobile view**.
6. **Pass:** a "Couldn't load the remote layout" toast shows, the remote shows "No remote pages configured" with no buttons, and **Stop All** is still there.
7. In the request-blocking panel that opened, remove the block.

## Edge cases
- No saved config (fresh DB): Remote screen shows a default page / "no pages" empty state, no crash.
- Disconnected server: the connection button is red; pressing a remote button still attempts the call and surfaces an error toast on failure (see 11b) — no UI lockup.
- Rotate device / resize while on `/mobile`: layout stays full-screen and usable (uses `dvh`).
