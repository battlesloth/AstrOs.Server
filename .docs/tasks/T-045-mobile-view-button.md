# T-045: Switch to the mobile view by a button, not automatically

<!-- File: .docs/tasks/T-045-mobile-view-button.md. Branch: feature/T-045-mobile-view-button.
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

<!-- Added when work starts. -->
