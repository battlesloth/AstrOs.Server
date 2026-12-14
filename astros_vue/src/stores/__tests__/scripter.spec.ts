import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

vi.mock('@/api/apiService', () => ({
  default: {
    get: vi.fn(),
    put: vi.fn(),
    post: vi.fn(),
  },
}));

import apiService from '@/api/apiService';
import { useScripterStore } from '../scripter';
import { useLocationStore } from '../location';
import {
  Location,
  ModuleSubType,
  ModuleType,
  ScriptChannelState,
  ScriptChannelType,
  UploadStatus,
} from '@/enums';
import type {
  ControllerLocation,
  GpioChannel,
  LocationCollection,
  MaestroChannel,
  Script,
  ScriptChannel,
  ScriptEvent,
} from '@/models';

const apiGet = apiService.get as ReturnType<typeof vi.fn>;
const apiPut = apiService.put as ReturnType<typeof vi.fn>;

const PRIOR_DEPLOY_DATE = new Date('2026-05-31T17:38:58.000Z');

function makeScript(deploymentStatus: Script['deploymentStatus']): Script {
  return {
    id: 's1',
    scriptName: 'Servo Test',
    description: '',
    lastSaved: PRIOR_DEPLOY_DATE,
    durationDS: 8,
    playlistCount: 0,
    needsRepair: false,
    deploymentStatus,
    scriptChannels: [],
  };
}

describe('scripter store markUploading', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    apiPut.mockReset();
  });

  it('marks the given locations UPLOADING and keeps their prior deployment date', () => {
    const store = useScripterStore();
    store.script = makeScript({
      [Location.BODY]: { value: UploadStatus.UPLOADED, date: PRIOR_DEPLOY_DATE },
      [Location.CORE]: { value: UploadStatus.UPLOADED, date: PRIOR_DEPLOY_DATE },
    });

    store.markUploading([Location.BODY, Location.CORE]);

    expect(store.script?.deploymentStatus[Location.BODY]).toEqual({
      value: UploadStatus.UPLOADING,
      date: PRIOR_DEPLOY_DATE,
    });
    expect(store.script?.deploymentStatus[Location.CORE]).toEqual({
      value: UploadStatus.UPLOADING,
      date: PRIOR_DEPLOY_DATE,
    });
  });

  it('adds an UPLOADING entry for a location that had none, and leaves other locations untouched', () => {
    const store = useScripterStore();
    store.script = makeScript({
      [Location.DOME]: { value: UploadStatus.UPLOADED, date: PRIOR_DEPLOY_DATE },
    });

    store.markUploading([Location.BODY]);

    expect(store.script?.deploymentStatus[Location.BODY]).toEqual({
      value: UploadStatus.UPLOADING,
      date: undefined,
    });
    expect(store.script?.deploymentStatus[Location.DOME]).toEqual({
      value: UploadStatus.UPLOADED,
      date: PRIOR_DEPLOY_DATE,
    });
  });

  it('leaves the map untouched for an empty location list', () => {
    const store = useScripterStore();
    store.script = makeScript({
      [Location.BODY]: { value: UploadStatus.UPLOADED, date: PRIOR_DEPLOY_DATE },
    });
    const before = store.script?.deploymentStatus;

    store.markUploading([]);

    expect(store.script?.deploymentStatus).toBe(before);
  });

  it('replaces the map object so shallow watchers fire', () => {
    const store = useScripterStore();
    store.script = makeScript({
      [Location.BODY]: { value: UploadStatus.UPLOADED, date: PRIOR_DEPLOY_DATE },
    });
    const before = store.script?.deploymentStatus;

    store.markUploading([Location.BODY]);

    expect(store.script?.deploymentStatus).not.toBe(before);
  });

  it('warns and does nothing when no script is loaded', () => {
    const store = useScripterStore();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(() => store.markUploading([Location.BODY])).not.toThrow();

    expect(store.script).toBeNull();
    expect(warn).toHaveBeenCalledWith('markUploading: no script loaded');
  });

  it('does not dirty a freshly saved script', async () => {
    const store = useScripterStore();
    store.script = makeScript({
      [Location.BODY]: { value: UploadStatus.UPLOADED, date: PRIOR_DEPLOY_DATE },
    });
    apiPut.mockResolvedValue({ message: 'success' });
    await store.saveScript(); // takes the dirty-tracking snapshot
    expect(store.isDirty).toBe(false);

    store.markUploading([Location.BODY, Location.CORE]);

    expect(store.isDirty).toBe(false);
  });
});

// The timeline's boxes hold the store's own event objects, and a drag or an
// edit writes to them. A swap that replaced them with copies would leave the
// boxes writing to objects Save never sends (T-025).
describe('scripter store swapChannels keeps the event objects the timeline holds', () => {
  const gpioChannel: GpioChannel = {
    id: 'gpio-ch',
    parentId: 'loc-body',
    channelName: 'QA gpio',
    enabled: true,
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
    channelNumber: 0,
    defaultHigh: false,
  };

  const relayChannel: MaestroChannel = {
    id: 'relay-ch',
    parentId: 'board-1',
    channelName: 'CH 1 Relay',
    enabled: true,
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    channelNumber: 4,
    isServo: false,
    minPos: 500,
    maxPos: 2500,
    homePos: 1500,
    inverted: false,
    releaseMs: 5000,
  };

  const body: ControllerLocation = {
    id: 'loc-body',
    locationName: Location.BODY,
    description: '',
    configFingerprint: '',
    controller: { id: 'ctl', name: 'body', address: '', fingerprint: '' },
    gpioModule: {
      idx: 0,
      id: 'gpio-mod',
      name: 'GPIO',
      locationId: 'loc-body',
      moduleType: ModuleType.GPIO,
      moduleSubType: ModuleSubType.GENERIC_GPIO,
      channels: [gpioChannel],
    },
    i2cModules: [],
    uartModules: [
      {
        idx: 1,
        id: 'maestro-mod',
        name: 'Maestro',
        locationId: 'loc-body',
        moduleType: ModuleType.UART,
        moduleSubType: ModuleSubType.MAESTRO,
        uartChannel: 2,
        baudRate: 115200,
        subModule: {
          boards: [
            {
              id: 'board-1',
              parentId: 'maestro-mod',
              boardId: 0,
              name: 'Board 1',
              channelCount: 24,
              channels: [relayChannel],
            },
          ],
        },
      },
    ],
  };

  // Only the body is set: the store loads resources for each location present.
  const locations = { bodyModule: body } as unknown as LocationCollection;

  function lane(
    id: string,
    parentModuleId: string,
    channel: GpioChannel | MaestroChannel,
    moduleChannelType: string,
    events: ScriptEvent[],
  ): ScriptChannel {
    return {
      id,
      scriptId: 's1',
      channelType: ScriptChannelType.GPIO,
      parentModuleId,
      moduleChannelId: channel.id,
      moduleChannelType,
      moduleChannel: channel,
      maxDuration: 0,
      events: Object.fromEntries(events.map((e) => [e.id, e])),
      label: null,
      channelState: ScriptChannelState.Ok,
    };
  }

  function gpioEvent(
    id: string,
    laneId: string,
    time: number,
    endTime: number | null,
  ): ScriptEvent {
    return {
      id,
      scriptChannel: laneId,
      moduleType: ModuleType.GPIO,
      moduleSubType: ModuleSubType.GENERIC_GPIO,
      time,
      endTime,
      event: endTime === null ? { setHigh: true } : { minGapMs: 20, maxGapMs: 1000 },
    };
  }

  function relaySpan(id: string, laneId: string): ScriptEvent {
    return {
      id,
      scriptChannel: laneId,
      moduleType: ModuleType.UART,
      moduleSubType: ModuleSubType.MAESTRO,
      time: 20,
      endTime: 25,
      event: {
        channel: 4,
        isServo: false,
        minGapMs: 20,
        maxGapMs: 500,
        minPos: 0,
        maxPos: 0,
        minMove: 0,
        maxMove: null,
        minSpeed: 0,
        maxSpeed: 0,
      },
    };
  }

  async function loadStore(scriptChannels: ScriptChannel[]) {
    const locationStore = useLocationStore();
    vi.spyOn(locationStore, 'loadLocationsFromApi').mockResolvedValue({
      success: true,
      data: locations,
    });
    vi.spyOn(locationStore, 'getLocationCollection').mockReturnValue(locations);
    apiGet.mockResolvedValue({ ...makeScript({}), scriptChannels });

    const store = useScripterStore();
    expect(await store.loadScripterData('s1')).toEqual({ success: true });
    return store;
  }

  // What ScripterView hands the timeline: the store's own event objects.
  const timelineEvents = (store: ReturnType<typeof useScripterStore>, laneIndex: number) =>
    Object.values(store.script!.scriptChannels[laneIndex]!.events);

  beforeEach(() => {
    setActivePinia(createPinia());
    apiGet.mockReset();
    apiPut.mockReset();
  });

  it('addChannel gives a new channel no label: the next save writes the live one (T-033)', async () => {
    const store = await loadStore([]);

    expect(store.addChannel(gpioChannel.id, ScriptChannelType.GPIO).success).toBe(true);

    expect(store.script!.scriptChannels[0]!.label).toBeNull();
  });

  it('addChannel gives a new channel the ok state (T-034)', async () => {
    const store = await loadStore([]);

    expect(store.addChannel(gpioChannel.id, ScriptChannelType.GPIO).success).toBe(true);

    expect(store.script!.scriptChannels[0]!.channelState).toBe(ScriptChannelState.Ok);
  });

  it("drops a swapped lane's label, which named its old channel (T-033)", async () => {
    const loaded = lane('lane-a', 'gpio-mod', gpioChannel, 'GpioChannel', []);
    loaded.label = { channelName: 'QA gpio', locationName: Location.BODY, moduleName: null };
    const store = await loadStore([loaded]);
    expect(store.script!.scriptChannels[0]!.label?.channelName).toBe('QA gpio');

    expect(store.swapChannels('gpio-ch', 'relay-ch', ScriptChannelType.GPIO).success).toBe(true);

    expect(store.script!.scriptChannels[0]!.moduleChannelId).toBe('relay-ch');
    expect(store.script!.scriptChannels[0]!.label).toBeNull();
  });

  it('rewrites the held objects when a lane swaps to an unused channel', async () => {
    const store = await loadStore([
      lane('lane-a', 'gpio-mod', gpioChannel, 'GpioChannel', [
        gpioEvent('p', 'lane-a', 2, null),
        gpioEvent('s', 'lane-a', 5, 10),
      ]),
    ]);
    const [point, span] = timelineEvents(store, 0);

    const result = store.swapChannels('gpio-ch', 'relay-ch', ScriptChannelType.GPIO);

    expect(result.success).toBe(true);
    const events = store.script!.scriptChannels[0]!.events;
    expect(events.p).toBe(point);
    expect(events.s).toBe(span);
    expect(span!.moduleSubType).toBe(ModuleSubType.MAESTRO);
    expect(span!.endTime).toBe(10);
    expect(span!.event).toMatchObject({ channel: 4, isServo: false, minGapMs: 20, maxGapMs: 1000 });
    expect(point!.event).toMatchObject({ channel: 4, position: 2500 });
    // The freed channel is offered again; the taken one isn't.
    expect(store.getChannelDetailsList(ScriptChannelType.GPIO, true).map((d) => d.id)).toEqual([
      'gpio-ch',
    ]);
  });

  it('brings the held objects back as they started after a swap there and back', async () => {
    const store = await loadStore([
      lane('lane-a', 'gpio-mod', gpioChannel, 'GpioChannel', [
        gpioEvent('p', 'lane-a', 2, null),
        gpioEvent('s', 'lane-a', 5, 10),
      ]),
    ]);
    const [point, span] = timelineEvents(store, 0);

    expect(store.swapChannels('gpio-ch', 'relay-ch', ScriptChannelType.GPIO).success).toBe(true);
    expect(store.swapChannels('relay-ch', 'gpio-ch', ScriptChannelType.GPIO).success).toBe(true);

    const channel = store.script!.scriptChannels[0]!;
    expect(channel.moduleChannelId).toBe('gpio-ch');
    expect(channel.events.p).toBe(point);
    expect(channel.events.s).toBe(span);
    expect(point).toEqual(gpioEvent('p', 'lane-a', 2, null));
    expect(span).toEqual(gpioEvent('s', 'lane-a', 5, 10));
  });

  // What a drag does after a swap: it writes the object its box holds.
  it('sends a move made on a held object after a swap to Save', async () => {
    const store = await loadStore([
      lane('lane-a', 'gpio-mod', gpioChannel, 'GpioChannel', [gpioEvent('s', 'lane-a', 5, 10)]),
    ]);
    const [span] = timelineEvents(store, 0);
    store.swapChannels('gpio-ch', 'relay-ch', ScriptChannelType.GPIO);
    // A copy of the body as Save sent it, not the live script.
    let sent: Script | undefined;
    apiPut.mockImplementation(async (_url: string, body: Script) => {
      sent = JSON.parse(JSON.stringify(body)) as Script;
      return { message: 'success' };
    });

    span!.time = 4;
    span!.endTime = 9;
    await store.saveScript();

    expect(apiPut).toHaveBeenCalledTimes(1);
    expect(sent!.scriptChannels[0]!.events.s).toMatchObject({
      time: 4,
      endTime: 9,
      moduleSubType: ModuleSubType.MAESTRO,
    });
  });

  it("drops both lanes' labels when two lanes trade channels (T-033)", async () => {
    const laneA = lane('lane-a', 'gpio-mod', gpioChannel, 'GpioChannel', []);
    laneA.label = { channelName: 'QA gpio', locationName: Location.BODY, moduleName: null };
    const laneB = lane('lane-b', 'maestro-mod', relayChannel, 'MaestroChannel', []);
    laneB.label = { channelName: 'Relay', locationName: Location.DOME, moduleName: 'Maestro' };
    const store = await loadStore([laneA, laneB]);
    expect(store.script!.scriptChannels.map((ch) => ch.label?.channelName)).toEqual([
      'QA gpio',
      'Relay',
    ]);

    const result = store.swapChannels('gpio-ch', 'relay-ch', ScriptChannelType.GPIO);

    expect(result.success).toBe(true);
    expect(store.script!.scriptChannels.map((ch) => ch.moduleChannelId)).toEqual([
      'relay-ch',
      'gpio-ch',
    ]);
    expect(store.script!.scriptChannels[0]!.label).toBeNull();
    expect(store.script!.scriptChannels[1]!.label).toBeNull();
  });

  it('rewrites the held objects on both lanes when two lanes trade channels', async () => {
    const store = await loadStore([
      lane('lane-a', 'gpio-mod', gpioChannel, 'GpioChannel', [gpioEvent('s', 'lane-a', 5, 10)]),
      lane('lane-b', 'maestro-mod', relayChannel, 'MaestroChannel', [relaySpan('r', 'lane-b')]),
    ]);
    const [gpioSpan] = timelineEvents(store, 0);
    const [relay] = timelineEvents(store, 1);

    const result = store.swapChannels('gpio-ch', 'relay-ch', ScriptChannelType.GPIO);

    expect(result.success).toBe(true);
    expect(store.script!.scriptChannels[0]!.events.s).toBe(gpioSpan);
    expect(store.script!.scriptChannels[1]!.events.r).toBe(relay);
    expect(gpioSpan!.moduleSubType).toBe(ModuleSubType.MAESTRO);
    expect(relay!.moduleSubType).toBe(ModuleSubType.GENERIC_GPIO);
    expect(relay!.event).toEqual({ minGapMs: 20, maxGapMs: 500 });
  });
});
