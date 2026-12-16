// Shared by the specs that depend on `isMobileClient()`: it reads the
// browser's user-agent and window width, so these set both.
import { vi } from 'vitest';

export const PHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
export const DESKTOP_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const JSDOM_WIDTH = window.innerWidth;

// The user-agent is a spy, so `restoreMocks` undoes it after each test; the
// width is a plain property, so call `resetClientForm` in an `afterEach`.
export function setClientForm(userAgent: string, width: number): void {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(userAgent);
  window.innerWidth = width;
}

// As dragging the window's edge does: a new width, then `resize`.
export function resizeWindow(width: number): void {
  window.innerWidth = width;
  window.dispatchEvent(new Event('resize'));
}

export function resetClientForm(): void {
  window.innerWidth = JSDOM_WIDTH;
}
