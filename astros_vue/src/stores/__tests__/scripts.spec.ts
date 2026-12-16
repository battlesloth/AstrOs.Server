import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

vi.mock('@/api/apiService', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

import apiService from '@/api/apiService';
import { useScriptsStore } from '../scripts';
import type { Script } from '@/models';

const apiGet = apiService.get as ReturnType<typeof vi.fn>;
const apiPost = apiService.post as ReturnType<typeof vi.fn>;

// A fresh object per call: the store's reactive proxy writes through to the
// object it is seeded with, so seeding and asserting with one object would hide
// a change the store makes to it.
function makeOriginal(): Script {
  return {
    id: 's1788696QAq',
    scriptName: 'Wave',
    description: 'arm wave',
    lastSaved: new Date('2026-11-01T12:00:00.000Z'),
    durationDS: 15,
    playlistCount: 1,
    deploymentStatus: {},
    scriptChannels: [],
    needsRepair: false,
  };
}

// The copy as it arrives over HTTP: the fields ScriptRepository.copyScript
// returns, with lastSaved as the ISO string JSON makes of it (the store converts
// nothing).
function makeCopyResponse() {
  return {
    id: 's1795309ahZ',
    scriptName: 'Wave (Copy)',
    description: 'arm wave',
    lastSaved: '2026-11-21T12:00:00.000Z',
    durationDS: 15,
    playlistCount: 0,
    deploymentStatus: {},
    scriptChannels: [],
  };
}

describe('scripts store copyScript', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    apiGet.mockReset();
    apiPost.mockReset();
  });

  // The API serves copy only as POST with the id in the body (see
  // registerScriptRoutes). The path is a literal, so a drifted SCRIPTS_COPY fails.
  it('copyScript posts the id and adds the copy', async () => {
    apiPost.mockResolvedValue(makeCopyResponse());
    const store = useScriptsStore();
    store.scripts = [makeOriginal()];

    const result = await store.copyScript('s1788696QAq');

    expect(apiPost.mock.calls).toEqual([['api/scripts/copy', { id: 's1788696QAq' }]]);
    expect(apiGet).not.toHaveBeenCalled();
    expect(store.scripts).toEqual([makeOriginal(), makeCopyResponse()]);
    expect(result).toEqual({ success: true, data: makeCopyResponse() });
  });

  it('a failed copy leaves the list unchanged', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    apiPost.mockRejectedValue(new Error('Request failed with status code 503'));
    const store = useScriptsStore();
    store.scripts = [makeOriginal()];

    const result = await store.copyScript('s1788696QAq');

    expect(result).toEqual({ success: false, error: 'Request failed with status code 503' });
    expect(store.scripts).toEqual([makeOriginal()]);
    expect(consoleError).toHaveBeenCalledWith('Failed to copy script:', expect.any(Error));
  });
});

describe('scripts store uploadScript', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    apiGet.mockReset();
  });

  it('returns the random spans the server skipped', async () => {
    apiGet.mockResolvedValue({
      message: 'success',
      skipped: [{ eventId: 'e1', scriptChannelId: 'c1', reason: 'SPAN_PARAMETERS_INVALID' }],
    });

    const result = await useScriptsStore().uploadScript('s1');

    expect(apiGet).toHaveBeenCalledWith('api/scripts/upload', { id: 's1' });
    expect(result).toEqual({
      success: true,
      skipped: [{ eventId: 'e1', scriptChannelId: 'c1', reason: 'SPAN_PARAMETERS_INVALID' }],
    });
  });

  // A reply from a server before T-010 has no list: nothing was reported skipped.
  it.each([
    ['has no list', { message: 'success' }],
    ['is empty', undefined],
    ['has a list that is not an array', { message: 'success', skipped: {} }],
  ])('returns an empty list when the reply %s', async (_label, reply) => {
    apiGet.mockResolvedValue(reply);

    expect(await useScriptsStore().uploadScript('s1')).toEqual({ success: true, skipped: [] });
  });

  it('returns the error message and no problems when the request fails', async () => {
    apiGet.mockRejectedValue(axiosError(500, { message: 'Internal server error' }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await useScriptsStore().uploadScript('s1')).toEqual({
      success: false,
      error: 'Request failed with status code 500',
      problems: [],
    });
  });

  // T-026: the server refuses a script it can't fully convert.
  describe('a refused upload', () => {
    // Codes are written out, not read from the enum: they are wire codes.
    const channelProblem = {
      code: 'SCRIPT_CHANNEL_UNAVAILABLE',
      eventId: 'e1',
      scriptChannelId: 'c1',
    };
    const readFailure = { code: 'SCRIPT_CONVERSION_FAILED', eventId: null, scriptChannelId: null };

    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('returns the problems', async () => {
      apiGet.mockRejectedValue(
        axiosError(422, {
          message: 'script_not_converted',
          problems: [channelProblem, readFailure],
        }),
      );

      expect(await useScriptsStore().uploadScript('s1')).toEqual({
        success: false,
        error: 'Request failed with status code 422',
        problems: [channelProblem, readFailure],
      });
    });

    // so a broken entry can't throw where the views group them by code
    it('skips entries that are not objects', async () => {
      apiGet.mockRejectedValue(
        axiosError(422, {
          message: 'script_not_converted',
          problems: [null, 'SCRIPT_EVENT_INVALID', 7, channelProblem],
        }),
      );

      const result = await useScriptsStore().uploadScript('s1');

      expect(result).toMatchObject({ success: false, problems: [channelProblem] });
    });

    // Each counts as any other failure: the views then show the generic error.
    it.each([
      ['another message', 422, { message: 'something_else', problems: [channelProblem] }],
      ['another status', 400, { message: 'script_not_converted', problems: [channelProblem] }],
      ['no list', 422, { message: 'script_not_converted' }],
      ['a list that is not an array', 422, { message: 'script_not_converted', problems: {} }],
      ['no body', 422, undefined],
    ])('returns no problems for a reply with %s', async (_label, status, data) => {
      apiGet.mockRejectedValue(axiosError(status, data));

      expect(await useScriptsStore().uploadScript('s1')).toMatchObject({
        success: false,
        problems: [],
      });
    });

    it('returns no problems for an error that is not an HTTP reply', async () => {
      apiGet.mockRejectedValue(new Error('Network Error'));

      expect(await useScriptsStore().uploadScript('s1')).toEqual({
        success: false,
        error: 'Network Error',
        problems: [],
      });
    });
  });
});

// T-040's refusal while a controller reports firmware below the minimum. The
// reason is written out, not read from the enum: it is a wire code.
const domeBelow = {
  location: 'dome',
  controllerName: 'Ashoka',
  reason: 'firmware_below_minimum',
  firmwareVersion: '1.2.2',
  minimum: '1.3.0',
};

function firmwareRefusal(refused: unknown[] = [domeBelow]) {
  return axiosError(409, {
    error: 'firmware_below_minimum',
    message: 'Controller firmware is below the minimum 1.3.0: dome (Ashoka, 1.2.2)',
    refused,
  });
}

describe('scripts store runScript', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    apiGet.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('runs the script', async () => {
    apiGet.mockResolvedValue({ message: 'success' });

    expect(await useScriptsStore().runScript('s1')).toEqual({ success: true });
    expect(apiGet).toHaveBeenCalledWith('api/scripts/run', { id: 's1' });
  });

  it('returns the refused controllers of a firmware refusal', async () => {
    apiGet.mockRejectedValue(firmwareRefusal());

    expect(await useScriptsStore().runScript('s1')).toEqual({
      success: false,
      error: 'Request failed with status code 409',
      refused: [domeBelow],
    });
  });

  // Each counts as any other failure: the views then show the generic error.
  it.each([
    ['another status', axiosError(500, { error: 'firmware_below_minimum', refused: [domeBelow] })],
    ['an empty list', firmwareRefusal([])],
    ['an error that is not an HTTP reply', new Error('Network Error')],
  ])('returns no refused list for %s', async (_label, failure) => {
    apiGet.mockRejectedValue(failure);

    const result = await useScriptsStore().runScript('s1');

    expect(result).toEqual({ success: false, error: (failure as Error).message });
  });
});

describe('scripts store uploadScript, refused by the firmware gate', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    apiGet.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('returns the refused controllers and no problems', async () => {
    apiGet.mockRejectedValue(firmwareRefusal());

    expect(await useScriptsStore().uploadScript('s1')).toEqual({
      success: false,
      error: 'Request failed with status code 409',
      problems: [],
      refused: [domeBelow],
    });
  });
});

// What apiService rethrows for a non-2xx answer.
function axiosError(status: number, data?: unknown) {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    isAxiosError: true,
    response: { status, data },
  });
}
