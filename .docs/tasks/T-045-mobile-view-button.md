# T-045: Switch to the mobile view by a button, not by window width

<!-- File: .docs/tasks/T-045-mobile-view-button.md. Branch: feature/T-045-mobile-view-button.
     PR title: "T-045: Switch to the mobile view by a button, not by window width". -->

## Context

Jeff, 2026-12-15, during the T-043 walk: on his laptop, with two windows side by side, the app switches to the mobile remote. He asked for a button in the upper right that switches to mobile, in place of the automatic switch at a narrow width, as an RC.2 task. The button shows only where the app switches today: a desktop browser under 768 px.

Why it happens:

- `isMobileClient` (`utils/isMobileClient.ts`) counts a browser as mobile when its user-agent names a phone or tablet, **or** when `window.innerWidth < 768`.
- The router guard (`router/index.ts`, at both of its session-check exits) calls `mobileRouteRedirect` on every navigation. That sends a mobile client to `/mobile` and keeps it there, and sends a desktop client off `/mobile` to `/`.
- A half-screen window on a laptop falls under 768 px. For example, at 125% scaling a 1920 px screen is 1536 CSS px wide, so each half is 768 px less the window border and scrollbar. Each navigation then lands on `/mobile`, and the desktop pages can't be reached at all.

Every desktop page renders `AstrosLayout` (`components/common/layout/AstrosLayout.vue`). Its navbar has the drawer button and the wordmark on the left, then an empty `flex-1` spacer, so its right end is free. The mobile view (`views/MobileRemoteView.vue`) has two screens: Remote and Status. Status ends with a Logout button (`AstrosMobileStatus`, which emits `logout`).

## Contract (pinned — do not change)

- **The `/mobile` route:** its path, name and component. The guard's two call sites in `router/index.ts`, and the token and session checks around them.
- **`mobileRouteRedirect(to: Pick<RouteLocationNormalized, 'path'>): string | null`,** its signature.
- **Phone browsers stay confined:** a browser whose user-agent matches `MOBILE_UA` (unchanged) is still sent to `/mobile` from any route and kept there.
- **The narrow-window rule:** under 768 px (`innerWidth < 768`), the line today's switch uses. The button reuses it; it doesn't move.
- **`MobileRemoteView`'s two screens,** `MobileScreen`, `AstrosMobileTopBar`'s props and emit, and `AstrosMobileStatus`'s `logout` emit.
- **No API change and no stored setting** (no `localStorage`). The URL holds the choice.

## Task

1. **`utils/isMobileClient.ts`:**
   - A browser is mobile by its user-agent alone. Drop the `innerWidth` parameter, and the comments that call the width check the fallback.
   - Keep the 768 px line as the narrow-window rule: export `isNarrowViewport(innerWidth = window.innerWidth)` (`innerWidth < MOBILE_MAX_WIDTH`).
2. **`composables/useNarrowViewport.ts` (new):**
   - Returns a read-only ref that holds `isNarrowViewport()`, updated on the window's `resize` event.
   - The listener is removed when the calling component unmounts.
3. **`router/mobileRouteRedirect.ts`:**
   - A phone browser that isn't on `/mobile` → `/mobile`, as today.
   - A desktop browser is never redirected, at any width. It may open `/mobile` and stay there, across reloads too.
   - Rewrite the docstring to match.
4. **The desktop navbar (`AstrosLayout.vue`):**
   - Add a "Mobile view" button at the right end, after the spacer: a phone icon (`aria-hidden`) and the visible label.
   - **It shows only while the window is narrow** (`useNarrowViewport`). Dragging the window under 768 px shows it, and widening it to 768 px or more hides it, without a reload. A phone never sees it, since it never reaches a desktop page.
   - It calls `router.push('/mobile')`.
   - Label key: `nav.mobile_view`.
   - Every desktop page gets it through the layout.
5. **The way back, on `/mobile`:**
   - `AstrosMobileStatus` gains a boolean prop `showDesktopView` and an emit `desktopView`. When the prop is true, it shows a "Desktop view" button beside Logout, styled as Logout's sibling.
   - `MobileRemoteView` passes `!isMobileClient()`, so every desktop browser gets it at any width: a window that widens while on `/mobile` still needs the way back. Clicking it routes to `/` (Status).
   - Label key: `mobile.desktop_view`.
6. **Specs (TDD):**
   - `utils/__tests__/isMobileClient.spec.ts`:
     - a desktop user-agent is never mobile, at any width (remove the narrow-viewport and 767/768 cases); a phone user-agent is still mobile;
     - `isNarrowViewport`: 767 is narrow, 768 isn't.
   - New `composables/__tests__/useNarrowViewport.spec.ts`: the ref follows `resize`, and after unmount a resize no longer updates it.
   - `router/__tests__/mobileRouteRedirect.spec.ts`: invert "redirects a desktop client off /mobile to /" deliberately, so it now expects `null`.
   - New `components/common/layout/__tests__/AstrosLayout.spec.ts`:
     - at 1024 px there's no "Mobile view" button;
     - at 767 px it's there, and a click pushes `/mobile`;
     - resizing across 768 px shows and hides it.
   - `AstrosMobileStatus.spec.ts`: the button shows when the prop is true and is absent when it's false; a click emits `desktopView`.
   - `views/__tests__/MobileRemoteView.spec.ts`:
     - a desktop user-agent shows "Desktop view" on the Status screen, and a click pushes `/`;
     - a phone user-agent shows no such button.
7. **Stories:**
   - Add a desktop-browser variant to `AstrosMobileStatus`'s stories.
   - `AstrosLayout`'s button shows in Storybook only when the preview is narrower than 768 px; say so in the story's description.
8. **QA plan, `.docs/qa/mobile-remote.md`:**
   - Rewrite the Preconditions line and "Detection & routing" cases 1–5 for the new rules:
     - a desktop window under 768 px stays on the desktop pages and shows Mobile view, and a wide one shows no button;
     - resizing across the line shows and hides the button without a reload;
     - a desktop browser on `/mobile` survives a reload;
     - Desktop view returns to Status;
     - a phone user-agent is still confined and has no Desktop view button.
   - Write each step against the pages as they are.

## Acceptance criteria

- [ ] A desktop browser narrower than 768 px (a half-screen window) stays on the page it opened, and logging in lands on Status.
- [ ] Under 768 px, every desktop page shows a "Mobile view" button at the right end of the navbar, and it opens `/mobile`.
- [ ] At 768 px and wider, there's no such button. Resizing across the line shows or hides it without a reload.
- [ ] A desktop browser on `/mobile` stays there after a reload, and its Status screen shows a "Desktop view" button that opens Status.
- [ ] A phone browser is still sent to `/mobile` from any route and kept there, and sees no "Desktop view" button.
- [ ] Both buttons have accessible names, and their strings are in `enUS.json`.
- [ ] Mutations, each run against the specs:
  - Restore the width check in `isMobileClient`, and the narrow-desktop spec fails.
  - Show the Mobile view button at every width, and the 1024 px layout spec fails.
  - Skip the resize listener, and the layout's resize spec fails.
  - Restore the `/mobile` → `/` redirect, and the redirect spec fails.
  - Show Desktop view to a phone, and the `MobileRemoteView` spec fails.
- [ ] `mobile-remote.md` updated.

## Out of scope

- **The desktop pages on a phone.** A phone browser stays on `/mobile`, with no Desktop view button.
- **Remembering the choice.** The URL holds it: a reload keeps `/mobile`, and a fresh login lands on Status.
- **Fitting the desktop pages under 768 px.** The navbar's drawer works at any width. A page that's cramped in a half-screen window goes to the Backlog.
- **Swiping with a mouse on `/mobile`.** Paging has arrows and dots; swipe stays touch-only (`useSwipeGesture`).
- **Two known edge cases:**
  - A phone that requests the desktop site sends a desktop user-agent, so it now gets the desktop pages. Its window is narrow, so it sees Mobile view.
  - iPadOS Safari reports a Mac user-agent, so an iPad gets the desktop pages, as it does today: its window is at least 768 px wide, so the width check never caught it either.

## Verification

- `cd astros_vue && npx vitest run` green, `npm run build` passes, and `npm run format && npm run lint` are clean.
- Each mutation in the Acceptance criteria turns its spec red.
- **QA walk** of `mobile-remote.md` "Detection & routing" with Jeff:
  - on his laptop, with two windows side by side, then one window dragged wide and back;
  - again in DevTools device mode with an iPhone user-agent.
- **RC.2 regression:** the same cases on the RC.2 image.

## Implementation checklist

<!-- Added when work starts. -->
