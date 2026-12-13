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
  LocationCollection,
  MaestroChannel,
  ModuleChannelType,
  RepairChoice,
  Script,
  ScriptChannel,
  ScriptChannelLabel,
  ScriptEvent,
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

// Two healthy lanes and five broken ones. The two missing lanes share the
// placeholder moduleChannel (id ''), as the API sends them.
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
      expect(store.repairTargets('nope', [])).toEqual([]);
    });
  });

  describe('removeChannel', () => {
    it('frees the new channel of a broken lane a swap re-pointed, which the swap left ok', async () => {
      const store = await loadStore();

      // m-switched is listed as GPIO, free; the swap finds lane-switched on it
      expect(store.swapChannels('gpio-b0', 'm-switched', ScriptChannelType.GPIO).success).toBe(
        true,
      );
      expect(channel(store, 'lane-switched')).toMatchObject({
        moduleChannelId: 'gpio-b0',
        channelType: ScriptChannelType.GPIO,
        channelState: ScriptChannelState.Ok,
      });

      store.removeChannel('lane-switched');

      expect(availability(store, ScriptChannelType.GPIO, 'gpio-b0')).toBe(true);
    });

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
    const cases: [string, RepairChoice[]][] = [
      ['a broken lane with no choice', firstFour],
      ['a choice for an ok lane', [...VALID, { scriptChannelId: 'lane-ok-pan', action: 'remove' }]],
      ['a choice for an unknown lane', [...VALID, { scriptChannelId: 'nope', action: 'remove' }]],
      [
        'two choices for one lane',
        [...VALID, { scriptChannelId: 'lane-switched', action: 'remove' }],
      ],
      [
        'a target that is not listed (turned off)',
        [...firstFour, { scriptChannelId: 'lane-arm', action: 'reassign', resourceId: 'm-off' }],
      ],
      [
        'a target of another type',
        [...firstFour, { scriptChannelId: 'lane-arm', action: 'reassign', resourceId: 'gpio-c0' }],
      ],
      [
        'a target a healthy lane holds',
        [...firstFour, { scriptChannelId: 'lane-arm', action: 'reassign', resourceId: 'm-pan' }],
      ],
      [
        'a target picked twice',
        [
          ...firstFour,
          { scriptChannelId: 'lane-arm', action: 'reassign', resourceId: 'm-free-servo' },
        ],
      ],
    ];

    it.each(cases)('%s', async (_name, choices) => {
      const store = await loadStore();
      const before = observed(store);

      expect(store.applyRepairs(choices)).toEqual({ success: false, error: expect.any(String) });

      expect(observed(store)).toBe(before);
      expect(store.isDirty).toBe(false);
    });

    it('an event the converter refuses (a span with no payload, only a hand edit makes one)', async () => {
      const broken = lanes();
      const light = broken.find((ch) => ch.id === 'lane-light')!;
      light.events['e-light-span']!.event = null as unknown as ScriptEvent['event'];
      const store = await loadStore(broken);
      const before = observed(store);

      expect(store.applyRepairs(VALID)).toEqual({ success: false, error: expect.any(String) });

      expect(observed(store)).toBe(before);
      expect(channel(store, 'lane-light').events['e-light-point']!.moduleSubType).toBe(
        ModuleSubType.GENERIC_GPIO,
      );
    });
  });

  describe('applyRepairs applies every choice', () => {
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

    it('keys each choice on the lane id: two missing lanes share a placeholder channel', async () => {
      const store = await loadStore();

      expect(
        store.applyRepairs([
          ...VALID.slice(0, 3),
          { scriptChannelId: 'lane-light', action: 'remove' },
          { scriptChannelId: 'lane-arm', action: 'reassign', resourceId: 'd-servo' },
        ]),
      ).toEqual({ success: true });

      expect(store.script!.scriptChannels.some((ch) => ch.id === 'lane-light')).toBe(false);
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
