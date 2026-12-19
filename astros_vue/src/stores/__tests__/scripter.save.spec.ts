import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

vi.mock('@/api/apiService', () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));

import apiService from '@/api/apiService';
import { SCRIPTS } from '@/api/endpoints';
import {
  Location,
  ModuleSubType,
  ModuleType,
  ScriptChannelState,
  ScriptChannelType,
  UploadStatus,
} from '@/enums';
import type { GpioChannel, LocationCollection, Script, ScriptStatus } from '@/models';
import { useLocationStore } from '@/stores/location';
import { useScripterStore } from '@/stores/scripter';

const apiGet = apiService.get as ReturnType<typeof vi.fn>;
const apiPut = apiService.put as ReturnType<typeof vi.fn>;

const gpio: GpioChannel = {
  id: 'gpio-1',
  parentId: 'gpio-module',
  channelNumber: 1,
  channelName: 'Holo light',
  enabled: true,
  defaultHigh: false,
  moduleType: ModuleType.GPIO,
  moduleSubType: ModuleSubType.GENERIC_GPIO,
};

// One light, with an event at 3 s.
const script = (id: string): Script => ({
  id,
  scriptName: `Script ${id}`,
  description: '',
  lastSaved: new Date('2026-12-01T00:00:00Z'),
  durationDS: 30,
  playlistCount: 0,
  deploymentStatus: {},
  needsRepair: false,
  scriptChannels: [
    {
      id: 'lane',
      scriptId: id,
      channelType: ScriptChannelType.GPIO,
      parentModuleId: 'gpio-module',
      moduleChannelId: gpio.id,
      moduleChannelType: 'GpioChannel',
      moduleChannel: { ...gpio },
      maxDuration: 0,
      label: null,
      channelState: ScriptChannelState.Ok,
      events: {
        e: {
          id: 'e',
          scriptChannel: 'lane',
          moduleType: ModuleType.GPIO,
          moduleSubType: ModuleSubType.GENERIC_GPIO,
          time: 3,
          endTime: null,
          event: { setHigh: true },
        },
      },
    },
  ],
});

function mockLocations() {
  const none = {} as LocationCollection;
  const locationStore = useLocationStore();
  vi.spyOn(locationStore, 'loadLocationsFromApi').mockResolvedValue({ success: true, data: none });
  vi.spyOn(locationStore, 'getLocationCollection').mockReturnValue(none);
}

async function open(id: string) {
  const store = useScripterStore();
  apiGet.mockResolvedValueOnce(JSON.parse(JSON.stringify(script(id))));
  expect(await store.loadScripterData(id)).toEqual({ success: true });
  return store;
}

// What a drag does: it writes the store's own event.
const moveEvent = (store: ReturnType<typeof useScripterStore>, time: number) => {
  store.script!.scriptChannels[0]!.events['e']!.time = time;
};

function heldPut() {
  let done!: () => void;
  apiPut.mockImplementationOnce(
    () => new Promise((resolve) => (done = () => resolve({ message: 'success' }))),
  );
  return () => done();
}

describe('scripter store: what a save leaves unsaved (T-051)', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    apiGet.mockReset();
    apiPut.mockReset();
    mockLocations();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('nothing, with no edit while it ran', async () => {
    const store = await open('s1');
    expect(store.isDirty).toBe(false);
    moveEvent(store, 5);
    expect(store.isDirty).toBe(true);
    const finish = heldPut();

    const saved = store.saveScript();
    expect(store.isDirty).toBe(true);
    finish();

    expect(await saved).toEqual({ success: true });
    expect(apiPut).toHaveBeenCalledWith(SCRIPTS, store.script);
    expect(store.isDirty).toBe(false);
    // back where it was before the save is a change now
    moveEvent(store, 3);
    expect(store.isDirty).toBe(true);
  });

  it('an edit made while it ran, until the next save', async () => {
    const store = await open('s1');
    moveEvent(store, 5);
    const finish = heldPut();

    const saved = store.saveScript();
    moveEvent(store, 8);
    finish();

    expect(await saved).toEqual({ success: true });
    expect(store.isDirty).toBe(true);
    // what was sent is what counts as saved
    moveEvent(store, 5);
    expect(store.isDirty).toBe(false);

    moveEvent(store, 8);
    apiPut.mockResolvedValueOnce({ message: 'success' });
    await store.saveScript();
    expect(store.isDirty).toBe(false);
  });

  it.each([
    ['is refused', () => Promise.reject(new Error('500'))],
    ['answers something else', () => Promise.resolve({ message: 'nope' })],
  ])('everything, when it %s', async (_name, answer) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = await open('s1');
    moveEvent(store, 5);
    apiPut.mockImplementationOnce(answer);

    expect(await store.saveScript()).toMatchObject({ success: false });

    expect(store.isDirty).toBe(true);
    moveEvent(store, 3);
    expect(store.isDirty).toBe(false);
  });

  // They write to the script too, and must not cost it its identity.
  it('nothing, when upload statuses came in while it ran', async () => {
    const store = await open('s1');
    moveEvent(store, 5);
    const finish = heldPut();
    const saved = store.saveScript();

    store.markUploading([Location.BODY]);
    store.updateScriptStatus({
      scriptId: 's1',
      locationId: Location.BODY,
      status: UploadStatus.UPLOADED,
      date: new Date(),
    } as ScriptStatus);
    finish();
    await saved;

    expect(store.isDirty).toBe(false);
  });

  // The same script opened again is a new load, whatever its GET found: the
  // script as it was before the save, if that answer came first.
  it.each(['s1', 's2'])('as it found it, when it ends after %s was opened', async (opened) => {
    const store = await open('s1');
    moveEvent(store, 5);
    const finish = heldPut();
    const saved = store.saveScript();

    await open(opened);
    finish();
    await saved;

    expect(store.isDirty).toBe(false);
    moveEvent(store, 5);
    expect(store.isDirty).toBe(true);
  });
});

// The store outlives a visit: a script left with its changes discarded is
// still in it when the next one opens.
describe('scripter store: opening a script lets go of the one before (T-051)', () => {
  const never = () => new Promise<never>(() => undefined);

  beforeEach(() => {
    setActivePinia(createPinia());
    apiGet.mockReset();
    mockLocations();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['another', (store: ReturnType<typeof useScripterStore>) => store.loadScripterData('s2')],
    ['a new one', (store: ReturnType<typeof useScripterStore>) => store.createNewScript()],
  ])('at once, for %s still loading', async (_name, load) => {
    const store = await open('s1');
    moveEvent(store, 5);
    vi.spyOn(useLocationStore(), 'loadLocationsFromApi').mockImplementation(never);

    void load(store);

    expect(store.script).toBeNull();
    expect(store.isDirty).toBe(false);
  });

  it('and a new script has nothing unsaved until it is touched', async () => {
    const store = useScripterStore();
    expect(await store.createNewScript()).toEqual({ success: true });
    expect(store.isDirty).toBe(false);

    store.script!.scriptName = 'Wave';
    expect(store.isDirty).toBe(true);
  });
});
