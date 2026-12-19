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
  Script,
  ScriptChannel,
  ScriptEvent,
} from '@/models';

const apiGet = apiService.get as ReturnType<typeof vi.fn>;
const apiPut = apiService.put as ReturnType<typeof vi.fn>;

type Store = ReturnType<typeof useScripterStore>;

// ── Channels and locations ──────────────────────────────────────────────

function gpioCh(id: string, locationId: string, channelNumber: number): GpioChannel {
  return {
    id,
    parentId: locationId,
    channelName: `name of ${id}`,
    enabled: true,
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
    channelNumber,
    defaultHigh: false,
  };
}

function maestroCh(id: string, channelNumber: number, isServo: boolean): MaestroChannel {
  return {
    id,
    parentId: 'board',
    channelName: `name of ${id}`,
    enabled: true,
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
    uartModules: [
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
  } as unknown as ControllerLocation;
}

const servoA = maestroCh('servo-a', 1, true);
const servoB = maestroCh('servo-b', 2, true);
const servoC = maestroCh('servo-c', 3, true);
const relay = maestroCh('relay', 4, false);
const gpioA = gpioCh('gpio-a', 'loc-body', 0);
const gpioB = gpioCh('gpio-b', 'loc-core', 1);

function locations(): LocationCollection {
  return {
    bodyModule: controllerLocation(
      'loc-body',
      Location.BODY,
      [gpioA, gpioCh('gpio-unused', 'loc-body', 5)],
      [servoA, servoB, relay],
    ),
    coreModule: controllerLocation('loc-core', Location.CORE, [gpioB], []),
    domeModule: controllerLocation('loc-dome', Location.DOME, [], [servoC]),
  } as unknown as LocationCollection;
}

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
  return { ...gpioPoint(id, lane, time), endTime, event: { minGapMs: 50, maxGapMs: 400 } };
}

function maestroPoint(id: string, lane: string, time: number, channel: number, isServo: boolean) {
  return {
    id,
    scriptChannel: lane,
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    time,
    endTime: null,
    event: { channel, isServo, position: isServo ? 40 : 2500, speed: 10, acceleration: 5 },
  } as ScriptEvent;
}

function maestroSpan(
  id: string,
  lane: string,
  time: number,
  endTime: number,
  channel: number,
  isServo: boolean,
): ScriptEvent {
  return {
    ...maestroPoint(id, lane, time, channel, isServo),
    endTime,
    event: {
      channel,
      isServo,
      minGapMs: 250,
      maxGapMs: 1500,
      minPos: isServo ? 20 : 0,
      maxPos: isServo ? 80 : 0,
      minMove: isServo ? 5 : 0,
      maxMove: null,
      minSpeed: isServo ? 20 : 0,
      maxSpeed: isServo ? 60 : 0,
    },
  };
}

function lane(
  id: string,
  channelType: ScriptChannelType,
  moduleChannel: ModuleChannelType,
  events: ScriptEvent[] = [],
  channelState = ScriptChannelState.Ok,
): ScriptChannel {
  return {
    id,
    scriptId: 's1',
    channelType,
    parentModuleId: 'stored-module',
    moduleChannelId: moduleChannel.id,
    moduleChannelType: moduleChannelTypeFromSubType(moduleChannel.moduleSubType),
    moduleChannel,
    maxDuration: 0,
    events: Object.fromEntries(events.map((e) => [e.id, e])),
    label: null,
    channelState,
  };
}

const { SERVO, GPIO } = ScriptChannelType;

// A lane of a module with one channel, and its event: the types that aren't
// servo or GPIO.
const moduleCh = (
  id: string,
  moduleType: ModuleType,
  moduleSubType: ModuleSubType,
): BaseChannel => ({
  id,
  parentId: 'loc-body',
  channelName: `name of ${id}`,
  enabled: true,
  moduleType,
  moduleSubType,
});

const i2cCh = (id: string) => moduleCh(id, ModuleType.I2C, ModuleSubType.GENERIC_I2C);

const i2cEvent = (id: string, laneId: string, time: unknown): ScriptEvent => ({
  ...gpioPoint(id, laneId, 0),
  moduleType: ModuleType.I2C,
  moduleSubType: ModuleSubType.GENERIC_I2C,
  time: time as number,
  event: { message: 'hello' },
});

async function loadStore(scriptChannels: ScriptChannel[]): Promise<Store> {
  const locationStore = useLocationStore();
  const collection = locations();
  vi.spyOn(locationStore, 'loadLocationsFromApi').mockResolvedValue({
    success: true,
    data: collection,
  });
  vi.spyOn(locationStore, 'getLocationCollection').mockReturnValue(collection);
  const script: Script = {
    id: 's1',
    scriptName: 'Copy',
    description: '',
    lastSaved: new Date('2026-12-01T00:00:00Z'),
    durationDS: 50,
    playlistCount: 0,
    deploymentStatus: {},
    scriptChannels,
    needsRepair: false,
  };
  // plain objects of its own, as the API sends them
  apiGet.mockResolvedValue(JSON.parse(JSON.stringify(script)));

  const store = useScripterStore();
  expect(await store.loadScripterData('s1')).toEqual({ success: true });
  return store;
}

const laneOf = (store: Store, id: string) =>
  store.script!.scriptChannels.find((ch) => ch.id === id)!;

const eventsOf = (store: Store, id: string) => Object.values(laneOf(store, id).events);

function copied(result: ReturnType<Store['copyEvent']>): ScriptEvent[] {
  if (!result.success) throw new Error(`refused: ${result.error}`);
  return result.events;
}

describe('scripter store: copying an event to other channels (T-049)', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    apiGet.mockReset();
    apiPut.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('copyTargets', () => {
    it('lists the other lanes of the event’s type, in lane order, with name and location', async () => {
      const store = await loadStore([
        lane('l-c', SERVO, servoC),
        lane('l-gpio', GPIO, gpioA),
        lane('l-a', SERVO, servoA, [maestroPoint('e', 'l-a', 10, 1, true)]),
        lane('l-b', SERVO, servoB),
      ]);

      expect(store.copyTargets('l-a', 'e')).toEqual([
        { channelId: 'l-c', name: 'name of servo-c', locationName: Location.DOME, conflict: null },
        { channelId: 'l-b', name: 'name of servo-b', locationName: Location.BODY, conflict: null },
      ]);
    });

    it('lists an ESP GPIO and a Maestro digital lane for each other', async () => {
      const store = await loadStore([
        lane('l-gpio', GPIO, gpioA, [gpioPoint('g', 'l-gpio', 10)]),
        lane('l-relay', GPIO, relay, [maestroPoint('r', 'l-relay', 20, 4, false)]),
      ]);

      expect(store.copyTargets('l-gpio', 'g').map((c) => c.channelId)).toEqual(['l-relay']);
      expect(store.copyTargets('l-relay', 'r').map((c) => c.channelId)).toEqual(['l-gpio']);
    });

    it.each([
      ['disabled', ScriptChannelState.Disabled],
      ['missing', ScriptChannelState.Missing],
      ['switched to the other type', ScriptChannelState.TypeChanged],
    ])('leaves out a lane whose channel is %s', async (_name, state) => {
      const store = await loadStore([
        lane('l-a', SERVO, servoA, [maestroPoint('e', 'l-a', 10, 1, true)]),
        lane('l-b', SERVO, servoB, [], state),
      ]);

      expect(store.copyTargets('l-a', 'e')).toEqual([]);
    });

    it('gives each lane what the copy would conflict with, a point at the same time included', async () => {
      const store = await loadStore([
        lane('l-a', SERVO, servoA, [maestroPoint('e', 'l-a', 10, 1, true)]),
        lane('l-b', SERVO, servoB, [maestroSpan('s', 'l-b', 8, 12, 2, true)]),
        lane('l-c', SERVO, servoC, [maestroPoint('p', 'l-c', 10, 3, true)]),
      ]);

      expect(store.copyTargets('l-a', 'e').map((c) => c.conflict?.id)).toEqual(['s', 'p']);
    });

    it('judges a span by its whole length', async () => {
      const store = await loadStore([
        lane('l-a', SERVO, servoA, [maestroSpan('e', 'l-a', 10, 20, 1, true)]),
        lane('l-b', SERVO, servoB, [maestroPoint('in', 'l-b', 19, 2, true)]),
        lane('l-c', SERVO, servoC, [maestroPoint('at-end', 'l-c', 20, 3, true)]),
      ]);

      expect(store.copyTargets('l-a', 'e').map((c) => c.conflict?.id ?? null)).toEqual([
        'in',
        null,
      ]);
    });

    // The I2C, HCR and Kangaroo dialogs store an emptied time as ''. It is
    // drawn at 0 s and saved as 0.
    it('reads a blank time as 0 s, on a target and on the event itself', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { GENERIC_I2C } = ScriptChannelType;
      const store = await loadStore([
        lane('l-1', GENERIC_I2C, i2cCh('i2c-1'), [i2cEvent('e', 'l-1', 5)]),
        lane('l-2', GENERIC_I2C, i2cCh('i2c-2'), [i2cEvent('blank', 'l-2', '')]),
      ]);

      expect(store.copyTargets('l-1', 'e').map((c) => c.conflict)).toEqual([null]);
      expect(store.copyTargets('l-2', 'blank').map((c) => c.conflict)).toEqual([null]);

      store.getChannel('l-1')!.events['e']!.time = 0;
      expect(store.copyTargets('l-1', 'e')[0]!.conflict).toEqual({
        id: 'blank',
        time: 0,
        endTime: null,
      });
      expect(store.copyTargets('l-2', 'blank')[0]!.conflict?.id).toBe('e');
    });

    it('has no location for a channel the lists don’t hold', async () => {
      const store = await loadStore([
        lane('l-a', SERVO, servoA, [maestroPoint('e', 'l-a', 10, 1, true)]),
        lane('l-x', SERVO, maestroCh('servo-x', 9, true)),
      ]);

      expect(store.copyTargets('l-a', 'e')[0]).toMatchObject({
        name: 'name of servo-x',
        locationName: '',
      });
    });

    it('is empty, with a warning, for an event or a lane that isn’t there', async () => {
      const store = await loadStore([lane('l-a', SERVO, servoA), lane('l-b', SERVO, servoB)]);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      expect(store.copyTargets('l-a', 'nope')).toEqual([]);
      expect(store.copyTargets('nope', 'e')).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(2);
    });
  });

  describe('copyEvent', () => {
    it('copies a point to each channel picked, under new ids, and leaves the original alone', async () => {
      const store = await loadStore([
        lane('l-a', SERVO, servoA, [maestroPoint('e', 'l-a', 10, 1, true)]),
        lane('l-b', SERVO, servoB),
        lane('l-c', SERVO, servoC),
      ]);
      const original = JSON.stringify(laneOf(store, 'l-a'));

      const events = copied(store.copyEvent('l-a', 'e', ['l-c', 'l-b']));

      expect(events.map((e) => e.scriptChannel)).toEqual(['l-c', 'l-b']);
      expect(new Set(['e', ...events.map((e) => e.id)]).size).toBe(3);
      for (const id of ['l-b', 'l-c']) {
        const [copy, ...rest] = eventsOf(store, id);
        expect(rest).toEqual([]);
        expect(laneOf(store, id).events[copy!.id]).toBe(copy);
        expect(copy).toMatchObject({
          scriptChannel: id,
          time: 10,
          endTime: null,
          moduleSubType: ModuleSubType.MAESTRO,
          event: { isServo: true, position: 40, speed: 10, acceleration: 5 },
        });
      }
      expect(JSON.stringify(laneOf(store, 'l-a'))).toBe(original);
    });

    it('copies a servo span with its times and every field', async () => {
      const store = await loadStore([
        lane('l-a', SERVO, servoA, [maestroSpan('e', 'l-a', 10, 20, 1, true)]),
        lane('l-b', SERVO, servoB),
      ]);

      const [copy] = copied(store.copyEvent('l-a', 'e', ['l-b']));

      expect(copy).toEqual({
        ...maestroSpan('e', 'l-a', 10, 20, 1, true),
        id: copy!.id,
        scriptChannel: 'l-b',
      });
    });

    it.each([
      [
        'a GPIO point to Maestro digital',
        gpioPoint('e', 'from', 10),
        gpioA,
        relay,
        { channel: 4, isServo: false, position: 2500, speed: 0, acceleration: 0 },
      ],
      [
        'a Maestro digital point to GPIO',
        maestroPoint('e', 'from', 10, 4, false),
        relay,
        gpioA,
        { setHigh: true },
      ],
      [
        'a GPIO span to Maestro digital',
        gpioSpan('e', 'from', 10, 15),
        gpioA,
        relay,
        { channel: 4, isServo: false, minGapMs: 50, maxGapMs: 400, minPos: 0, maxPos: 0 },
      ],
      [
        'a Maestro digital span to GPIO',
        maestroSpan('e', 'from', 10, 15, 4, false),
        relay,
        gpioA,
        { minGapMs: 250, maxGapMs: 1500 },
      ],
    ])('converts %s', async (_name, event, from, to, payload) => {
      const store = await loadStore([lane('from', GPIO, from, [event]), lane('to', GPIO, to)]);
      const original = JSON.stringify(laneOf(store, 'from'));

      const [copy] = copied(store.copyEvent('from', 'e', ['to']));

      expect(copy).toMatchObject({
        scriptChannel: 'to',
        moduleType: to.moduleType,
        moduleSubType: to.moduleSubType,
        time: event.time,
        endTime: event.endTime,
      });
      expect(copy!.event).toMatchObject(payload);
      expect(JSON.stringify(laneOf(store, 'from'))).toBe(original);
    });

    it.each([
      [
        'I2C',
        ScriptChannelType.GENERIC_I2C,
        ModuleType.I2C,
        ModuleSubType.GENERIC_I2C,
        { message: 'hello' },
      ],
      [
        'serial',
        ScriptChannelType.GENERIC_UART,
        ModuleType.UART,
        ModuleSubType.GENERIC_SERIAL,
        { value: 'hello' },
      ],
      [
        'audio (HCR)',
        ScriptChannelType.AUDIO,
        ModuleType.UART,
        ModuleSubType.HUMAN_CYBORG_RELATIONS_SERIAL,
        { commands: [{ id: 'c1', category: 1, command: 2, valueA: 3, valueB: 4 }] },
      ],
      [
        'Kangaroo',
        ScriptChannelType.KANGAROO,
        ModuleType.UART,
        ModuleSubType.KANGAROO,
        { ch1Action: 1, ch1Speed: 2, ch1Position: 3, ch2Action: 0, ch2Speed: 0, ch2Position: 0 },
      ],
    ])('copies every field of an event on %s, sharing none', async (_n, type, mt, st, payload) => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const event: ScriptEvent = {
        ...gpioPoint('e', 'l-1', 10),
        moduleType: mt,
        moduleSubType: st,
        event: payload,
      };
      const store = await loadStore([
        lane('l-1', type, moduleCh('m-1', mt, st), [event]),
        lane('l-2', type, moduleCh('m-2', mt, st)),
      ]);

      const [copy] = copied(store.copyEvent('l-1', 'e', ['l-2']));

      expect(copy).toEqual({ ...event, id: copy!.id, scriptChannel: 'l-2' });
      const original = laneOf(store, 'l-1').events['e']!.event as unknown as Record<
        string,
        unknown
      >;
      const copiedPayload = copy!.event as unknown as Record<string, unknown>;
      expect(copiedPayload).not.toBe(original);
      if (Array.isArray(original.commands)) {
        expect((copiedPayload.commands as unknown[])[0]).not.toBe(original.commands[0]);
      }
    });

    it('gives the copy the time a blank one is saved as, and a missing end as none', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { GENERIC_I2C } = ScriptChannelType;
      const { endTime: _missing, ...event } = i2cEvent('e', 'l-1', '');
      const store = await loadStore([
        lane('l-1', GENERIC_I2C, i2cCh('i2c-1'), [event as ScriptEvent]),
        lane('l-2', GENERIC_I2C, i2cCh('i2c-2')),
      ]);

      expect(copied(store.copyEvent('l-1', 'e', ['l-2']))[0]).toMatchObject({
        time: 0,
        endTime: null,
      });
    });

    it('saves a copy where it was dragged to', async () => {
      const store = await loadStore([
        lane('l-a', SERVO, servoA, [maestroPoint('e', 'l-a', 10, 1, true)]),
        lane('l-b', SERVO, servoB),
      ]);
      const [copy] = copied(store.copyEvent('l-a', 'e', ['l-b']));
      copy!.time = 42;
      let sent: Script | undefined;
      apiPut.mockImplementation(async (_url: string, body: Script) => {
        sent = JSON.parse(JSON.stringify(body));
        return { message: 'success' };
      });

      expect(await store.saveScript()).toEqual({ success: true });

      expect(sent!.scriptChannels[1]!.events[copy!.id]).toMatchObject({ time: 42 });
      expect(store.isDirty).toBe(false);
    });

    it('marks the script unsaved, and returns the store’s own events, so a later drag reaches the store', async () => {
      const store = await loadStore([
        lane('l-a', SERVO, servoA, [maestroPoint('e', 'l-a', 10, 1, true)]),
        lane('l-b', SERVO, servoB),
        lane('l-c', SERVO, servoC),
      ]);
      expect(store.isDirty).toBe(false);

      const events = copied(store.copyEvent('l-a', 'e', ['l-b', 'l-c']));
      const copy = events[0];
      expect(store.isDirty).toBe(true);

      const before = JSON.stringify(store.script);
      copy!.time = 42;
      expect(eventsOf(store, 'l-b')[0]!.time).toBe(42);
      expect(JSON.stringify(store.script)).not.toBe(before);
      // the reactive objects: a write to a raw one would go unseen
      expect(events[0]).toBe(eventsOf(store, 'l-b')[0]);
      expect(events[1]).toBe(eventsOf(store, 'l-c')[0]);
      // and nothing shared with the original
      (copy!.event as { position: number }).position = 99;
      expect(laneOf(store, 'l-a').events['e']).toMatchObject({ time: 10, event: { position: 40 } });
    });

    describe('refuses, changing nothing,', () => {
      async function refusalStore() {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        return loadStore([
          lane('l-a', SERVO, servoA, [maestroPoint('e', 'l-a', 10, 1, true)]),
          lane('l-b', SERVO, servoB),
          lane('l-full', SERVO, servoC, [maestroSpan('s', 'l-full', 8, 12, 3, true)]),
          lane('l-gpio', GPIO, gpioA),
        ]);
      }

      it.each([
        ['a blocked channel after a free one', 'e', ['l-b', 'l-full']],
        ['a channel of another type', 'e', ['l-b', 'l-gpio']],
        ['a channel that isn’t in the script', 'e', ['l-b', 'nope']],
        ['the event’s own channel', 'e', ['l-b', 'l-a']],
        ['a channel picked twice', 'e', ['l-b', 'l-b']],
        ['no channel', 'e', []],
        ['an event that isn’t there', 'nope', ['l-b']],
      ])('%s', async (_name, eventId, targets) => {
        const store = await refusalStore();
        const before = JSON.stringify(store.script);

        const result = store.copyEvent('l-a', eventId, targets);

        expect(result).toEqual({ success: false, error: expect.stringMatching(/\S/) });
        expect(JSON.stringify(store.script)).toBe(before);
        expect(store.isDirty).toBe(false);
      });

      it('a payload the converter can’t convert, with its reason, also after a free channel', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        // only a hand edit stores a servo span on a digital lane
        const store = await loadStore([
          lane('l-relay', GPIO, relay, [maestroSpan('e', 'l-relay', 10, 20, 4, true)]),
          lane('l-relay-2', GPIO, maestroCh('relay-2', 6, false)),
          lane('l-gpio', GPIO, gpioA),
        ]);
        const before = JSON.stringify(store.script);

        const result = store.copyEvent('l-relay', 'e', ['l-relay-2', 'l-gpio']);

        expect(result).toEqual({
          success: false,
          // the channel by its name, so the person can untick it
          error: expect.stringMatching(/name of gpio-a.*servo channel cannot be converted/),
        });
        expect(JSON.stringify(store.script)).toBe(before);
        expect(error).toHaveBeenCalled();
      });

      // One unreadable event to a script: every lane of the type is checked, so
      // a second would hide which of them was refused.
      it.each([
        ['a channel with a time that can’t be read', 'good', 'bad', { time: 'soon' }],
        ['an event whose time can’t be read', 'bad', 'good', { time: 'soon' }],
        ['a span whose end can’t be read', 'bad', 'good', { time: 5, endTime: 'later' }],
      ])('%s, rather than throwing', async (_name, from, to, times) => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const { GENERIC_I2C } = ScriptChannelType;
        const store = await loadStore([
          lane('l-good', GENERIC_I2C, i2cCh('i2c-1'), [i2cEvent('good', 'l-good', 8)]),
          lane('l-bad', GENERIC_I2C, i2cCh('i2c-2'), [
            { ...i2cEvent('bad', 'l-bad', 0), ...(times as object) },
          ]),
        ]);
        const before = JSON.stringify(store.script);

        expect(store.copyEvent(`l-${from}`, from, [`l-${to}`])).toEqual({
          success: false,
          error: expect.stringContaining('not a number'),
        });
        expect(JSON.stringify(store.script)).toBe(before);
        expect(error).toHaveBeenCalled();
      });
    });
  });
});
