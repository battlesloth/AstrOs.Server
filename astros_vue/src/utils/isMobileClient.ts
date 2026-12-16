// Tailwind's `md` breakpoint: below it the desktop pages are cramped, so the
// navbar offers the mobile remote.
const MOBILE_MAX_WIDTH = 768;

// Common mobile/tablet UA tokens. The `Mobile` token catches most modern
// phones; the device names cover the rest. This is intentionally a coarse
// signal — the width check below is the robust fallback for anything missed.
const MOBILE_UA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i;

/**
 * True when the navbar should offer the Mobile view button: the browser
 * reports a mobile/tablet user-agent, or the window is narrower than the
 * desktop breakpoint. It only decides whether the button shows; nothing
 * redirects on it. Args default to the live `navigator`/`window` values and
 * are injectable for testing.
 */
export function isMobileClient(
  userAgent: string = navigator.userAgent,
  innerWidth: number = window.innerWidth,
): boolean {
  return MOBILE_UA.test(userAgent) || innerWidth < MOBILE_MAX_WIDTH;
}
