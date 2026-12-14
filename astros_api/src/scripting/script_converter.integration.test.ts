import { describe, it, expect, beforeEach, afterEach, vi, MockInstance } from 'vitest';
import { Kysely } from 'kysely';
import { v4 as uuid } from 'uuid';
import { Database } from '../dal/types.js';
import { createKyselyConnection, migrateToLatest } from '../dal/database.js';
import { ScriptRepository } from '../dal/repositories/script_repository.js';
import { upsertGpioModule } from '../dal/repositories/module_repositories/gpio_repository.js';
import {
  removeStaleUartModules,
  upsertUartModules,
} from '../dal/repositories/module_repositories/uart_repository.js';
import { logger } from '../logger.js';
// the repositories log through this specifier, a separate instance under vitest
import { logger as repoLogger } from 'src/logger.js';
import { ScriptConverter } from './script_converter.js';
import {
  GpioChannel,
  GpioEvent,
  GpioModule,
  MaestroChannel,
  MaestroEvent,
  MaestroModule,
  ModuleChannelTypes,
  ModuleSubType,
  RandomGpioEvent,
  RandomMaestroEvent,
  ScriptChannel,
  ScriptChannelType,
  ScriptEvent,
  ScriptEventTypes,
  UartModule,
  ScriptChannelState,
} from '../models/index.js';

const SERVO_SPAN: RandomMaestroEvent = {
  // -1 is the UI placeholder; the save overwrites it with the channel's number
  channel: -1,
  isServo: true,
  minGapMs: 400,
  maxGapMs: 2000,
  minPos: 20,
  maxPos: 100,
  minMove: 15,
  maxMove: 60,
  // A range, not 0 and 0, and unlike every other value here, so a swap or
  // cross-wire anywhere from save to wire shows.
  minSpeed: 25,
  maxSpeed: 70,
};

// The unit tests mock the repository, so they can only assume how
// getGpioChannelMap keys its map and what getScriptAllowingMissing puts in
// moduleChannel and channelState. These tests check them against the real
// repository.
describe('script conversion, save → convert', () => {
  let db: Kysely<Database>;
  let locationId: string;
  let warnSpy: MockInstance<typeof logger.warn>;
  // the converter saveAndConvert last ran, for its skippedSpans()
  let converter: ScriptConverter;

  beforeEach(async () => {
    db = createKyselyConnection().db;
    await migrateToLatest(db);

    locationId = uuid();
    await db
      .insertInto('locations')
      .values({ id: locationId, name: 'Test Location', description: '', config_fingerprint: 'fp' })
      .execute();

    warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.destroy();
  });

  async function addGpioChannel(enabled: boolean): Promise<GpioChannel> {
    const gpioChannel = new GpioChannel(uuid(), locationId, 3, enabled, 'GPIO 3', false);
    const gpioModule = new GpioModule(locationId);
    gpioModule.channels.push(gpioChannel);
    await upsertGpioModule(db, gpioModule);
    return gpioChannel;
  }

  // A UART module holding one board holding Maestro channel 6.
  async function addMaestroChannel(
    isServo: boolean,
    enabled = true,
  ): Promise<{ moduleId: string; channel: MaestroChannel; idx: number }> {
    const moduleId = uuid();
    const boardId = uuid();
    const channel = new MaestroChannel(
      uuid(),
      boardId,
      'Channel 6',
      enabled,
      6,
      isServo,
      500,
      2500,
      1500,
      false,
      5000,
    );
    const maestroModule: MaestroModule = {
      boards: [
        {
          id: boardId,
          parentId: moduleId,
          boardId: 0,
          name: 'Board',
          channelCount: 24,
          channels: [channel],
        },
      ],
    };
    const uartModule = new UartModule(
      0,
      moduleId,
      'Maestro',
      locationId,
      ModuleSubType.maestro,
      0,
      9600,
    );
    uartModule.subModule = maestroModule;
    await db.transaction().execute((trx) => upsertUartModules(trx, [uartModule]));

    const { idx } = await db
      .selectFrom('uart_modules')
      .select('idx')
      .where('id', '=', moduleId)
      .executeTakeFirstOrThrow();
    return { moduleId, channel, idx };
  }

  async function saveAndConvert(...channels: ScriptChannel[]): Promise<string | undefined> {
    const scriptId = channels[0].scriptId;
    const repo = new ScriptRepository(db);
    await repo.upsertScript({
      id: scriptId,
      scriptName: 'T-008',
      description: '',
      lastSaved: new Date(),
      durationDS: 0,
      playlistCount: 0,
      deploymentStatus: {},
      needsRepair: false,
      scriptChannels: channels,
    });
    converter = new ScriptConverter(repo);
    const result = await converter.convertScript(scriptId);
    return result.get(locationId);
  }

  it('gpio and maestro channels convert through the real repository', async () => {
    const gpioChannel = await addGpioChannel(true);
    const maestro = await addMaestroChannel(true);

    const scriptId = uuid();
    const gpioCh = scriptChannel(scriptId, locationId, gpioChannel, ScriptChannelType.GPIO);
    addEvent(gpioCh, 1, null, { setHigh: true } as GpioEvent);
    addEvent(gpioCh, 2, 16, { minGapMs: 50, maxGapMs: 400 } as RandomGpioEvent);
    const maestroCh = scriptChannel(
      scriptId,
      maestro.moduleId,
      maestro.channel,
      ScriptChannelType.SERVO,
    );
    addEvent(maestroCh, 0, 14, { ...SERVO_SPAN });

    expect(await saveAndConvert(gpioCh, maestroCh)).toBe(
      `6|1000|${maestro.idx}|6|14000|400|2000|20|100|15|60|25|70|0;5|1000|3|1;7|14000|3|14000|50|400;0|0|0`,
    );
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('a span on a disabled gpio channel is skipped, naming the channel', async () => {
    // getGpioChannelMap reads enabled channels only
    const gpioChannel = await addGpioChannel(false);

    const gpioCh = scriptChannel(uuid(), locationId, gpioChannel, ScriptChannelType.GPIO);
    const span = addEvent(gpioCh, 2, 16, { minGapMs: 50, maxGapMs: 400 } as RandomGpioEvent);

    expect(await saveAndConvert(gpioCh)).toBe('0|2000|0;0|14000|0;0|0|0');
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining(`GPIO channel 3 (${gpioChannel.id}) is disabled`),
    );
    // getGpioChannelMap holds enabled channels only, so a disabled one reports
    // SPAN_CHANNEL_NOT_FOUND; Vue's warning for it points to the Modules page
    expect(converter.skippedSpans()).toEqual([
      { eventId: span.id, scriptChannelId: gpioCh.id, reason: 'SPAN_CHANNEL_NOT_FOUND' },
    ]);
  });

  // T-026: the commonest refusal, a GPIO channel disabled on the Modules page
  // after the script was built.
  it('a point on a disabled gpio channel refuses the script, naming the channel', async () => {
    const gpioChannel = await addGpioChannel(false);

    const gpioCh = scriptChannel(uuid(), locationId, gpioChannel, ScriptChannelType.GPIO);
    const point = addEvent(gpioCh, 1, null, { setHigh: true } as GpioEvent);

    expect(await saveAndConvert(gpioCh)).toBeUndefined();
    expect(converter.uploadProblems()).toEqual([
      { code: 'SCRIPT_CHANNEL_UNAVAILABLE', eventId: point.id, scriptChannelId: gpioCh.id },
    ]);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining(`GPIO channel 3 (${gpioChannel.id}) is disabled`),
    );
  });

  // A module deleted on the Modules page takes its channel rows with it. The
  // converter's load returns that channel as missing (T-034), so it is its own
  // problem (T-037): never a script sent without that channel's events.
  it('a point whose module was deleted refuses the script as SCRIPT_CHANNEL_NEEDS_REPAIR', async () => {
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    // the channel reader logs the missing row at error, and the load warns
    vi.spyOn(repoLogger, 'error').mockImplementation(() => undefined);
    const repoWarnSpy = vi.spyOn(repoLogger, 'warn').mockImplementation(() => undefined);
    const maestro = await addMaestroChannel(true);
    const maestroCh = scriptChannel(
      uuid(),
      maestro.moduleId,
      maestro.channel,
      ScriptChannelType.SERVO,
    );
    addEvent(maestroCh, 1, null, maestroPoint());
    // it converts while the module is there
    expect(await saveAndConvert(maestroCh)).toBe(`0|1000|0;1|0|${maestro.idx}|6|1500|0|0`);

    await db.transaction().execute((trx) => removeStaleUartModules(trx, locationId, []));
    const after = new ScriptConverter(new ScriptRepository(db));
    const result = await after.convertScript(maestroCh.scriptId);

    expect(result.size).toBe(0);
    expect(after.uploadProblems()).toEqual([
      { code: 'SCRIPT_CHANNEL_NEEDS_REPAIR', eventId: null, scriptChannelId: maestroCh.id },
    ]);
    // a refusal, not a failed conversion
    expect(errorSpy).not.toHaveBeenCalled();
    // the lenient load read the gone row as missing
    expect(repoWarnSpy).toHaveBeenCalledWith(
      expect.objectContaining({ scriptChannelId: maestroCh.id }),
      'ScriptRepository.readScriptChannels: channel row gone or type unknown; loaded as missing',
    );
  });

  // Only a hand edit makes a type the server has no reader for (PwmChannel
  // has none): it loads as missing too, so the scripter's wizard is the fix.
  it('a channel of a type the server does not load refuses the script as SCRIPT_CHANNEL_NEEDS_REPAIR', async () => {
    const repoWarnSpy = vi.spyOn(repoLogger, 'warn').mockImplementation(() => undefined);
    const maestro = await addMaestroChannel(true);
    const maestroCh = scriptChannel(
      uuid(),
      maestro.moduleId,
      maestro.channel,
      ScriptChannelType.SERVO,
    );
    addEvent(maestroCh, 1, null, maestroPoint());
    expect(await saveAndConvert(maestroCh)).toBe(`0|1000|0;1|0|${maestro.idx}|6|1500|0|0`);

    await db
      .updateTable('script_channels')
      .set({ module_channel_type: 'PwmChannel' })
      .where('id', '=', maestroCh.id)
      .execute();
    const after = new ScriptConverter(new ScriptRepository(db));
    const result = await after.convertScript(maestroCh.scriptId);

    expect(result.size).toBe(0);
    expect(after.uploadProblems()).toEqual([
      { code: 'SCRIPT_CHANNEL_NEEDS_REPAIR', eventId: null, scriptChannelId: maestroCh.id },
    ]);
    expect(repoWarnSpy).toHaveBeenCalledWith(
      expect.objectContaining({ scriptChannelId: maestroCh.id, moduleChannelType: 'PwmChannel' }),
      'ScriptRepository.readScriptChannels: channel row gone or type unknown; loaded as missing',
    );
  });

  // Switched on the Modules page after the script was built: sent, its servo
  // moves would go to what is now a digital output.
  it('a point on a maestro channel switched to digital refuses the script as SCRIPT_CHANNEL_NEEDS_REPAIR', async () => {
    const maestro = await addMaestroChannel(true);
    const maestroCh = scriptChannel(
      uuid(),
      maestro.moduleId,
      maestro.channel,
      ScriptChannelType.SERVO,
    );
    addEvent(maestroCh, 1, null, maestroPoint());
    // it converts while the channel is a servo
    expect(await saveAndConvert(maestroCh)).toBe(`0|1000|0;1|0|${maestro.idx}|6|1500|0|0`);

    await db
      .updateTable('maestro_channels')
      .set({ is_servo: 0 })
      .where('id', '=', maestro.channel.id)
      .execute();
    const after = new ScriptConverter(new ScriptRepository(db));
    const result = await after.convertScript(maestroCh.scriptId);

    expect(result.size).toBe(0);
    expect(after.uploadProblems()).toEqual([
      { code: 'SCRIPT_CHANNEL_NEEDS_REPAIR', eventId: null, scriptChannelId: maestroCh.id },
    ]);
  });

  // T-037: since AstrOs.ESP T-015 the firmware ignores moves on a disabled
  // channel, so the script would play without them.
  it('a point on a disabled maestro channel refuses the script, naming the channel', async () => {
    const maestro = await addMaestroChannel(true, false);
    const maestroCh = scriptChannel(
      uuid(),
      maestro.moduleId,
      maestro.channel,
      ScriptChannelType.SERVO,
    );
    const point = addEvent(maestroCh, 1, null, maestroPoint());

    expect(await saveAndConvert(maestroCh)).toBeUndefined();
    expect(converter.uploadProblems()).toEqual([
      { code: 'SCRIPT_CHANNEL_UNAVAILABLE', eventId: point.id, scriptChannelId: maestroCh.id },
    ]);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining(`Maestro channel 6 (${maestro.channel.id}) is disabled`),
    );
  });

  // The repository loads a disabled Maestro channel (unlike a GPIO one, which
  // getGpioChannelMap leaves out), so the converter must check it.
  it('a span on a disabled maestro channel is skipped and reports SPAN_CHANNEL_NOT_FOUND', async () => {
    const maestro = await addMaestroChannel(true, false);

    const maestroCh = scriptChannel(
      uuid(),
      maestro.moduleId,
      maestro.channel,
      ScriptChannelType.SERVO,
    );
    const span = addEvent(maestroCh, 0, 14, { ...SERVO_SPAN });

    expect(await saveAndConvert(maestroCh)).toBe('0|14000|0;0|0|0');
    expect(converter.skippedSpans()).toEqual([
      { eventId: span.id, scriptChannelId: maestroCh.id, reason: 'SPAN_CHANNEL_NOT_FOUND' },
    ]);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining(`Maestro channel 6 (${maestro.channel.id}) is disabled`),
    );
  });

  it('a maestro channel stored as digital sends the digital form', async () => {
    const maestro = await addMaestroChannel(false);

    const maestroCh = scriptChannel(
      uuid(),
      maestro.moduleId,
      maestro.channel,
      ScriptChannelType.GPIO,
    );
    // the payload still says servo; the stored channel setting wins
    addEvent(maestroCh, 0, 14, { ...SERVO_SPAN });

    expect(await saveAndConvert(maestroCh)).toBe(
      `6|14000|${maestro.idx}|6|14000|400|2000|0|0|0|0|0|0|0;0|0|0`,
    );
  });
});

// The script channel gets its own id, distinct from its module channel's (as
// the Vue scripter assigns them), so a lookup by the wrong key fails here.
function scriptChannel(
  scriptId: string,
  parentModuleId: string,
  moduleChannel: GpioChannel | MaestroChannel,
  channelType: ScriptChannelType,
): ScriptChannel {
  return {
    id: uuid(),
    scriptId,
    channelType,
    parentModuleId,
    moduleChannelId: moduleChannel.id,
    moduleChannelType:
      moduleChannel instanceof MaestroChannel
        ? ModuleChannelTypes.MaestroChannel
        : ModuleChannelTypes.GpioChannel,
    moduleChannel,
    maxDuration: 0,
    events: {},
    label: null,
    // the request's word, which nothing stores: the converter's load works the
    // state out again (disabled for the disabled channels below)
    channelState: ScriptChannelState.Ok,
  };
}

// A Maestro servo point. Its channel -1 is the UI placeholder, which the save
// overwrites with the channel's number: a fresh one each time.
function maestroPoint(): MaestroEvent {
  return { channel: -1, isServo: true, position: 1500, speed: 0, acceleration: 0 };
}

function addEvent(
  ch: ScriptChannel,
  time: number,
  endTime: number | null,
  event: ScriptEventTypes,
): ScriptEvent {
  const evt: ScriptEvent = {
    id: uuid(),
    scriptChannel: ch.id,
    moduleType: ch.moduleChannel.moduleType,
    moduleSubType: ch.moduleChannel.moduleSubType,
    time,
    endTime,
    event,
  };
  ch.events[evt.id] = evt;
  return evt;
}
