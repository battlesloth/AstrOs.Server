import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

vi.mock('@/api/apiService', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

import apiService from '@/api/apiService';
import { usePlaylistsStore } from '../playlists';

const apiGet = apiService.get as ReturnType<typeof vi.fn>;

// What apiService rethrows for a non-2xx answer.
function axiosError(status: number, data?: unknown) {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    isAxiosError: true,
    response: { status, data },
  });
}

// T-040's refusal while a controller reports firmware below the minimum. The
// reason is written out, not read from the enum: it is a wire code.
const domeBelow = {
  location: 'dome',
  controllerName: 'Ashoka',
  reason: 'firmware_below_minimum',
  firmwareVersion: '1.2.2',
  minimum: '1.3.0',
};

describe('playlists store runPlaylist', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    apiGet.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('runs the playlist', async () => {
    apiGet.mockResolvedValue({ message: 'success' });

    expect(await usePlaylistsStore().runPlaylist('p1')).toEqual({ success: true });
    expect(apiGet).toHaveBeenCalledWith('api/playlists/run', { id: 'p1' });
  });

  it('returns the refused controllers of a firmware refusal', async () => {
    apiGet.mockRejectedValue(
      axiosError(409, {
        error: 'firmware_below_minimum',
        message: 'Controller firmware is below the minimum 1.3.0: dome (Ashoka, 1.2.2)',
        refused: [domeBelow],
      }),
    );

    expect(await usePlaylistsStore().runPlaylist('p1')).toEqual({
      success: false,
      error: 'Request failed with status code 409',
      refused: [domeBelow],
    });
  });

  // A cyclic playlist is refused with a 409 too; it counts as any other failure.
  it('returns no refused list for a playlist cycle', async () => {
    apiGet.mockRejectedValue(
      axiosError(409, {
        error: 'playlist_cycle',
        message: 'cycle',
        offendingTrack: { id: 't1' },
      }),
    );

    expect(await usePlaylistsStore().runPlaylist('p1')).toEqual({
      success: false,
      error: 'Request failed with status code 409',
    });
  });

  it('returns no refused list for any other failure', async () => {
    apiGet.mockRejectedValue(axiosError(500, { error: 'Internal Server Error' }));

    expect(await usePlaylistsStore().runPlaylist('p1')).toEqual({
      success: false,
      error: 'Request failed with status code 500',
    });
  });
});
