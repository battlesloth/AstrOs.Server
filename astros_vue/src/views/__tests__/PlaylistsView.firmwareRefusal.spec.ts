import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { createPinia } from 'pinia';

vi.mock('@/api/apiService', () => ({ default: { post: vi.fn(), get: vi.fn(), put: vi.fn() } }));
// Keep vue-router's real exports, since AstrosLayout (imported through
// '@/components') imports '@/router', which calls createRouter on import. Only
// useRouter is stubbed.
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => ({ push: vi.fn() }),
}));

const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
vi.mock('@/composables/useToast', () => ({
  useToast: () => ({ ...toast, addToast: vi.fn(), removeToast: vi.fn(), toasts: { value: [] } }),
}));

import apiService from '@/api/apiService';
import PlaylistsView from '../PlaylistsView.vue';
import enUS from '@/locales/enUS.json';
import { PLAYLISTS_ALL, PLAYLISTS_RUN, SCRIPTS_ALL_NAMES } from '@/api/endpoints';

const apiGet = apiService.get as ReturnType<typeof vi.fn>;
const i18n = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': enUS } });

const PLAYLIST = {
  id: 'p1',
  playlistName: 'Greeting',
  description: '',
  playlistType: 0,
  tracks: [],
  settings: { repeat: false, repeatCount: 0, randomDelay: false, delayMin: 0, delayMax: 0 },
  needsRepair: false,
};

// What apiService rethrows for a non-2xx answer.
function axiosError(status: number, data?: unknown) {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    isAxiosError: true,
    response: { status, data },
  });
}

// T-040's refusal. The reason is written out, not read from the enum: it is a
// wire code.
const REFUSAL = axiosError(409, {
  error: 'firmware_below_minimum',
  message: 'Controller firmware is below the minimum 1.3.0: dome (Ashoka, 1.2.2)',
  refused: [
    {
      location: 'dome',
      controllerName: 'Ashoka',
      reason: 'firmware_below_minimum',
      firmwareVersion: '1.2.2',
      minimum: '1.3.0',
    },
  ],
});

// `reply` is what the run request resolves with; an Error makes it reject, as
// apiService does for any non-2xx answer.
async function clickPlay(reply: unknown) {
  apiGet.mockImplementation(async (url: string) => {
    if (url === PLAYLISTS_ALL) return [PLAYLIST];
    if (url === SCRIPTS_ALL_NAMES) return [];
    if (url === PLAYLISTS_RUN) {
      if (reply instanceof Error) throw reply;
      return reply;
    }
    throw new Error(`unexpected GET ${url}`);
  });
  const wrapper = mount(PlaylistsView, {
    shallow: true,
    global: {
      plugins: [createPinia(), i18n],
      stubs: {
        AstrosLayout: { template: '<div><slot name="main" /></div>' },
        AstrosPlaylistRow: {
          props: ['playlist'],
          emits: ['play'],
          template: '<button data-testid="play" @click="$emit(\'play\', playlist.id)" />',
        },
      },
    },
  });
  await flushPromises();
  await wrapper.get('[data-testid="play"]').trigger('click');
  await flushPromises();
}

describe('PlaylistsView Play, refused by the firmware gate', () => {
  beforeEach(() => {
    apiGet.mockReset();
    Object.values(toast).forEach((fn) => fn.mockReset());
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('warns once per refused controller, with no error toast', async () => {
    await clickPlay(REFUSAL);

    expect(toast.warning.mock.calls).toEqual([
      ['Ashoka: firmware 1.2.2 is older than 1.3.0, update its firmware first', 10_000],
    ]);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  // A cyclic playlist is refused with a 409 too.
  it('shows the generic error for a playlist cycle', async () => {
    await clickPlay(axiosError(409, { error: 'playlist_cycle', message: 'cycle' }));

    expect(toast.error).toHaveBeenCalledWith(enUS.playlists_view.run_error);
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('shows the success toast when the playlist runs', async () => {
    await clickPlay({ message: 'success' });

    expect(toast.success).toHaveBeenCalledWith(enUS.playlists_view.run_success);
    expect(toast.warning).not.toHaveBeenCalled();
  });
});
