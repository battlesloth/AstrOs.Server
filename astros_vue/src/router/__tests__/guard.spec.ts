// T-045: nothing switches to /mobile by device or window width. The guard has
// two exits that let a navigation through: right after a session check, and
// inside the 60 s window where it trusts the last check. Each is pinned here.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Router } from 'vue-router';
import { CHECK_SESSION } from '@/api/endpoints';
import { DESKTOP_UA, PHONE_UA, resetClientForm, setClientForm } from '@/__tests__/clientForm';

// Hoisted, so every fresh import of the router after `vi.resetModules()` gets
// these same mocks.
const api = vi.hoisted(() => ({ getToken: vi.fn(), get: vi.fn() }));
vi.mock('@/api/apiService', () => ({ default: api }));

// The guard is under test, not the pages: each route the specs visit renders
// nothing.
vi.mock('@/views/StatusView.vue', () => ({ default: { render: () => null } }));
vi.mock('@/views/AuthView.vue', () => ({ default: { render: () => null } }));
vi.mock('@/views/ScriptsView.vue', () => ({ default: { render: () => null } }));
vi.mock('@/views/PlaylistsView.vue', () => ({ default: { render: () => null } }));
vi.mock('@/views/MobileRemoteView.vue', () => ({ default: { render: () => null } }));

// A new router module per spec, so the guard's last-check time starts at 0.
async function freshRouter(): Promise<Router> {
  vi.resetModules();
  return (await import('@/router')).default;
}

function signedIn() {
  api.getToken.mockReturnValue('a-token');
  api.get.mockResolvedValue({ isAuthenticated: true });
}

const NARROW_CLIENTS: [client: string, userAgent: string, width: number][] = [
  ['a phone at 390 px', PHONE_UA, 390],
  ['a desktop browser at 767 px', DESKTOP_UA, 767],
];

describe('router guard', () => {
  beforeEach(() => {
    api.getToken.mockReset();
    api.get.mockReset();
    window.history.replaceState({}, '', '/');
    // The guard logs each session check.
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    resetClientForm();
  });

  describe.each(NARROW_CLIENTS)('%s', (_client, userAgent, width) => {
    beforeEach(() => {
      setClientForm(userAgent, width);
      signedIn();
    });

    it('lands on / after login, as AuthView pushes it', async () => {
      const router = await freshRouter();
      await router.push('/');
      // By name: the router starts at a blank location whose path is also '/'.
      expect(api.get).toHaveBeenCalledWith(CHECK_SESSION);
      expect(router.currentRoute.value.name).toBe('home');
    });

    it('stays on /scripts after a session check', async () => {
      const router = await freshRouter();
      await router.push('/scripts');
      expect(api.get).toHaveBeenCalledWith(CHECK_SESSION);
      expect(router.currentRoute.value.path).toBe('/scripts');
    });

    it('stays on /scripts while the last session check holds', async () => {
      const router = await freshRouter();
      await router.push('/playlists');
      await router.push('/scripts');
      // One check: the second navigation took the cached exit.
      expect(api.get).toHaveBeenCalledTimes(1);
      expect(router.currentRoute.value.path).toBe('/scripts');
    });
  });

  describe('a desktop browser at 1280 px', () => {
    beforeEach(() => {
      setClientForm(DESKTOP_UA, 1280);
      signedIn();
    });

    it('stays on /mobile after a session check', async () => {
      const router = await freshRouter();
      await router.push('/mobile');
      expect(api.get).toHaveBeenCalledWith(CHECK_SESSION);
      expect(router.currentRoute.value.path).toBe('/mobile');
    });

    it('stays on /mobile while the last session check holds', async () => {
      const router = await freshRouter();
      await router.push('/scripts');
      await router.push('/mobile');
      expect(api.get).toHaveBeenCalledTimes(1);
      expect(router.currentRoute.value.path).toBe('/mobile');
    });
  });

  it('sends a navigation with no token to /auth', async () => {
    setClientForm(PHONE_UA, 390);
    api.getToken.mockReturnValue(null);
    const router = await freshRouter();
    await router.push('/scripts');
    expect(api.get).not.toHaveBeenCalled();
    expect(router.currentRoute.value.path).toBe('/auth');
  });
});
