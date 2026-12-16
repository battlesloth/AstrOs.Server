# T-045: Switch to the mobile view by a button, not automatically

<!-- File: .docs/tasks/completed/T-045-mobile-view-button.md (completed 2026-12-16; PR #173). Branch: feature/T-045-mobile-view-button.
     PR title: "T-045: Switch to the mobile view by a button, not automatically". -->

## Context

Jeff, 2026-12-15, during the T-043 walk: on his laptop, with two windows side by side, the app switches to the mobile remote. He asked for an RC.2 task, and settled the design that day, before work started:

- **Nothing switches automatically, phones included.** Someone may want to check something on their phone, then go back to remote mode.
- **A button in the upper right switches to the mobile view.** It shows only where the app switches today: a phone's browser, or a window under 768 px.
- **In mobile mode, the button takes you back to the Status page.**

How the switch works today:

- `isMobileClient` (`utils/isMobileClient.ts`) counts a browser as mobile when its user-agent names a phone or tablet (`MOBILE_UA`), **or** when `window.innerWidth < 768`.
- The router guard (`router/index.ts`, at both of its session-check exits) calls `mobileRouteRedirect` (`router/mobileRouteRedirect.ts`) on every navigation. That sends a mobile client to `/mobile` and confines it there, and sends a desktop client off `/mobile` to `/`.
- A half-screen window on a laptop falls under 768 px. For example, at 125% scaling a 1920 px screen is 1536 CSS px wide, so each half is 768 px less the window border and scrollbar. Each navigation then lands on `/mobile`, and the desktop pages can't be reached at all. A phone can never reach them.

Where the buttons go:

- Every desktop page renders `AstrosLayout` (`components/common/layout/AstrosLayout.vue`). Its navbar has the drawer button and the wordmark on the left, then an empty `flex-1` spacer, so its right end is free.
- The mobile view (`views/MobileRemoteView.vue`) has two screens, Remote and Status (droid status), under one top bar (`AstrosMobileTopBar`). The top bar has the wordmark on the left and, on the right, the connection toggle that switches between the two screens.
- Login always lands on `/` (`AuthView` pushes it), which renders `StatusView`, as `/status` does.

## Contract (pinned — do not change)

- **The `/mobile` route:** its path, name and component. The token and session checks in the guard (`router/index.ts`), and its `/auth` handling.
- **`isMobileClient(userAgent, innerWidth)`:** its signature, `MOBILE_UA` and the 768 px line. It now means "show the Mobile view button", no longer "redirect".
- **`MobileRemoteView`'s two screens and `MobileScreen`.** `AstrosMobileTopBar`'s `connected` and `screen` props and its `toggle` emit; it gains one emit (Task 5). `AstrosMobileStatus` is unchanged.
- **Login still lands on `/`.**
- **No API change and no stored setting** (no `localStorage`). The URL holds the mode.

## Task

1. **Routing: drop the automatic switch.**
   - Delete `router/mobileRouteRedirect.ts` and its spec.
   - At the guard's two call sites, call `next()` as the non-redirect path does today.
   - No route redirects by device or window width.
   - Update the `/mobile` route's comment ("The guard routes mobile browsers here and confines them to it").
2. **`isMobileClient.ts`:** keep the function; rewrite its comments for the new meaning, which is when to offer the mobile view.
3. **`composables/useMobileClient.ts` (new):**
   - Returns a read-only ref holding `isMobileClient()`, updated on the window's `resize` event.
   - The listener is removed when the calling component unmounts.
4. **The desktop navbar (`AstrosLayout.vue`):**
   - Add a "Mobile view" button at the right end, after the spacer: a phone icon (`aria-hidden`) and the visible label.
   - **It shows only while `useMobileClient()` is true**, so on a phone or in a window under 768 px. Resizing the window across 768 px shows or hides it without a reload.
   - It calls `router.push('/mobile')`.
   - Label key: `nav.mobile_view`.
   - Every desktop page gets it through the layout.
5. **The way back (`AstrosMobileTopBar`):**
   - Add a "Desktop view" button at the right end of the top bar, after the connection toggle, styled as the toggle's sibling (a monitor icon with `aria-hidden`, and the label).
   - It shows on both screens, on any device and at any width, so the mobile view never strands anyone. A window widened while on `/mobile` still needs it.
   - It emits a new `desktopView` event; `MobileRemoteView` routes that to `/status` (the drawer's Status link, so the drawer marks it).
   - Label key: `mobile.desktop_view`.
   - At 320 px, the narrowest phone, the wordmark, the toggle and the button fit on one row. If the label doesn't fit there, it may hide below a width, leaving the icon with an `aria-label`.
6. **Specs (TDD):**
   - New `router/__tests__/guard.spec.ts`. Use a phone user-agent and a 390 px window, a stored token, and a stubbed `CHECK_SESSION` answering `isAuthenticated: true`. Then:
     - a navigation to `/scripts` ends on `/scripts`;
     - with a desktop user-agent and a 1280 px window, a navigation to `/mobile` ends on `/mobile`;
     - with no token, a navigation still goes to `/auth`.
     Stub the route components if loading the real views is a problem.
   - New `composables/__tests__/useMobileClient.spec.ts`: the ref follows `resize` across 768 px, and after unmount a resize no longer updates it.
   - `utils/__tests__/isMobileClient.spec.ts` stays as it is (the rule is unchanged); rename its `describe` if the new meaning reads better.
   - New `components/common/layout/__tests__/AstrosLayout.spec.ts`:
     - a desktop user-agent at 1024 px shows no "Mobile view" button;
     - at 767 px the button is there, and a click pushes `/mobile`;
     - a phone user-agent at 1024 px shows it;
     - resizing across 768 px shows and hides it.
   - `AstrosMobileTopBar.spec.ts`: the button shows on both screens, and a click emits `desktopView` and not `toggle`.
   - `views/__tests__/MobileRemoteView.spec.ts`: `desktopView` pushes `/status`.
7. **Stories:**
   - `AstrosMobileTopBar`'s stories show the new button, and gain a 320 px variant.
   - `AstrosLayout`'s button shows in Storybook only when the preview is narrower than 768 px; say so in the story's description.
8. **QA plan, `.docs/qa/mobile-remote.md`:**
   - Rewrite the summary line ("Live remote served to mobile clients"), the Preconditions, "Detection & routing" cases 1–5 and the Logout case for the new rules:
     - nothing switches by itself: a phone and a half-screen window both land on Status after login, and can open any page;
     - a wide desktop window shows no Mobile view button; a half-screen window and a phone show it, and resizing across the line shows and hides it without a reload;
     - Mobile view opens the remote;
     - Desktop view, on either mobile screen, opens the Status page;
     - `/mobile` survives a reload on a phone and on a laptop.
   - Write each step against the pages as they are.

## Acceptance criteria

- [ ] Nothing redirects by device or window width. A phone and a window under 768 px both land on Status after login, and both can open any page.
- [ ] On every desktop page, the navbar's right end shows a "Mobile view" button on a phone or in a window under 768 px, and no button otherwise. Resizing across the line shows or hides it without a reload. It opens `/mobile`.
- [ ] On `/mobile`, the top bar shows a "Desktop view" button at its right end on both screens, on any device and at any width. It opens the Status page (`/status`).
- [ ] `/mobile` stays put after a reload, on a phone and on a laptop.
- [ ] At 320 px the mobile top bar fits on one row.
- [ ] Both buttons have accessible names, and their strings are in `enUS.json`.
- [ ] Mutations, each run against the specs:
  - Restore a redirect to `/mobile` for a phone, and the guard spec fails.
  - Show the Mobile view button at every width, and the 1024 px layout spec fails.
  - Skip the resize listener, and the layout's resize spec fails.
  - Make the top bar button emit `toggle`, or route `desktopView` to `/mobile`, and its spec fails.
- [ ] `mobile-remote.md` updated.

## Out of scope

- **Fitting the desktop pages to a phone or a window under 768 px.**
  - They render as they do today in a narrow window, and the navbar's drawer works at any width.
  - The scripter's timeline and other wide pages will be cramped on a phone. A page that's unusable there goes to the Backlog.
- **Returning to `/mobile` after a login.** `AuthView` lands on `/`, so a phone whose session expired on the remote logs in to Status and taps Mobile view.
- **Remembering the mode.** The URL holds it: a reload keeps `/mobile`.
- **Swiping with a mouse on `/mobile`.** Paging has arrows and dots; swipe stays touch-only (`useSwipeGesture`).
- **iPads:**
  - iPadOS Safari reports a Mac user-agent, and its window is at least 768 px wide, so an iPad gets no Mobile view button.
  - That matches today, where it never switched either. It can still open `/mobile` by its URL.

## Verification

- `cd astros_vue && npx vitest run` green, `npm run build` passes, and `npm run format && npm run lint` are clean.
- Each mutation in the Acceptance criteria turns its spec red.
- **QA walk** of `mobile-remote.md` "Detection & routing" with Jeff:
  - on his laptop with two windows side by side, then one window dragged wide and back;
  - on his phone, or in DevTools device mode with an iPhone user-agent at 320 px and 390 px.
- **RC.2 regression:** the same cases on the RC.2 image.

## Implementation checklist

- [x] 1. Routing: `mobileRouteRedirect.ts` and its spec deleted; both guard exits call `next()`; the `/mobile` route's comment rewritten.
- [x] 2. `isMobileClient.ts` comments rewritten (when to offer the mobile view); its spec's `describe` renamed, cases unchanged.
- [x] 3. `composables/useMobileClient.ts`: a read-only ref, updated on `resize`, the listener removed by `onScopeDispose` (the component's unmount).
- [x] 4. `AstrosLayout.vue`: the Mobile view button (phone icon, `aria-label`), shown while `useMobileClient()` is true; `nav.mobile_view`.
- [x] 5. `AstrosMobileTopBar`: the Desktop view button after the toggle (monitor icon, `aria-label`), emitting `desktopView`; `MobileRemoteView` pushes `/status`; `mobile.desktop_view`.
- [x] 6. Specs: `router/__tests__/guard.spec.ts` (both guard exits, for a phone at 390 px and a desktop browser at 767 px; `/mobile` at 1280 px; no token), `useMobileClient.spec.ts`, `AstrosLayout.spec.ts`, the top bar and view specs. Shared helper: `src/__tests__/clientForm.ts`.
- [x] 7. Stories: the top bar's `Narrow320`, the layout's description.
- [x] 8. `mobile-remote.md`: summary, Preconditions, cases 1–5 and the Logout case (15) rewritten as steps.
- [x] Mutations (each red, then restored): a phone redirected to `/mobile` at the session-check exit (2 guard specs red) and at the cached exit (1); the button shown at every width (1024 px and resize specs); the resize listener skipped (resize spec); the top bar button emitting `toggle`; `desktopView` routed to `/mobile` (both screens); the session exit calling `next(false)` ("lands on /", both clients).
- [x] `npm run format && npm run lint` clean, `npx prettier --check --experimental-cli "src/**"` clean, `npm run build` passes (type-check exit 0), `npx vitest run` green (109 files, 2303 tests; after the pre-push fixes, 110 files, 2315 tests; after PR #173's review, 110 files, 2317 tests).
- [x] Per-commit review (fixes in `199fdc71`).
- [x] Five-agent pre-push review (nothing Critical; fixes below, then 17 mutations re-run, each red), and a per-commit review of the fixes.
- [x] QA walk with Jeff (2026-12-16): `mobile-remote.md` cases 1–5 and 15 pass, on the branch's dev server against the `astros-rc` API.

Notes from the work:

- **Measured in Chromium (Storybook, 2026-12-16).** With its label, the top bar needs a 369 px content box beside "Connected", so the Desktop view label shows on a bar at least 412 px wide (`@container (max-width: 375px)` hides it; the query reads the content box, inside 18 px padding each side). At 320 px the icon-only bar fits on one row with 9 px to spare. The navbar needs a 375 px window for the Mobile view label; the label hides in a window under 390 px (`max-[390px]:hidden`), 15 px of headroom for wider fonts. With the label hidden, a 320 px window's navbar no longer overflows. Both buttons keep their names through `aria-label`. The two pills share one rule, and the actions row stretches so the icon-only pill matches the toggle's height.
- **Old browsers.** Safari before 16, Chrome before 105 and Firefox before 110 have no container queries, so an `@supports not (container-type: inline-size)` fallback hides the Desktop view label by window width (≤ 411 px, the same line); not exercised in Chromium.
- **Per-commit review (2026-12-16), fixed before commit:** four other QA plans still described the automatic switch (`scripts-page.md` case 10, `firmware-version-gating.md` case 20, `panic-state.md` Preconditions, `system-readonly-mode.md` case 6); `mobile-remote.md` cases 6–9 said "the button" on a bar that now has two; case 15 now names a device with the Mobile view button; case 5 checks the label coming back at 412 px. Specs hardened: "lands on /" checks the route name and the session check (red when the session exit calls `next(false)`), the composable spec unmounts its probes, and the view spec checks the status screen showed before Desktop view. (`AstrosLayout`'s router: see the pre-push review below.)
- **Five-agent pre-push review (2026-12-16), nothing Critical.** Fixed:
  - `AstrosLayout` takes the installed router (`useRouter()`, two reviewers), so Storybook's memory router handles the new button's click instead of the app's router; its spec now navigates a real memory router. `logout()` uses the same router.
  - Specs: the guard checks route names (a missing `/mobile` or `/status` route fails), visits `/mobile` then `/status` and `/` through the cached exit for both narrow clients, and pins its `/auth` handling (a rejected session, a failed check); the Desktop view button shows for a phone at 320 px and a desktop browser at 767 and 1280 px, with its label; the view spec clicks the real button once; a new `AuthView.spec.ts` pins the landing on `/` for a phone and a 767 px window; the layout finds its button by its accessible name; `clientForm.ts` resets the width itself (`onTestFinished`); the composable spec no longer unmounts a probe twice. A test-name format bug (the user-agent printed as the screen) caught and fixed on the way.
  - Logout: a new layout spec (it now shares `useRouter()`), red when it pushes `/` or keeps the token.
  - Comments: `useMobileClient` says it needs a component or `effectScope`; `isMobileClient`'s docstring drops its history; four view specs no longer claim `AstrosLayout` imports `@/router`; Storybook's preview says a story may navigate.
  - Docs: the 375 px vs 390 px reason; "a phone or tablet" where the user-agent rule applies; the dev server's `--host` and device mode's Responsive width in `mobile-remote.md`, whose case 5 now separates the phone steps from device mode and checks a phone's user-agent in landscape (844 px). A device preset fixes its width, so the Verification's "iPhone user-agent at 320 px and 390 px" runs as Responsive widths (320, 412) plus the iPhone preset in landscape, with the real phone at its own width; history moved out of Pass lines into Fail steps; "the connection button" in the remaining cases; comments in the top bar, the router and `AstrosMobileRemote`.
  - To the Backlog (pre-existing, or the Contract pins the guard): a route chunk that fails to load after a server upgrade is lost silently (no `router.onError`); a network or 5xx failure of the session check sends the user to the login page, whose error then says "Invalid email or password"; `vueCompilerOptions.checkUnknownEvents` off, so `vue-tsc` misses a mistyped event binding.
- **PR #173 review (Copilot, 2026-12-16).**
  - Fixed: unsaved Remote page edits were live on `/mobile`. The store is shared with the Remote page, which edits it in place, and the grid showed the store's pages before the visit's load finished, and for good when it failed. The grid now gets pages only after this visit's load succeeds; Stop All stays. Two view specs (red at both mutations: loaded before the load, loaded on a failure); `mobile-remote.md` case 16, under a new "Remote layout" heading.
  - Fixed: the top bar wraps, and so does its actions row. The view clips overflow, so under about 310 px, or with enlarged text, Desktop view (the only in-app way back) was cut off. Measured in Chromium, with the bar's px text overridden to double it for the enlarged cases: one row at 320 and 412 px; two rows at 310, 300 and 280 px, and at 320 and 280 px with the text doubled; at 250 px doubled, Desktop view drops below the toggle. The buttons were whole at the right every time. The app's `/mobile` (API stubbed) keeps Stop All whole at 320 × 568, 300 × 568 and 280 × 653, where the grid shrinks for the wrapped bar. Case 5 steps 17–18.
  - Case 5 steps 17–18 and case 16, added after the walk, were walked with Playwright (Jeff's call, 2026-12-16) on the branch's dev server against the `astros-rc` API, and pass. Case 16 ran at 760 × 900: "Servo Test" (Page 1, button 2) was reassigned to "serial test" without saving, and `/mobile` showed "Servo Test"; with `api/remoteConfig` aborted (standing in for DevTools' request blocking), the toast, "No remote pages configured" and Stop All showed. Save was never clicked. Case 5 steps 17–18 ran at 280 × 653: the bar wrapped, both buttons whole at the right, Stop All whole (bottom at 618 px). The failure toast covers Stop All's label for its 3 s: the T-041 Backlog item ("Toasts cover the mobile remote's Stop All").
  - The per-commit review of these fixes found nothing Critical or Important. Its minors are fixed (comments, the actions row's wrap, case 16's steps and place, the tests' precondition and URL-keyed mock), or went to the Backlog: the empty-state text while loading or after a failure, and a load that settles after leaving `/mobile`.
  - To the Backlog for the a11y pass (Jeff, 2026-12-14: every accessibility issue waits for it): neither button moves focus to the page it opens. No page change in the app does, the drawer links included.
- **For Jeff:**
  - **The navbar's label hides below 390 px.** Task 4 asked for a visible label and only Task 5 allowed one to hide, but at 320–374 px the labelled button pushed the navbar past the window (the label cut to "Mobile v"). Below 390 px it is the phone icon with its `aria-label`. Jeff passed case 5 with the label hidden at 320 px (step 12).
  - **Mobile view on the Remote page drops unsaved layout edits** (silent-failure review). `RemoteControlConfigView` has no leave guard, and `/mobile` reloads the layout from the server. Leaving by a drawer link already does the same, so it predates T-045, but a half-screen window now makes "edit, then click Mobile view to see it" likely. An `onBeforeRouteLeave` confirm, as the scripter has, would fix it. Not decided at the walk; it went to the Backlog as a pre-existing hazard, for Jeff to pull in.
  - **Clients that never see the Mobile view button**, besides iPads: an Android tablet or a phone asking for the desktop site (a desktop user-agent at ≥ 768 px), and a touchscreen of 768 px or wider. They can still open `/mobile` by its address, where before T-045 they were sent off it. An always-present Mobile remote link in the drawer would cover them (to the Backlog).
- **The drawer doesn't visibly mark the active link.** DaisyUI 5 styles `.menu-active`, and the app never maps `router-link-active` to it, so Task 5's "so the drawer marks it" shows nothing. `/status` is still the drawer's own Status link; the QA plan doesn't claim a mark.
