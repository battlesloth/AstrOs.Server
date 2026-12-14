import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  msToSecondsText,
  refusedReleaseMs,
  releaseMsProblem,
  resetInvalidReleaseMs,
  secondsTextToMs,
  type ReleaseMsLocations,
} from '@/utils/maestroReleaseMs';
import { Location, ModuleSubType, ModuleType, ReleaseMsProblem } from '@/enums';
import type { ControllerLocation, MaestroChannel, UartModule } from '@/models';

function channel(channelNumber: number, channelName: string, releaseMs: unknown): MaestroChannel {
  return {
    id: `ch-${channelNumber}`,
    parentId: 'board-1',
    channelNumber,
    channelName,
    enabled: true,
    isServo: true,
    inverted: false,
    minPos: 500,
    maxPos: 2500,
    homePos: 1500,
    releaseMs: releaseMs as number,
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
  };
}

function maestro(name: string, channels: MaestroChannel[], channelCount = channels.length) {
  return {
    idx: 1,
    id: `mod-${name}`,
    name,
    locationId: 'loc',
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    uartChannel: 2,
    baudRate: 115200,
    subModule: {
      boards: [{ id: 'board-1', parentId: 'mod', boardId: 0, name: '', channelCount, channels }],
    },
  } satisfies UartModule;
}

// Not a Maestro, but shaped like one and holding a refused value: neither the
// walk nor a refusal's positions may treat it as a Maestro.
function genericSerial(): UartModule {
  return {
    idx: 2,
    id: 'mod-generic',
    name: 'Serial',
    locationId: 'loc',
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.GENERIC_SERIAL,
    uartChannel: 1,
    baudRate: 9600,
    subModule: { boards: [{ channelCount: 1, channels: [channel(0, 'Not a Maestro', 0)] }] },
  };
}

function location(locationName: Location, uartModules: UartModule[]): ControllerLocation {
  return { locationName, uartModules } as unknown as ControllerLocation;
}

describe('releaseMsProblem', () => {
  it.each([1000, 5000, 120000])('accepts %d', (ms) => {
    expect(releaseMsProblem(ms)).toBeNull();
  });

  it.each([999, 120001, 0, -5000])('refuses %d as out of range', (ms) => {
    expect(releaseMsProblem(ms)).toBe(ReleaseMsProblem.OutOfRange);
  });

  it.each([[1500.5], ['5000'], [null], [undefined], [NaN], [Infinity]])(
    'refuses %s as not a whole number',
    (value) => {
      expect(releaseMsProblem(value)).toBe(ReleaseMsProblem.NotInteger);
    },
  );
});

describe('secondsTextToMs', () => {
  it.each([
    ['7.5', 7500],
    ['1.25', 1250],
    ['15', 15000],
    ['120.0', 120000],
    ['0.9', 900],
    ['0.9996', 1000],
    ['1.0004', 1000],
    ['1.1', 1100],
    [' 2.5 ', 2500],
  ])('reads %j as %d ms', (text, ms) => {
    expect(secondsTextToMs(text)).toBe(ms);
  });

  it.each(['', '   ', 'abc', 'Infinity', '1..2'])('reads %j as no value', (text) => {
    expect(secondsTextToMs(text)).toBeNull();
  });
});

describe('msToSecondsText', () => {
  it.each([
    [15000, '15.0'],
    [5000, '5.0'],
    [7500, '7.5'],
    [1250, '1.3'],
    [120000, '120.0'],
  ])('shows %d ms as %s', (ms, text) => {
    expect(msToSecondsText(ms)).toBe(text);
  });
});

describe('resetInvalidReleaseMs', () => {
  it('sets every refused value to 5000, on any channel, and names each one', () => {
    const fine = channel(0, 'Left Pan', 5000);
    const tooLong = channel(1, 'Right Pan', 200000);
    const fraction = { ...channel(2, '', 1500.5), isServo: false };
    const pastCount = { ...channel(3, 'Spare', 999), enabled: false };
    const absent = channel(4, 'Unsaved', undefined);
    const locations: ReleaseMsLocations = {
      bodyModule: location(Location.BODY, [
        genericSerial(),
        maestro('Maestro A', [fine, tooLong, fraction, pastCount, absent], 3),
      ]),
      coreModule: null,
      domeModule: location(Location.DOME, [maestro('Dome Maestro', [channel(0, 'Lid', 15000)])]),
    };

    const resets = resetInvalidReleaseMs(locations);

    expect(resets).toEqual([
      {
        location: Location.BODY,
        moduleName: 'Maestro A',
        channelNumber: 1,
        channelName: 'Right Pan',
      },
      { location: Location.BODY, moduleName: 'Maestro A', channelNumber: 2, channelName: '' },
      { location: Location.BODY, moduleName: 'Maestro A', channelNumber: 3, channelName: 'Spare' },
    ]);
    expect([fine, tooLong, fraction, pastCount].map((c) => c.releaseMs)).toEqual([
      5000, 5000, 5000, 5000,
    ]);
    // An absent value isn't refused: the server stores its default for it.
    expect(absent.releaseMs).toBeUndefined();
  });

  it('walks body, then core, then dome', () => {
    const locations: ReleaseMsLocations = {
      domeModule: location(Location.DOME, [maestro('D', [channel(0, 'd', 0)])]),
      coreModule: location(Location.CORE, [maestro('C', [channel(0, 'c', 0)])]),
      bodyModule: location(Location.BODY, [maestro('B', [channel(0, 'b', 0)])]),
    };

    expect(resetInvalidReleaseMs(locations).map((r) => [r.location, r.moduleName])).toEqual([
      [Location.BODY, 'B'],
      [Location.CORE, 'C'],
      [Location.DOME, 'D'],
    ]);
  });

  it('walks every board of a module', () => {
    const module = maestro('M', [channel(0, 'first', 5000)]);
    (module.subModule.boards as unknown[]).push({
      id: 'board-2',
      parentId: 'mod',
      boardId: 1,
      name: '',
      channelCount: 1,
      channels: [channel(0, 'second board', 0)],
    });
    const locations: ReleaseMsLocations = { bodyModule: location(Location.BODY, [module]) };

    expect(resetInvalidReleaseMs(locations).map((r) => r.channelName)).toEqual(['second board']);
  });

  it.each([
    ['no subModule', null],
    ['no boards', {}],
    ['a board with no channels', { boards: [{ channelCount: 0 }] }],
    ['a null board', { boards: [null] }],
    ['a null channel', { boards: [{ channelCount: 1, channels: [null] }] }],
  ])('skips a Maestro module with %s instead of throwing', (_label, subModule) => {
    const module = { ...maestro('M', []), subModule } as unknown as UartModule;
    const locations: ReleaseMsLocations = { bodyModule: location(Location.BODY, [module]) };

    expect(resetInvalidReleaseMs(locations)).toEqual([]);
  });

  it('changes nothing when every value is accepted', () => {
    const channels = [channel(0, 'a', 1000), channel(1, 'b', 120000)];
    const locations: ReleaseMsLocations = {
      bodyModule: location(Location.BODY, [maestro('M', channels)]),
    };

    expect(resetInvalidReleaseMs(locations)).toEqual([]);
    expect(channels.map((c) => c.releaseMs)).toEqual([1000, 120000]);
  });
});

describe('refusedReleaseMs', () => {
  const sent = (): ReleaseMsLocations => ({
    bodyModule: location(Location.BODY, [
      genericSerial(),
      maestro('Maestro A', [channel(0, 'Left Pan', 5000), channel(1, 'Right Pan', 5000)]),
    ]),
    coreModule: location(Location.CORE, [maestro('Core Maestro', [channel(0, 'Lift', 5000)])]),
    // positions are array indexes: this channel 5 sits at index 0
    domeModule: location(Location.DOME, [
      maestro('Dome Maestro', [channel(5, 'Five', 5000), channel(0, 'Zero', 5000)]),
    ]),
  });

  afterEach(() => vi.restoreAllMocks());

  it.each([
    [Location.CORE, { moduleIndex: 0, boardIndex: 0, channelIndex: 0 }, 'Core Maestro', 0, 'Lift'],
    [Location.DOME, { moduleIndex: 0, boardIndex: 0, channelIndex: 0 }, 'Dome Maestro', 5, 'Five'],
  ])(
    'finds a %s channel in that location, by array index',
    (loc, positions, moduleName, n, name) => {
      const reply = {
        message: 'invalid_release_ms',
        problems: [{ code: 'RELEASE_MS_OUT_OF_RANGE', location: loc, ...positions }],
      };

      expect(refusedReleaseMs(sent(), reply)).toEqual([
        {
          code: ReleaseMsProblem.OutOfRange,
          location: loc,
          channel: { location: loc, moduleName, channelNumber: n, channelName: name },
        },
      ]);
    },
  );

  it('finds each refused channel by its positions in what was sent', () => {
    const reply = {
      message: 'invalid_release_ms',
      problems: [
        {
          code: 'RELEASE_MS_OUT_OF_RANGE',
          location: 'body',
          moduleIndex: 1,
          boardIndex: 0,
          channelIndex: 1,
        },
        {
          code: 'RELEASE_MS_NOT_INTEGER',
          location: 'body',
          moduleIndex: 1,
          boardIndex: 0,
          channelIndex: 0,
        },
      ],
    };

    expect(refusedReleaseMs(sent(), reply)).toEqual([
      {
        code: ReleaseMsProblem.OutOfRange,
        location: Location.BODY,
        channel: {
          location: Location.BODY,
          moduleName: 'Maestro A',
          channelNumber: 1,
          channelName: 'Right Pan',
        },
      },
      {
        code: ReleaseMsProblem.NotInteger,
        location: Location.BODY,
        channel: {
          location: Location.BODY,
          moduleName: 'Maestro A',
          channelNumber: 0,
          channelName: 'Left Pan',
        },
      },
    ]);
  });

  it.each([
    ['a module index past the list', { moduleIndex: 5, boardIndex: 0, channelIndex: 0 }],
    ['a module that is not a Maestro', { moduleIndex: 0, boardIndex: 0, channelIndex: 0 }],
    ['a board index past the list', { moduleIndex: 1, boardIndex: 1, channelIndex: 0 }],
    ['a channel index past the list', { moduleIndex: 1, boardIndex: 0, channelIndex: 9 }],
    ['an index that is not a number', { moduleIndex: '1', boardIndex: 0, channelIndex: 0 }],
  ])('keeps the location but no channel for %s', (_label, positions) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reply = {
      message: 'invalid_release_ms',
      problems: [{ code: 'RELEASE_MS_OUT_OF_RANGE', location: 'body', ...positions }],
    };

    expect(refusedReleaseMs(sent(), reply)).toEqual([
      { code: ReleaseMsProblem.OutOfRange, location: Location.BODY, channel: null },
    ]);
  });

  it('keeps a problem with an unknown location or code, with no location or channel', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reply = {
      message: 'invalid_release_ms',
      problems: [
        {
          code: 'RELEASE_MS_NEWER',
          location: 'tail',
          moduleIndex: 0,
          boardIndex: 0,
          channelIndex: 0,
        },
      ],
    };

    expect(refusedReleaseMs(sent(), reply)).toEqual([
      { code: null, location: null, channel: null },
    ]);
    expect(warn).toHaveBeenCalled();
  });

  it.each(['constructor', 'toString', undefined])('reads a code of %s as unknown', (code) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reply = {
      message: 'invalid_release_ms',
      problems: [{ code, location: 'body', moduleIndex: 1, boardIndex: 0, channelIndex: 1 }],
    };

    expect(refusedReleaseMs(sent(), reply)?.[0]?.code).toBeNull();
  });

  it('warns about positions that name no channel', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reply = {
      message: 'invalid_release_ms',
      problems: [
        {
          code: 'RELEASE_MS_OUT_OF_RANGE',
          location: 'body',
          moduleIndex: 9,
          boardIndex: 0,
          channelIndex: 0,
        },
      ],
    };

    refusedReleaseMs(sent(), reply);

    expect(warn).toHaveBeenCalled();
  });

  it('names no channel for a Maestro module with no boards', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const locations = sent();
    locations.coreModule!.uartModules[0]!.subModule = null;
    const reply = {
      message: 'invalid_release_ms',
      problems: [
        {
          code: 'RELEASE_MS_OUT_OF_RANGE',
          location: 'core',
          moduleIndex: 0,
          boardIndex: 0,
          channelIndex: 0,
        },
      ],
    };

    expect(refusedReleaseMs(locations, reply)?.[0]?.channel).toBeNull();
  });

  it('skips entries that are not objects', () => {
    const reply = { message: 'invalid_release_ms', problems: [null, 'x', 3] };

    expect(refusedReleaseMs(sent(), reply)).toEqual([]);
  });

  it('answers an empty list for a refusal without a problems list', () => {
    expect(refusedReleaseMs(sent(), { message: 'invalid_release_ms' })).toEqual([]);
  });

  it.each([
    ['another message', { message: 'error' }],
    ['no body', undefined],
    ['a string body', 'invalid_release_ms'],
  ])('answers null for %s', (_label, reply) => {
    expect(refusedReleaseMs(sent(), reply)).toBeNull();
  });
});
