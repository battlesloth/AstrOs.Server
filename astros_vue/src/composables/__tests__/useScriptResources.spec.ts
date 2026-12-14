import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useScriptResources } from '../useScriptResources';
import {
  Location,
  ModuleSubType,
  ModuleType,
  ScriptChannelState,
  ScriptChannelType,
} from '@/enums';
import type {
  ControllerLocation,
  GpioChannel,
  LocationCollection,
  MaestroChannel,
  Script,
  ScriptChannel,
} from '@/models';

const gpio: GpioChannel = {
  id: 'gpio-ch',
  parentId: 'loc-body',
  channelName: 'QA gpio',
  enabled: true,
  moduleType: ModuleType.GPIO,
  moduleSubType: ModuleSubType.GENERIC_GPIO,
  channelNumber: 0,
  defaultHigh: false,
};

function maestro(id: string, channelNumber: number, isServo: boolean): MaestroChannel {
  return {
    id,
    parentId: 'board-1',
    channelName: id,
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

// The servo a disabled lane points at, listed all the same: it was turned
// off between the scripter's two reads (the locations, then the script).
const racedOff = maestro('raced-off', 1, true);
// Was a servo when the lane was made; now digital, so it's listed as GPIO.
const switched = maestro('switched', 2, false);
const servo = maestro('servo', 3, true);
// Listed under their own type though the API read their lanes as broken: one
// deleted and one switched to digital between the scripter's two reads.
const racedGone = maestro('raced-gone', 4, true);
const racedSwitch = maestro('raced-switch', 5, true);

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
    channels: [gpio],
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
            channels: [racedOff, switched, servo, racedGone, racedSwitch],
          },
        ],
      },
    },
  ],
};

const locations = { bodyModule: body } as unknown as LocationCollection;

function lane(
  id: string,
  channelType: ScriptChannelType,
  moduleChannelId: string,
  channelState: ScriptChannelState,
): ScriptChannel {
  return {
    id,
    scriptId: 's1',
    channelType,
    // applyScript reads only moduleChannelId, channelType and channelState
    parentModuleId: '',
    moduleChannelId,
    moduleChannelType: '',
    moduleChannel: gpio,
    maxDuration: 0,
    events: {},
    label: null,
    channelState,
  };
}

function scriptWith(scriptChannels: ScriptChannel[]): Script {
  return {
    id: 's1',
    scriptName: 'Repair',
    description: '',
    lastSaved: new Date(0),
    durationDS: 0,
    playlistCount: 0,
    deploymentStatus: {},
    scriptChannels,
    // as the API sends it
    needsRepair: scriptChannels.some((ch) => ch.channelState !== ScriptChannelState.Ok),
  };
}

describe('useScriptResources tolerates a broken channel (T-035)', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('setChannelAvailability sets a listed resource and returns true', () => {
    const r = useScriptResources();
    r.loadResources(locations);

    expect(r.setChannelAvailability('servo', ScriptChannelType.SERVO, false)).toBe(true);

    expect(r.getScriptChannelResource('servo', ScriptChannelType.SERVO)?.available).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it('setChannelAvailability returns false and warns for a resource not in the list, and never throws', () => {
    const r = useScriptResources();
    r.loadResources(locations);

    // a gone row, and a channel listed under the other type
    expect(r.setChannelAvailability('gone', ScriptChannelType.GPIO, false)).toBe(false);
    expect(r.setChannelAvailability('switched', ScriptChannelType.SERVO, false)).toBe(false);

    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0]![0]).toContain('gone');
    expect(r.getScriptChannelResource('switched', ScriptChannelType.GPIO)?.available).toBe(true);
  });

  it('applyScript marks only the ok channels, and leaves a broken channel’s resource as the list has it', () => {
    const r = useScriptResources();
    r.loadResources(locations);

    expect(() =>
      r.applyScript(
        scriptWith([
          lane('ok', ScriptChannelType.SERVO, 'servo', ScriptChannelState.Ok),
          lane('disabled', ScriptChannelType.SERVO, 'raced-off', ScriptChannelState.Disabled),
          lane('typeChanged', ScriptChannelType.SERVO, 'switched', ScriptChannelState.TypeChanged),
          // a missing lane keeps its stored channel id; only its moduleChannel is the placeholder
          lane('missing-a', ScriptChannelType.GPIO, 'gone-a', ScriptChannelState.Missing),
          lane('missing-b', ScriptChannelType.SERVO, 'gone-b', ScriptChannelState.Missing),
          lane('missing-raced', ScriptChannelType.SERVO, 'raced-gone', ScriptChannelState.Missing),
          lane(
            'switched-raced',
            ScriptChannelType.SERVO,
            'raced-switch',
            ScriptChannelState.TypeChanged,
          ),
        ]),
      ),
    ).not.toThrow();

    expect(r.getScriptChannelResource('servo', ScriptChannelType.SERVO)?.available).toBe(false);
    expect(r.getScriptChannelResource('raced-off', ScriptChannelType.SERVO)?.available).toBe(true);
    expect(r.getScriptChannelResource('raced-gone', ScriptChannelType.SERVO)?.available).toBe(true);
    expect(r.getScriptChannelResource('raced-switch', ScriptChannelType.SERVO)?.available).toBe(
      true,
    );
    expect(r.getScriptChannelResource('switched', ScriptChannelType.GPIO)?.available).toBe(true);
    expect(r.getScriptChannelResource('gpio-ch', ScriptChannelType.GPIO)?.available).toBe(true);
  });
});

describe('useScriptResources names each listed channel’s location (T-036)', () => {
  const domeGpio: GpioChannel = { ...gpio, id: 'dome-gpio', parentId: 'loc-dome' };
  const dome: ControllerLocation = {
    ...body,
    id: 'loc-dome',
    locationName: Location.DOME,
    gpioModule: {
      ...body.gpioModule,
      id: 'dome-gpio-mod',
      locationId: 'loc-dome',
      channels: [domeGpio],
    },
    uartModules: [],
  };
  const both = { bodyModule: body, domeModule: dome } as unknown as LocationCollection;

  it('gives each channel the name of the location it is on, matched by the location id', () => {
    const r = useScriptResources();
    r.loadResources(both);

    const gpioDetails = r.getChannelDetailsList(ScriptChannelType.GPIO);
    expect(gpioDetails.find((d) => d.id === 'gpio-ch')?.locationName).toBe(Location.BODY);
    expect(gpioDetails.find((d) => d.id === 'dome-gpio')?.locationName).toBe(Location.DOME);
    expect(r.getChannelDetailsList(ScriptChannelType.SERVO).map((d) => d.locationName)).toEqual([
      Location.BODY,
      Location.BODY,
      Location.BODY,
      Location.BODY,
    ]);
  });
});
