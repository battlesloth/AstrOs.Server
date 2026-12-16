// Shared by specs whose subject reads (or must ignore) the browser's
// user-agent and window width, as `isMobileClient()` does: these set both.
import { onTestFinished, vi } from 'vitest';

export const PHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
export const DESKTOP_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const JSDOM_WIDTH = window.innerWidth;

function resetWidth(): void {
  window.innerWidth = JSDOM_WIDTH;
}

// The user-agent is a spy, which `restoreMocks` undoes before the next test.
// The width is a plain property, so each helper puts it back when the test
// finishes (callable from a test or its `beforeEach`).
export function setClientForm(userAgent: string, width: number): void {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(userAgent);
  window.innerWidth = width;
  onTestFinished(resetWidth);
}

// As dragging the window's edge does: a new width, then `resize`.
export function resizeWindow(width: number): void {
  window.innerWidth = width;
  window.dispatchEvent(new Event('resize'));
  onTestFinished(resetWidth);
}
