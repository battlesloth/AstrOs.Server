import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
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
import { moduleChannelTypeFromSubType } from '@/models';
import {
  KangarooAction,
  Location,
  ModuleSubType,
  ModuleType,
  ScriptChannelState,
  ScriptChannelType,
} from '@/enums';
import type {
  BaseChannel,
  ControllerLocation,
  GpioChannel,
  I2cModule,
  LocationCollection,
  MaestroChannel,
  ModuleChannelType,
  RepairChoice,
  Script,
  ScriptChannel,
  ScriptChannelLabel,
  ScriptEvent,
  UartModule,
} from '@/models';

const apiGet = apiService.get as ReturnType<typeof vi.fn>;

type Store = ReturnType<typeof useScripterStore>;

// ── Channels and locations ──────────────────────────────────────────────

function gpioCh(
  id: string,
  locationId: string,
  channelNumber: number,
  enabled = true,
): GpioChannel {
  return {
    id,
    parentId: locationId,
    channelName: id,
    enabled,
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
    channelNumber,
    defaultHigh: false,
  };
}

function maestroCh(
  id: string,
  channelNumber: number,
  isServo: boolean,
  enabled = true,
): MaestroChannel {
  return {
    id,
    parentId: 'board',
    channelName: id,
    enabled,
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    channelNumber,
    isServo,
    minPos: 500,
    maxPos: 2500,
    homePos: 1500,
    inverted: false,
    releaseMs: 0,
  };
}

function controllerLocation(
  id: string,
  name: Location,
  gpio: GpioChannel[],
  maestro: MaestroChannel[],
): ControllerLocation {
  return {
    id,
    locationName: name,
    description: '',
    configFingerprint: '',
    controller: { id: `ctl-${name}`, name, address: '', fingerprint: '' },
    gpioModule: {
      idx: 0,
      id: `gpio-${name}`,
      name: 'GPIO',
      locationId: id,
      moduleType: ModuleType.GPIO,
      moduleSubType: ModuleSubType.GENERIC_GPIO,
      channels: gpio,
    },
    i2cModules: [],
    uartModules:
      maestro.length === 0
        ? []
        : [
            {
              idx: 1,
              id: `maestro-${name}`,
              name: 'Maestro',
              locationId: id,
              moduleType: ModuleType.UART,
              moduleSubType: ModuleSubType.MAESTRO,
              uartChannel: 2,
              baudRate: 115200,
              subModule: {
                boards: [
                  {
                    id: `board-${name}`,
                    parentId: `maestro-${name}`,
                    boardId: 0,
                    name: 'Board 1',
                    channelCount: 24,
                    channels: maestro,
                  },
                ],
              },
            },
          ],
  };
}

// Body: two ESP GPIO channels (and one turned off), and a Maestro whose
// channel 7 is turned off, channel 8 was a servo (now digital) and channel 9
// was digital (now a servo). Core: one GPIO channel. Dome: one servo.
function locations(): LocationCollection {
  return {
    bodyModule: controllerLocation(
      'loc-body',
      Location.BODY,
      [
        gpioCh('gpio-b0', 'loc-body', 0),
        gpioCh('gpio-b1', 'loc-body', 1),
        gpioCh('gpio-off', 'loc-body', 2, false),
      ],
      [
        maestroCh('m-relay', 0, false),
        maestroCh('m-pan', 1, true),
        maestroCh('m-free-servo', 5, true),
        maestroCh('m-free-digital', 6, false),
        maestroCh('m-off', 7, true, false),
        maestroCh('m-switched', 8, false),
        maestroCh('m-now-servo', 9, true),
      ],
    ),
    coreModule: controllerLocation(
      'loc-core',
      Location.CORE,
      [gpioCh('gpio-c0', 'loc-core', 0)],
      [],
    ),
    domeModule: controllerLocation('loc-dome', Location.DOME, [], [maestroCh('d-servo', 0, true)]),
  } as unknown as LocationCollection;
}

// What the API sends as a missing lane's moduleChannel (T-034).
const PLACEHOLDER: BaseChannel = {
  id: '',
  parentId: '',
  channelName: '',
  enabled: false,
  moduleType: ModuleType.NONE,
  moduleSubType: ModuleSubType.NONE,
};

// ── Lanes and events ────────────────────────────────────────────────────

function gpioPoint(id: string, lane: string, time: number): ScriptEvent {
  return {
    id,
    scriptChannel: lane,
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
    time,
    endTime: null,
    event: { setHigh: true },
  };
}

function gpioSpan(id: string, lane: string, time: number, endTime: number): ScriptEvent {
  return {
    id,
    scriptChannel: lane,
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
    time,
    endTime,
    event: { minGapMs: 20, maxGapMs: 1000 },
  };
}

function maestroPoint(id: string, lane: string, channel: number, isServo: boolean): ScriptEvent {
  return {
    id,
    scriptChannel: lane,
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    time: 10,
    endTime: null,
    event: { channel, isServo, position: 2500, speed: 0, acceleration: 0 },
  };
}

function maestroSpan(id: string, lane: string, channel: number, isServo: boolean): ScriptEvent {
  return {
    id,
    scriptChannel: lane,
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    time: 30,
    endTime: 45,
    event: {
      channel,
      isServo,
      minGapMs: 20,
      maxGapMs: 500,
      minPos: isServo ? 10 : 0,
      maxPos: isServo ? 90 : 0,
      minMove: 0,
      maxMove: null,
      minSpeed: 0,
      maxSpeed: 0,
    },
  };
}

function label(
  channelName: string,
  locationName: ScriptChannelLabel['locationName'],
): ScriptChannelLabel {
  return { channelName, locationName, moduleName: null };
}

function lane(
  id: string,
  channelType: ScriptChannelType,
  moduleChannelId: string,
  moduleChannel: ModuleChannelType,
  channelState: ScriptChannelState,
  laneLabel: ScriptChannelLabel | null,
  events: ScriptEvent[] = [],
  // a missing lane's stored module_channel_type: its moduleChannel is the placeholder
  storedType?: string,
): ScriptChannel {
  return {
    id,
    scriptId: 's1',
    channelType,
    parentModuleId: 'stored-module',
    moduleChannelId,
    moduleChannelType: storedType ?? moduleChannelTypeFromSubType(moduleChannel.moduleSubType),
    moduleChannel,
    maxDuration: 0,
    events: Object.fromEntries(events.map((e) => [e.id, e])),
    label: laneLabel,
    channelState,
  };
}

// Two healthy lanes and five broken ones. Each missing lane's moduleChannel is
// a placeholder with the id '', as the API sends it.
function lanes(): ScriptChannel[] {
  return [
    lane(
      'lane-ok-gpio',
      ScriptChannelType.GPIO,
      'gpio-b0',
      gpioCh('gpio-b0', 'loc-body', 0),
      ScriptChannelState.Ok,
      label('QA gpio', Location.BODY),
    ),
    lane(
      'lane-ok-pan',
      ScriptChannelType.SERVO,
      'm-pan',
      maestroCh('m-pan', 1, true),
      ScriptChannelState.Ok,
      label('Right Pan', Location.BODY),
    ),
    lane(
      'lane-disabled',
      ScriptChannelType.SERVO,
      'm-off',
      maestroCh('m-off', 7, true, false),
      ScriptChannelState.Disabled,
      label('Channel 7', Location.BODY),
      [maestroPoint('e-disabled', 'lane-disabled', 7, true)],
    ),
    lane(
      'lane-switched',
      ScriptChannelType.SERVO,
      'm-switched',
      maestroCh('m-switched', 8, false),
      ScriptChannelState.TypeChanged,
      label('Head Tilt', Location.BODY),
      [maestroPoint('e-switched', 'lane-switched', 8, true)],
    ),
    lane(
      'lane-relay',
      ScriptChannelType.GPIO,
      'm-now-servo',
      maestroCh('m-now-servo', 9, true),
      ScriptChannelState.TypeChanged,
      label('Relay', Location.BODY),
      [maestroPoint('e-relay', 'lane-relay', 9, false)],
    ),
    lane(
      'lane-light',
      ScriptChannelType.GPIO,
      'gone-light',
      PLACEHOLDER,
      ScriptChannelState.Missing,
      label('Periscope Light', Location.DOME),
      [gpioPoint('e-light-point', 'lane-light', 5), gpioSpan('e-light-span', 'lane-light', 20, 40)],
      'GpioChannel',
    ),
    lane(
      'lane-arm',
      ScriptChannelType.SERVO,
      'gone-arm',
      PLACEHOLDER,
      ScriptChannelState.Missing,
      null,
      [maestroPoint('e-arm', 'lane-arm', 3, true)],
      'MaestroChannel',
    ),
  ];
}

// lanes() plus a disabled lane whose servo was turned off between the
// scripter's two reads (the locations, then the script): the list has it, free.
function withRacedLane(): ScriptChannel[] {
  return [
    ...lanes(),
    lane(
      'lane-raced',
      ScriptChannelType.SERVO,
      'm-free-servo',
      maestroCh('m-free-servo', 5, true, false),
      ScriptChannelState.Disabled,
      label('Raced', Location.BODY),
    ),
  ];
}

const VALID: RepairChoice[] = [
  { scriptChannelId: 'lane-disabled', action: 'reassign', resourceId: 'm-free-servo' },
  { scriptChannelId: 'lane-switched', action: 'remove' },
  { scriptChannelId: 'lane-relay', action: 'reassign', resourceId: 'gpio-b1' },
  { scriptChannelId: 'lane-light', action: 'reassign', resourceId: 'm-free-digital' },
  { scriptChannelId: 'lane-arm', action: 'reassign', resourceId: 'd-servo' },
];

function scriptWith(scriptChannels: ScriptChannel[]): Script {
  return {
    id: 's1',
    scriptName: 'Repair',
    description: '',
    lastSaved: new Date('2026-12-01T00:00:00Z'),
    durationDS: 50,
    playlistCount: 0,
    deploymentStatus: {},
    scriptChannels,
    // as the API sends it
    needsRepair: scriptChannels.some((ch) => ch.channelState !== ScriptChannelState.Ok),
  };
}

// As the API sends a script: plain objects, a fresh placeholder for each
// missing lane.
const fromApi = (s: Script): Script => JSON.parse(JSON.stringify(s));

function mockLocations() {
  const locationStore = useLocationStore();
  const collection = locations();
  vi.spyOn(locationStore, 'loadLocationsFromApi').mockResolvedValue({
    success: true,
    data: collection,
  });
  vi.spyOn(locationStore, 'getLocationCollection').mockReturnValue(collection);
}

async function loadStore(scriptChannels: ScriptChannel[] = lanes()): Promise<Store> {
  mockLocations();
  apiGet.mockResolvedValue(fromApi(scriptWith(scriptChannels)));

  const store = useScripterStore();
  expect(await store.loadScripterData('s1')).toEqual({ success: true });
  return store;
}

const channel = (store: Store, id: string) =>
  store.script!.scriptChannels.find((ch) => ch.id === id)!;

function availability(store: Store, type: ScriptChannelType, id: string): boolean | undefined {
  return store.getChannelDetailsList(type, false).find((d) => d.id === id)?.available;
}

// Everything a refused applyRepairs must leave alone.
function observed(store: Store): string {
  const resources = [ScriptChannelType.SERVO, ScriptChannelType.GPIO].flatMap((type) =>
    store.getChannelDetailsList(type, false).map((d) => `${type}:${d.id}:${d.available}`),
  );
  return JSON.stringify({
    channels: store.script!.scriptChannels,
    resources,
    broken: store.brokenChannels.map((ch) => ch.id),
  });
}

describe('scripter store: a script with broken channels (T-035)', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    apiGet.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads a script with a disabled, a type-changed and a missing lane, clean', async () => {
    const store = await loadStore(withRacedLane());

    expect(store.script!.scriptChannels).toHaveLength(8);
    expect(store.isDirty).toBe(false);
    // only the healthy lanes hold their channels
    expect(availability(store, ScriptChannelType.GPIO, 'gpio-b0')).toBe(false);
    expect(availability(store, ScriptChannelType.SERVO, 'm-pan')).toBe(false);
    // a disabled lane's servo, listed under its own type: free
    expect(availability(store, ScriptChannelType.SERVO, 'm-free-servo')).toBe(true);
    // type-changed lanes' channels, listed under the other type: free
    expect(availability(store, ScriptChannelType.GPIO, 'm-switched')).toBe(true);
    expect(availability(store, ScriptChannelType.SERVO, 'm-now-servo')).toBe(true);
  });

  it('takes a fresh snapshot when a broken script loads after another script (T-034’s prompt loop)', async () => {
    mockLocations();
    const store = useScripterStore();
    // a new script takes its own snapshot, which the load must replace
    expect(await store.createNewScript()).toEqual({ success: true });
    apiGet.mockResolvedValue(fromApi(scriptWith(lanes())));

    expect(await store.loadScripterData('s1')).toEqual({ success: true });

    expect(store.script!.scriptChannels).toHaveLength(7);
    expect(store.isDirty).toBe(false);
  });

  it('a failed load leaves no earlier script or snapshot to prompt about', async () => {
    const store = await loadStore();
    expect(store.applyRepairs(VALID)).toEqual({ success: true });
    expect(store.isDirty).toBe(true);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    apiGet.mockRejectedValue(new Error('Request failed with status code 500'));

    expect(await store.loadScripterData('s2')).toEqual({
      success: false,
      error: 'Request failed with status code 500',
    });

    expect(store.script).toBeNull();
    expect(store.isDirty).toBe(false);
  });

  // The throw comes once the script is in the store.
  it('an answer that can’t be used leaves no half-loaded script', async () => {
    mockLocations();
    const store = useScripterStore();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    apiGet.mockResolvedValue({ id: 's1', scriptName: 'No channels' });

    expect((await store.loadScripterData('s1')).success).toBe(false);

    expect(store.script).toBeNull();
    expect(store.isDirty).toBe(false);
  });

  it('a failed new script leaves no earlier script or snapshot to prompt about', async () => {
    const store = await loadStore();
    expect(store.applyRepairs(VALID)).toEqual({ success: true });
    expect(store.isDirty).toBe(true);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(useLocationStore(), 'loadLocationsFromApi').mockResolvedValue({
      success: false,
      error: 'down',
    });

    expect((await store.createNewScript()).success).toBe(false);

    expect(store.script).toBeNull();
    expect(store.isDirty).toBe(false);
  });

  it('a script with nothing broken has no broken channels, and an empty apply changes nothing', async () => {
    const store = await loadStore(
      lanes().filter((ch) => ch.channelState === ScriptChannelState.Ok),
    );
    const before = observed(store);

    expect(store.brokenChannels).toEqual([]);
    expect(store.applyRepairs([])).toEqual({ success: true });

    expect(observed(store)).toBe(before);
    expect(store.isDirty).toBe(false);
  });

  it('brokenChannels orders by location, then name, then id; no location and no label last', () => {
    const store = useScripterStore();
    const broken = (id: string, l: ScriptChannelLabel | null) =>
      lane(id, ScriptChannelType.GPIO, id, PLACEHOLDER, ScriptChannelState.Missing, l);
    store.script = scriptWith([
      broken('n-none-b', null),
      broken('n-dome', label('Zeta', Location.DOME)),
      broken('n-body-beta', label('Beta', Location.BODY)),
      broken('n-noloc', label('Alpha', null)),
      lane('n-ok', ScriptChannelType.GPIO, 'x', PLACEHOLDER, ScriptChannelState.Ok, null),
      broken('n-core', label('Gamma', Location.CORE)),
      broken('n-body-z', label('Alpha', Location.BODY)),
      broken('n-body-y', label('Alpha', Location.BODY)),
      broken('n-none-a', null),
    ]);

    expect(store.brokenChannels.map((ch) => ch.id)).toEqual([
      'n-body-y',
      'n-body-z',
      'n-body-beta',
      'n-core',
      'n-dome',
      'n-noloc',
      'n-none-a',
      'n-none-b',
    ]);
  });

  it('brokenChannels sorts an empty channel name as no name: after its location’s named lanes, then by id (T-036)', () => {
    const store = useScripterStore();
    const broken = (id: string, l: ScriptChannelLabel | null) =>
      lane(id, ScriptChannelType.GPIO, id, PLACEHOLDER, ScriptChannelState.Missing, l);
    store.script = scriptWith([
      broken('e-body-empty-b', label('', Location.BODY)),
      broken('e-core', label('Alpha', Location.CORE)),
      broken('e-body-zeta', label('Zeta', Location.BODY)),
      broken('e-body-empty-a', label('', Location.BODY)),
      broken('e-body-alpha', label('Alpha', Location.BODY)),
    ]);

    expect(store.brokenChannels.map((ch) => ch.id)).toEqual([
      'e-body-alpha',
      'e-body-zeta',
      'e-body-empty-a',
      'e-body-empty-b',
      'e-core',
    ]);
  });

  it('brokenChannels lists every lane whose state is not ok, of every kind', async () => {
    const store = await loadStore();

    expect(store.brokenChannels.map((ch) => ch.id).sort()).toEqual([
      'lane-arm',
      'lane-disabled',
      'lane-light',
      'lane-relay',
      'lane-switched',
    ]);
  });

  describe('repairTargets', () => {
    const ids = (targets: { id: string }[]) => targets.map((t) => t.id).sort();

    it("offers the free channels of the lane's type at every location, Maestro digital ones for a GPIO lane", async () => {
      const store = await loadStore();

      // gpio-b0 is held by a healthy lane, gpio-off is turned off; m-switched
      // is free: its type-changed lane is a servo lane, and the list has the
      // channel as GPIO
      expect(ids(store.repairTargets('lane-light', []))).toEqual([
        'gpio-b1',
        'gpio-c0',
        'm-free-digital',
        'm-relay',
        'm-switched',
      ]);
    });

    it('offers ESP GPIO channels for a GPIO lane on a Maestro channel', async () => {
      const store = await loadStore();

      expect(ids(store.repairTargets('lane-relay', []))).toEqual(
        expect.arrayContaining(['gpio-b1', 'gpio-c0']),
      );
    });

    it('offers free servos for a servo lane, at every location', async () => {
      const store = await loadStore();

      expect(ids(store.repairTargets('lane-arm', []))).toEqual([
        'd-servo',
        'm-free-servo',
        'm-now-servo',
      ]);
    });

    it('leaves out the excluded ids, and gives nothing for an unknown lane', async () => {
      const store = await loadStore();

      expect(ids(store.repairTargets('lane-light', ['m-relay', 'gpio-c0']))).toEqual([
        'gpio-b1',
        'm-free-digital',
        'm-switched',
      ]);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      expect(store.repairTargets('nope', [])).toEqual([]);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("'nope'"));
    });
  });

  describe('swapChannels sets a broken lane aside', () => {
    it("swaps onto a broken lane's listed channel as onto an unused one, and leaves the broken lane", async () => {
      const store = await loadStore();

      // m-switched is listed as GPIO and free; lane-switched (a servo lane) points at it
      expect(store.swapChannels('gpio-b0', 'm-switched', ScriptChannelType.GPIO).success).toBe(
        true,
      );

      expect(channel(store, 'lane-ok-gpio').moduleChannelId).toBe('m-switched');
      expect(channel(store, 'lane-switched')).toMatchObject({
        moduleChannelId: 'm-switched',
        channelType: ScriptChannelType.SERVO,
        channelState: ScriptChannelState.TypeChanged,
      });
      expect(channel(store, 'lane-switched').events['e-switched']).toMatchObject({
        moduleSubType: ModuleSubType.MAESTRO,
        event: { isServo: true, position: 2500 },
      });
      expect(availability(store, ScriptChannelType.GPIO, 'm-switched')).toBe(false);
      expect(availability(store, ScriptChannelType.GPIO, 'gpio-b0')).toBe(true);
    });

    it('gives a broken lane no resource to swap from, though a healthy lane holds its channel', async () => {
      const store = await loadStore(withRacedLane());
      const added = store.addChannel('m-free-servo', ScriptChannelType.SERVO);
      expect(added.success).toBe(true);

      expect(store.getResourceIdByChannelId('lane-raced')).toEqual({ success: false });
      expect(store.getResourceIdByChannelId(added.id)).toEqual({
        success: true,
        resourceId: 'm-free-servo',
      });
    });

    it('swaps the healthy lane on a channel, not a broken lane that also points at it', async () => {
      const store = await loadStore(withRacedLane());
      const added = store.addChannel('m-free-servo', ScriptChannelType.SERVO);
      expect(added.success).toBe(true);

      expect(store.swapChannels('m-free-servo', 'd-servo', ScriptChannelType.SERVO).success).toBe(
        true,
      );

      expect(channel(store, added.id).moduleChannelId).toBe('d-servo');
      expect(channel(store, 'lane-raced')).toMatchObject({
        moduleChannelId: 'm-free-servo',
        channelState: ScriptChannelState.Disabled,
      });
      expect(availability(store, ScriptChannelType.SERVO, 'd-servo')).toBe(false);
      expect(availability(store, ScriptChannelType.SERVO, 'm-free-servo')).toBe(true);
    });
  });

  describe('removeChannel', () => {
    it('frees the channel a healthy lane held', async () => {
      const store = await loadStore();

      store.removeChannel('lane-ok-pan');

      expect(availability(store, ScriptChannelType.SERVO, 'm-pan')).toBe(true);
    });

    it('frees nothing for a broken lane, though its channel is listed and another lane now holds it', async () => {
      const store = await loadStore(withRacedLane());
      expect(availability(store, ScriptChannelType.SERVO, 'm-free-servo')).toBe(true);
      expect(store.addChannel('m-free-servo', ScriptChannelType.SERVO).success).toBe(true);

      store.removeChannel('lane-raced');

      expect(store.script!.scriptChannels.some((ch) => ch.id === 'lane-raced')).toBe(false);
      expect(availability(store, ScriptChannelType.SERVO, 'm-free-servo')).toBe(false);
    });
  });

  it('applyRepairs refuses when no script is loaded', () => {
    expect(useScripterStore().applyRepairs([])).toEqual({
      success: false,
      error: 'No script loaded.',
    });
  });

  describe('applyRepairs refuses, and changes nothing', () => {
    // The failing choice comes after valid ones, so applying each choice as
    // it's checked would show.
    const firstFour = VALID.slice(0, 4);
    const cases: [string, RepairChoice[], RegExp][] = [
      ['a broken lane with no choice', firstFour, /No choice for broken channel 'lane-arm'/],
      [
        'a choice for an ok lane',
        [...VALID, { scriptChannelId: 'lane-ok-pan', action: 'remove' }],
        /No broken channel 'lane-ok-pan'/,
      ],
      [
        'a choice for an unknown lane',
        [...VALID, { scriptChannelId: 'nope', action: 'remove' }],
        /No broken channel 'nope'/,
      ],
      [
        'two choices for one lane',
        [...VALID, { scriptChannelId: 'lane-switched', action: 'remove' }],
        /Two choices for channel 'lane-switched'/,
      ],
      [
        'a target that is not listed (turned off)',
        [...firstFour, { scriptChannelId: 'lane-arm', action: 'reassign', resourceId: 'm-off' }],
        /'m-off' isn't free/,
      ],
      [
        'a target of another type',
        [...firstFour, { scriptChannelId: 'lane-arm', action: 'reassign', resourceId: 'gpio-c0' }],
        /'gpio-c0' isn't free/,
      ],
      [
        'a target a healthy lane holds',
        [...firstFour, { scriptChannelId: 'lane-arm', action: 'reassign', resourceId: 'm-pan' }],
        /'m-pan' isn't free/,
      ],
      [
        'a target picked twice',
        [
          ...firstFour,
          { scriptChannelId: 'lane-arm', action: 'reassign', resourceId: 'm-free-servo' },
        ],
        /'m-free-servo' is picked twice/,
      ],
      [
        'an action that is neither (only an untyped caller sends one)',
        [
          ...firstFour,
          { scriptChannelId: 'lane-arm', action: 'rename' } as unknown as RepairChoice,
        ],
        /Unknown repair action for channel 'lane-arm'/,
      ],
    ];

    it.each(cases)('%s', async (_name, choices, reason) => {
      const store = await loadStore();
      const before = observed(store);

      expect(store.applyRepairs(choices)).toEqual({
        success: false,
        error: expect.stringMatching(reason),
      });

      expect(observed(store)).toBe(before);
      expect(store.isDirty).toBe(false);
    });

    it('an event the converter refuses (a span with no payload, only a hand edit makes one)', async () => {
      const broken = lanes();
      const light = broken.find((ch) => ch.id === 'lane-light')!;
      light.events['e-light-span']!.event = null as unknown as ScriptEvent['event'];
      const store = await loadStore(broken);
      const before = observed(store);
      const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      expect(store.applyRepairs(VALID)).toEqual({
        success: false,
        error: expect.stringMatching(/The events of channel 'lane-light' can't move/),
      });
      expect(logged).toHaveBeenCalledWith(
        'applyRepairs: event conversion refused',
        { scriptChannelId: 'lane-light', target: 'm-free-digital' },
        expect.any(Error),
      );

      expect(observed(store)).toBe(before);
      expect(channel(store, 'lane-light').events['e-light-point']!.moduleSubType).toBe(
        ModuleSubType.GENERIC_GPIO,
      );
    });
  });

  describe('applyRepairs called again', () => {
    it('applies a corrected set after a refusal', async () => {
      const store = await loadStore();
      const firstFour = VALID.slice(0, 4);

      expect(
        store.applyRepairs([
          ...firstFour,
          { scriptChannelId: 'lane-arm', action: 'reassign', resourceId: 'm-pan' },
        ]).success,
      ).toBe(false);

      expect(store.applyRepairs(VALID)).toEqual({ success: true });
      expect(store.brokenChannels).toEqual([]);
    });

    it('refuses the same set again after it applied, and changes nothing', async () => {
      const store = await loadStore();
      expect(store.applyRepairs(VALID)).toEqual({ success: true });
      const after = observed(store);

      expect(store.applyRepairs(VALID).success).toBe(false);

      expect(observed(store)).toBe(after);
    });
  });

  describe('applyRepairs applies every choice', () => {
    it('removes every broken lane, adjacent ones included', async () => {
      const store = await loadStore();
      const resourcesBefore = JSON.parse(observed(store)).resources;

      expect(
        store.applyRepairs(
          store.brokenChannels.map((ch) => ({ scriptChannelId: ch.id, action: 'remove' as const })),
        ),
      ).toEqual({ success: true });

      expect(store.script!.scriptChannels.map((ch) => ch.id)).toEqual([
        'lane-ok-gpio',
        'lane-ok-pan',
      ]);
      expect(store.brokenChannels).toEqual([]);
      expect(JSON.parse(observed(store)).resources).toEqual(resourcesBefore);
      expect(store.isDirty).toBe(true);
    });

    it('reassigns a lane with no events onto a channel of another sub-type', async () => {
      const empty = lanes();
      empty.find((ch) => ch.id === 'lane-light')!.events = {};
      const store = await loadStore(empty);

      expect(store.applyRepairs(VALID)).toEqual({ success: true });

      expect(channel(store, 'lane-light')).toMatchObject({
        moduleChannelId: 'm-free-digital',
        channelState: ScriptChannelState.Ok,
        events: {},
      });
      expect(availability(store, ScriptChannelType.GPIO, 'm-free-digital')).toBe(false);
    });

    it("keeps a servo lane's servo span as it is on a move to another servo", async () => {
      const spans = lanes();
      spans.find((ch) => ch.id === 'lane-arm')!.events['e-arm-span'] = maestroSpan(
        'e-arm-span',
        'lane-arm',
        3,
        true,
      );
      const store = await loadStore(spans);

      expect(store.applyRepairs(VALID)).toEqual({ success: true });

      expect(channel(store, 'lane-arm').events['e-arm-span']).toMatchObject({
        moduleSubType: ModuleSubType.MAESTRO,
        time: 30,
        endTime: 45,
        event: { isServo: true, minPos: 10, maxPos: 90 },
      });
    });

    it("converts a type-changed GPIO lane's digital span onto an ESP GPIO channel", async () => {
      const spans = lanes();
      spans.find((ch) => ch.id === 'lane-relay')!.events['e-relay-span'] = maestroSpan(
        'e-relay-span',
        'lane-relay',
        9,
        false,
      );
      const store = await loadStore(spans);

      expect(store.applyRepairs(VALID)).toEqual({ success: true });

      expect(channel(store, 'lane-relay').events['e-relay-span']).toMatchObject({
        moduleType: ModuleType.GPIO,
        moduleSubType: ModuleSubType.GENERIC_GPIO,
        time: 30,
        endTime: 45,
        event: { minGapMs: 20, maxGapMs: 500 },
      });
    });

    it('removes a lane and its events', async () => {
      const store = await loadStore();

      expect(store.applyRepairs(VALID)).toEqual({ success: true });

      expect(store.script!.scriptChannels.map((ch) => ch.id)).toEqual([
        'lane-ok-gpio',
        'lane-ok-pan',
        'lane-disabled',
        'lane-relay',
        'lane-light',
        'lane-arm',
      ]);
    });

    it('reassigns a lane: keeps its id and type, takes the target, ends ok with no label, holds the target', async () => {
      const store = await loadStore();

      expect(store.applyRepairs(VALID)).toEqual({ success: true });

      const repaired = channel(store, 'lane-disabled');
      expect(repaired).toMatchObject({
        id: 'lane-disabled',
        channelType: ScriptChannelType.SERVO,
        parentModuleId: 'maestro-body',
        moduleChannelId: 'm-free-servo',
        moduleChannelType: 'MaestroChannel',
        channelState: ScriptChannelState.Ok,
        label: null,
      });
      expect(repaired.moduleChannel.id).toBe('m-free-servo');
      expect(availability(store, ScriptChannelType.SERVO, 'm-free-servo')).toBe(false);
    });

    it("keys each choice on the lane id: two missing lanes' placeholders share the id ''", async () => {
      const store = await loadStore();

      expect(
        store.applyRepairs([
          ...VALID.slice(0, 3),
          { scriptChannelId: 'lane-light', action: 'remove' },
          { scriptChannelId: 'lane-arm', action: 'reassign', resourceId: 'd-servo' },
        ]),
      ).toEqual({ success: true });

      expect(store.script!.scriptChannels.some((ch) => ch.id === 'lane-light')).toBe(false);
      expect(store.brokenChannels).toEqual([]);
      expect(channel(store, 'lane-arm')).toMatchObject({
        moduleChannelId: 'd-servo',
        parentModuleId: 'maestro-dome',
        channelState: ScriptChannelState.Ok,
      });
      expect(availability(store, ScriptChannelType.SERVO, 'd-servo')).toBe(false);
    });

    it("converts a missing GPIO lane's point and span from their own sub-type onto a Maestro digital channel", async () => {
      const store = await loadStore();

      expect(store.applyRepairs(VALID)).toEqual({ success: true });

      const light = channel(store, 'lane-light');
      expect(light.moduleChannelType).toBe('MaestroChannel');
      expect(light.events['e-light-point']).toMatchObject({
        moduleType: ModuleType.UART,
        moduleSubType: ModuleSubType.MAESTRO,
        endTime: null,
        event: { channel: 6, isServo: false, position: 2500 },
      });
      expect(light.events['e-light-span']).toMatchObject({
        moduleType: ModuleType.UART,
        moduleSubType: ModuleSubType.MAESTRO,
        time: 20,
        endTime: 40,
        event: { channel: 6, isServo: false, minGapMs: 20, maxGapMs: 1000 },
      });
    });

    it("converts a type-changed Maestro digital lane's point onto an ESP GPIO channel", async () => {
      const store = await loadStore();

      expect(store.applyRepairs(VALID)).toEqual({ success: true });

      const relay = channel(store, 'lane-relay');
      expect(relay).toMatchObject({
        moduleChannelId: 'gpio-b1',
        parentModuleId: 'gpio-body',
        moduleChannelType: 'GpioChannel',
      });
      expect(relay.events['e-relay']).toMatchObject({
        moduleType: ModuleType.GPIO,
        moduleSubType: ModuleSubType.GENERIC_GPIO,
        event: { setHigh: true },
      });
    });

    it('converts each event from its own sub-type when a lane holds both kinds (a hand edit)', async () => {
      const mixed = lanes();
      const light = mixed.find((ch) => ch.id === 'lane-light')!;
      light.events = {
        'e-esp': gpioPoint('e-esp', 'lane-light', 5),
        'e-maestro': maestroPoint('e-maestro', 'lane-light', 3, false),
      };
      const store = await loadStore(mixed);

      expect(
        store.applyRepairs([
          ...VALID.slice(0, 3).filter((c) => c.scriptChannelId !== 'lane-relay'),
          { scriptChannelId: 'lane-relay', action: 'remove' },
          { scriptChannelId: 'lane-light', action: 'reassign', resourceId: 'gpio-b1' },
          VALID[4]!,
        ]),
      ).toEqual({ success: true });

      const events = channel(store, 'lane-light').events;
      expect(events['e-esp']).toMatchObject({
        moduleSubType: ModuleSubType.GENERIC_GPIO,
        event: { setHigh: true },
      });
      expect(events['e-maestro']).toMatchObject({
        moduleType: ModuleType.GPIO,
        moduleSubType: ModuleSubType.GENERIC_GPIO,
        event: { setHigh: true },
      });
      // lane-switched and lane-relay, side by side, both removed
      expect(store.brokenChannels).toEqual([]);
    });

    it('frees nothing for a removed lane, though its channel is listed and another lane now holds it', async () => {
      const store = await loadStore(withRacedLane());
      expect(availability(store, ScriptChannelType.SERVO, 'm-free-servo')).toBe(true);
      expect(store.addChannel('m-free-servo', ScriptChannelType.SERVO).success).toBe(true);

      expect(
        store.applyRepairs([
          { scriptChannelId: 'lane-disabled', action: 'reassign', resourceId: 'm-now-servo' },
          ...VALID.slice(1),
          { scriptChannelId: 'lane-raced', action: 'remove' },
        ]),
      ).toEqual({ success: true });

      expect(availability(store, ScriptChannelType.SERVO, 'm-free-servo')).toBe(false);
    });

    it('leaves the script dirty and nothing broken', async () => {
      const store = await loadStore();

      expect(store.applyRepairs(VALID)).toEqual({ success: true });

      expect(store.brokenChannels).toEqual([]);
      expect(store.isDirty).toBe(true);
    });
  });
});

// The repairs above land on GPIO and Maestro channels. A serial, Kangaroo or
// I2C lane takes its target's own channel type and ids (a Kangaroo's channel
// is its sub-module, under the serial module), or the API loads it as missing
// again on every open.
describe('scripter store: repairing a serial, Kangaroo or I2C lane', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    apiGet.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // locations() plus, on the body, a generic serial module, a Kangaroo and a
  // generic I2C module; on the dome, a second serial module.
  function withModules(): LocationCollection {
    const collection = locations();
    const body = collection.bodyModule!;
    // as the API sends a module: a generic one's subModule is {}
    const uart = (
      idx: number,
      id: string,
      locationId: string,
      subType: ModuleSubType,
      subModule: object = {},
    ): UartModule => ({
      idx,
      id,
      name: id,
      locationId,
      moduleType: ModuleType.UART,
      moduleSubType: subType,
      uartChannel: 1,
      baudRate: 9600,
      subModule,
    });
    body.uartModules.push(
      uart(2, 'serial-b', 'loc-body', ModuleSubType.GENERIC_SERIAL),
      uart(3, 'kang-mod', 'loc-body', ModuleSubType.KANGAROO, {
        id: 'kang-sub',
        ch1Name: 'Drive',
        ch2Name: 'Turn',
      }),
    );
    const i2c: I2cModule = {
      idx: 1,
      id: 'i2c-b',
      name: 'i2c-b',
      locationId: 'loc-body',
      moduleType: ModuleType.I2C,
      moduleSubType: ModuleSubType.GENERIC_I2C,
      i2cAddress: 64,
      subModule: {},
    };
    body.i2cModules.push(i2c);
    collection.domeModule!.uartModules.push(
      uart(4, 'serial-d', 'loc-dome', ModuleSubType.GENERIC_SERIAL),
    );
    return collection;
  }

  // A point of the lane's own kind, with that kind's payload.
  function modulePoint(id: string, laneId: string, subType: ModuleSubType): ScriptEvent {
    const payloads: Partial<Record<ModuleSubType, ScriptEvent['event']>> = {
      [ModuleSubType.GENERIC_SERIAL]: { value: 'ping' },
      [ModuleSubType.GENERIC_I2C]: { message: 'ping' },
      [ModuleSubType.KANGAROO]: {
        ch1Action: KangarooAction.SPEED,
        ch1Speed: 100,
        ch1Position: 0,
        ch2Action: KangarooAction.NONE,
        ch2Speed: 0,
        ch2Position: 0,
      },
    };
    return {
      id,
      scriptChannel: laneId,
      moduleType: subType === ModuleSubType.GENERIC_I2C ? ModuleType.I2C : ModuleType.UART,
      moduleSubType: subType,
      time: 10,
      endTime: null,
      event: payloads[subType]!,
    };
  }

  // A healthy lane, and one missing lane of each kind: its module was deleted.
  function moduleLanes(): ScriptChannel[] {
    return [
      lanes()[0]!,
      lane(
        'lane-serial',
        ScriptChannelType.GENERIC_UART,
        'gone-serial',
        PLACEHOLDER,
        ScriptChannelState.Missing,
        label('Sound Board', Location.BODY),
        [modulePoint('e-serial', 'lane-serial', ModuleSubType.GENERIC_SERIAL)],
        'UartChannel',
      ),
      lane(
        'lane-kang',
        ScriptChannelType.KANGAROO,
        'gone-kang-sub',
        PLACEHOLDER,
        ScriptChannelState.Missing,
        label('Legs', Location.BODY),
        [modulePoint('e-kang', 'lane-kang', ModuleSubType.KANGAROO)],
        'KangarooX2Channel',
      ),
      lane(
        'lane-i2c',
        ScriptChannelType.GENERIC_I2C,
        'gone-i2c',
        PLACEHOLDER,
        ScriptChannelState.Missing,
        label('Dome Lights', Location.BODY),
        [modulePoint('e-i2c', 'lane-i2c', ModuleSubType.GENERIC_I2C)],
        'I2cChannel',
      ),
    ];
  }

  async function loadWithModules(): Promise<Store> {
    const locationStore = useLocationStore();
    const collection = withModules();
    vi.spyOn(locationStore, 'loadLocationsFromApi').mockResolvedValue({
      success: true,
      data: collection,
    });
    vi.spyOn(locationStore, 'getLocationCollection').mockReturnValue(collection);
    apiGet.mockResolvedValue(fromApi(scriptWith(moduleLanes())));

    const store = useScripterStore();
    expect(await store.loadScripterData('s1')).toEqual({ success: true });
    return store;
  }

  it("offers only modules of the lane's own kind", async () => {
    const store = await loadWithModules();
    const ids = (laneId: string) =>
      store
        .repairTargets(laneId, [])
        .map((t) => t.id)
        .sort();

    expect(ids('lane-serial')).toEqual(['serial-b', 'serial-d']);
    expect(ids('lane-kang')).toEqual(['kang-sub']);
    expect(ids('lane-i2c')).toEqual(['i2c-b']);
  });

  it.each([
    {
      laneId: 'lane-serial',
      resourceId: 'serial-d',
      expected: {
        channelType: ScriptChannelType.GENERIC_UART,
        parentModuleId: 'serial-d',
        moduleChannelId: 'serial-d',
        moduleChannelType: 'UartChannel',
      },
    },
    {
      laneId: 'lane-kang',
      resourceId: 'kang-sub',
      expected: {
        channelType: ScriptChannelType.KANGAROO,
        parentModuleId: 'kang-mod',
        moduleChannelId: 'kang-sub',
        moduleChannelType: 'KangarooX2Channel',
      },
    },
    {
      laneId: 'lane-i2c',
      resourceId: 'i2c-b',
      expected: {
        channelType: ScriptChannelType.GENERIC_I2C,
        parentModuleId: 'i2c-b',
        moduleChannelId: 'i2c-b',
        moduleChannelType: 'I2cChannel',
      },
    },
  ])(
    'reassigns $laneId onto its target: the type and ids the API reads, events as they were',
    async ({ laneId, resourceId, expected }) => {
      const store = await loadWithModules();
      const eventsBefore = JSON.parse(JSON.stringify(channel(store, laneId).events));
      const others = store.brokenChannels
        .filter((ch) => ch.id !== laneId)
        .map((ch) => ({ scriptChannelId: ch.id, action: 'remove' as const }));

      expect(
        store.applyRepairs([
          ...others,
          { scriptChannelId: laneId, action: 'reassign', resourceId },
        ]),
      ).toEqual({ success: true });

      const repaired = channel(store, laneId);
      expect(repaired).toMatchObject({
        id: laneId,
        ...expected,
        channelState: ScriptChannelState.Ok,
        label: null,
      });
      expect(repaired.moduleChannel.id).toBe(resourceId);
      expect(repaired.events).toEqual(eventsBefore);
      expect(availability(store, expected.channelType, resourceId)).toBe(false);
      expect(store.brokenChannels).toEqual([]);
    },
  );
});
