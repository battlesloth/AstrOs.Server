import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

vi.mock('@/api/apiService', () => ({ default: { get: vi.fn(), put: vi.fn() } }));

import apiService from '@/api/apiService';
import { useLocationStore } from '@/stores/location';
import { LOCATIONS } from '@/api/endpoints';
import { Location, ModuleSubType, ModuleType, ReleaseMsProblem } from '@/enums';
import type { ControllerLocation } from '@/models';

const apiPut = apiService.put as ReturnType<typeof vi.fn>;

function bodyWithMaestro(): ControllerLocation {
  return {
    id: 'body-id',
    locationName: Location.BODY,
    uartModules: [
      {
        idx: 1,
        id: 'mod-1',
        name: 'Maestro A',
        locationId: 'body-id',
        moduleType: ModuleType.UART,
        moduleSubType: ModuleSubType.MAESTRO,
        uartChannel: 2,
        baudRate: 115200,
        subModule: {
          boards: [
            {
              id: 'board-1',
              parentId: 'mod-1',
              boardId: 0,
              name: '',
              channelCount: 1,
              channels: [{ channelNumber: 0, channelName: 'Lid', releaseMs: 5000 }],
            },
          ],
        },
      },
    ],
  } as unknown as ControllerLocation;
}

function axiosError(status: number, data?: unknown) {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    isAxiosError: true,
    response: { status, data },
  });
}

const refusal = {
  message: 'invalid_release_ms',
  problems: [
    {
      code: 'RELEASE_MS_OUT_OF_RANGE',
      location: 'body',
      moduleIndex: 0,
      boardIndex: 0,
      channelIndex: 0,
    },
  ],
};

describe('location store — saveLocationsToApi', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    apiPut.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  function storeWithBody() {
    const store = useLocationStore();
    store.setLocation(Location.BODY, bodyWithMaestro());
    return store;
  }

  it('names each refused channel from what it sent', async () => {
    apiPut.mockRejectedValue(axiosError(400, refusal));

    const result = await storeWithBody().saveLocationsToApi();

    expect(result).toEqual({
      success: false,
      error: 'Request failed with status code 400',
      releaseMsProblems: [
        {
          code: ReleaseMsProblem.OutOfRange,
          location: Location.BODY,
          channel: {
            location: Location.BODY,
            moduleName: 'Maestro A',
            channelNumber: 0,
            channelName: 'Lid',
          },
        },
      ],
    });
  });

  it.each([
    ['another 400', axiosError(400, { message: 'error' })],
    ['a 500 with a refusal-shaped body', axiosError(500, refusal)],
    ['a failure without a response', new Error('Network Error')],
  ])('keeps only the error message for %s', async (_label, failure) => {
    apiPut.mockRejectedValue(failure);

    const result = await storeWithBody().saveLocationsToApi();

    expect(result).toEqual({ success: false, error: failure.message });
  });

  it('answers success when the save is accepted', async () => {
    apiPut.mockResolvedValue({ message: 'success' });

    expect(await storeWithBody().saveLocationsToApi()).toEqual({ success: true });
  });

  it('sends every location', async () => {
    apiPut.mockResolvedValue({ message: 'success' });

    await storeWithBody().saveLocationsToApi();

    expect(apiPut).toHaveBeenCalledWith(LOCATIONS, {
      coreModule: null,
      domeModule: null,
      bodyModule: bodyWithMaestro(),
    });
  });

  it('names a refused channel as it was sent, despite edits during the request', async () => {
    const store = storeWithBody();
    apiPut.mockImplementation(async () => {
      store.bodyLocation!.uartModules[0]!.name = 'Renamed meanwhile';
      throw axiosError(400, refusal);
    });

    const result = await store.saveLocationsToApi();

    expect(result.success === false && result.releaseMsProblems?.[0]?.channel?.moduleName).toBe(
      'Maestro A',
    );
  });
});
