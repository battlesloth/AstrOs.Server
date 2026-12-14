import { describe, expect, it, beforeEach, afterEach, vi, MockInstance } from 'vitest';
import { mock, mockReset } from 'vitest-mock-extended';
import { ScriptConverter, ISingleCommand, CommandType } from './script_converter.js';
import { scriptChannelState } from './script_channel_state.js';
import { SkippedSpan } from './span_skip_reason.js';
import { ScriptRepository } from '../dal/repositories/script_repository.js';
import { logger } from '../logger.js';
import {
  BaseChannel,
  GenericSerialEvent,
  GpioChannel,
  GpioEvent,
  GpioModule,
  HcrCommand,
  HcrCommandCategory,
  HumanCyborgRelationsCmd,
  HumanCyborgRelationsEvent,
  I2cChannel,
  I2cEvent,
  I2cModule,
  KangarooAction,
  KangarooEvent,
  MaestroChannel,
  MaestroEvent,
  ModuleChannelTypes,
  ModuleClassType,
  ModuleSubType,
  ModuleType,
  RandomGpioEvent,
  RandomMaestroEvent,
  Script,
  ScriptChannel,
  ScriptChannelType,
  ScriptEvent,
  ScriptEventTypes,
  UartChannel,
  UartModule,
  ScriptChannelState,
} from '../models/index.js';
import { v4 as uuid } from 'uuid';

const coreLocId = '07e5047a-32b3-4c6a-95c1-a97bebe1b0bd';
const domeLocId = 'e7c35d30-c371-49ac-8553-ec31d7d2f264';
const bodyLocId = '361c5f59-e5ec-4d34-8eae-af4578eebd98';

const coreGenSerialModId = '1f76c970-2d4a-486e-8b8d-af5e13dac8dd';
const coreKangarooModId = 'c6e4e295-1b62-43cf-b430-e2ff0fc91740';
const coreHCRModId = 'ef9ffa30-7486-4aac-80d2-a3096163665b';
const coreMaestroModId = '29521c55-2603-4a70-bb1f-a47a8c938417';
const coreMaestroBoardId = '6d2f0c1e-8a4b-4c7e-9f3a-5b1d2e7c9a40';
const coreI2cModId = 'f903d2fd-eb59-48de-aeac-55b72d06d1a3';
const coreGpioChannelId = 'a4f5c8e2-3d6b-4f4e-9f1e-2b8f4e5c6d7a';
const coreGpioChannelNumber = 5;

const domeGenSerialModId = '4af17fad-7cca-4d25-a140-667e4ade4ccd';
const domeKangarooModId = 'c4bd126f-7947-4e1c-b501-6788d11c8d65';
const domeHCRModId = '478bab9f-260e-45be-9616-83b3e16764d1';
const domeMaestroModId = 'c195f295-0020-459a-9cde-d2f2a2fd4fd6';
const domeI2cModId = '7a518233-0094-4189-a7a8-65b684ee540e';

const bodyGenSerialModId = 'b7e7cb15-8ece-46f9-a37f-5e6643d2c7dd';
const bodyKangarooModId = '6441276f-5cf8-48fc-9d25-6aafde236a7e';
const bodyHCRModId = '2695ea93-e9ca-4b2e-ab26-7bb9acf300c0';
const bodyMaestroModId = '9650ae5b-5e8a-4f9a-9d9f-57ed1a644b1d';
const bodyI2cModId = 'f2261640-a8ed-4f89-bc07-1c74d4a4296e';

// region Script Conversion
describe('Script Converter Tests', () => {
  const mockRepo = mock<ScriptRepository>();

  beforeEach(() => {
    mockReset(mockRepo);
    mockRepo.getModules.calledWith().mockResolvedValue(getModules());
    mockRepo.getLocationIds.calledWith().mockResolvedValue([coreLocId, domeLocId, bodyLocId]);
  });

  it('basic serial script', async () => {
    const scriptId = 'coreGenericSerial';

    mockRepo.getScriptAllowingMissing
      .calledWith(scriptId)
      .mockResolvedValue(generateScript(scriptId));

    const converter = new ScriptConverter(mockRepo);

    const script = await converter.convertScript(scriptId);

    expect(script).toBeDefined();

    const coreScript = script?.get(coreLocId);
    const domeScript = script?.get(domeLocId);
    const bodyScript = script?.get(bodyLocId);

    expect(coreScript).toBeDefined();

    const coreSegs = coreScript?.split(';');

    expect(coreSegs?.length).toBe(3);
    expect(coreSegs?.[0]).toBe('3|1000|1|9600|test 0');
    expect(coreSegs?.[1]).toBe('3|1000|1|9600|test 1');
    expect(coreSegs?.[2]).toBe('3|0|1|9600|test 2');

    // buffer events on dome and body
    expect(domeScript).toBeDefined();
    expect(bodyScript).toBeDefined();

    expect(domeScript).toBe('0|2000|0;0|0|0');
    expect(bodyScript).toBe('0|2000|0;0|0|0');
  });

  it('two channels on one location', async () => {
    const scriptId = 'domeTwoChannelScript';

    mockRepo.getScriptAllowingMissing
      .calledWith(scriptId)
      .mockResolvedValue(generateScript(scriptId));

    const converter = new ScriptConverter(mockRepo);

    const script = await converter.convertScript(scriptId);

    expect(script).toBeDefined();

    const coreScript = script?.get(coreLocId);
    const domeScript = script?.get(domeLocId);
    const bodyScript = script?.get(bodyLocId);

    expect(domeScript).toBeDefined();

    const domeSegs = domeScript?.split(';');

    expect(domeSegs?.length).toBe(6);
    expect(domeSegs?.[0]).toBe('3|1000|2|9602|UART 0');
    expect(domeSegs?.[1]).toBe('2|1000|37|I2C 1');
    expect(domeSegs?.[2]).toBe('3|1000|2|9602|UART 2');
    expect(domeSegs?.[3]).toBe('2|1000|37|I2C 3');
    expect(domeSegs?.[4]).toBe('3|1000|2|9602|UART 4');
    expect(domeSegs?.[5]).toBe('2|0|37|I2C 5');

    // buffer events on core and body
    expect(coreScript).toBeDefined();
    expect(bodyScript).toBeDefined();

    expect(coreScript).toBe('0|5000|0;0|0|0');
    expect(bodyScript).toBe('0|5000|0;0|0|0');
  });

  it('dome and core scipt', async () => {
    const scriptId = 'domeAndCoreScript';

    mockRepo.getScriptAllowingMissing
      .calledWith(scriptId)
      .mockResolvedValue(generateScript(scriptId));

    const converter = new ScriptConverter(mockRepo);

    const script = await converter.convertScript(scriptId);

    expect(script).toBeDefined();

    const coreScript = script?.get(coreLocId);
    const domeScript = script?.get(domeLocId);
    const bodyScript = script?.get(bodyLocId);

    expect(domeScript).toBeDefined();

    const domeSegs = domeScript?.split(';');

    expect(domeSegs?.length).toBe(6);
    expect(domeSegs?.[0]).toBe('3|1000|2|9602|UART 0');
    expect(domeSegs?.[1]).toBe('2|1000|37|I2C 1');
    expect(domeSegs?.[2]).toBe('3|1000|2|9602|UART 2');
    expect(domeSegs?.[3]).toBe('2|1000|37|I2C 3');
    expect(domeSegs?.[4]).toBe('3|1000|2|9602|UART 4');
    expect(domeSegs?.[5]).toBe('2|0|37|I2C 5');

    expect(coreScript).toBeDefined();

    const coreSegs = coreScript?.split(';');

    expect(coreSegs?.length).toBe(4);
    expect(coreSegs?.[0]).toBe('3|1000|1|9600|test 0');
    expect(coreSegs?.[1]).toBe('3|1000|1|9600|test 1');
    expect(coreSegs?.[2]).toBe('3|3000|1|9600|test 2');
    expect(coreSegs?.[3]).toBe('0|0|0');

    // buffer events on body
    expect(bodyScript).toBeDefined();

    expect(bodyScript).toBe('0|5000|0;0|0|0');
  });

  it('test script times', async () => {
    const scriptId = 'testScriptTimes';

    // events should be ordered by time, not by order in channel
    const evt1Time = 0.5; // 0.5 seconds
    const evt2Time = 1.2; // 1.2 seconds
    const evt3Time = 2.4; // 2.4 seconds
    const evt4Time = 36.2; // 36.2 seconds

    const ttevt1ms = 500; // 0.5 seconds till event 1
    const ttevt2ms = 700; // 0.7 seconds between event 1 and event 2
    const ttevt3ms = 1200; // 1.2 seconds between event 2 and event 3
    const ttevt4ms = 33800; // 34.2 seconds between event 3 and event 4

    const script: Script = {
      id: scriptId,
      scriptName: 'test',
      description: 'test',
      lastSaved: new Date(),
      durationDS: 0,
      playlistCount: 0,
      deploymentStatus: {},
      needsRepair: false,
      scriptChannels: [],
    };
    const scriptCh = generateSerialScriptChannel(scriptId);
    const sevt1 = generateCoreScriptSerialEventByDecSec(evt1Time, scriptCh.id);
    const sevt2 = generateCoreScriptSerialEventByDecSec(evt2Time, scriptCh.id);
    const sevt3 = generateCoreScriptSerialEventByDecSec(evt3Time, scriptCh.id);
    const sevt4 = generateCoreScriptSerialEventByDecSec(evt4Time, scriptCh.id);

    scriptCh.events[uuid()] = sevt1;
    scriptCh.events[uuid()] = sevt3;
    scriptCh.events[uuid()] = sevt4;
    scriptCh.events[uuid()] = sevt2;

    script.scriptChannels.push(scriptCh);
    mockRepo.getScriptAllowingMissing.calledWith(scriptId).mockResolvedValue(script);

    const converter = new ScriptConverter(mockRepo);
    const result = await converter.convertScript(scriptId);

    expect(result).toBeDefined();

    const coreScript = result?.get(coreLocId);
    expect(coreScript).toBeDefined();

    const coreSegs = coreScript?.split(';');
    expect(coreSegs?.length).toBe(5);
    expect(coreSegs?.[0]).toBe(`0|${ttevt1ms}|0`);
    expect(coreSegs?.[1]).toBe(`3|${ttevt2ms}|1|9600|test ${evt1Time}`);
    expect(coreSegs?.[2]).toBe(`3|${ttevt3ms}|1|9600|test ${evt2Time}`);
    expect(coreSegs?.[3]).toBe(`3|${ttevt4ms}|1|9600|test ${evt3Time}`);
    expect(coreSegs?.[4]).toBe(`3|0|1|9600|test ${evt4Time}`);
  });

  it('empty script with no channels should return buffer-only scripts for all locations', async () => {
    const scriptId = 'emptyScript';

    const script: Script = {
      id: scriptId,
      scriptName: 'empty',
      description: 'empty',
      lastSaved: new Date(),
      durationDS: 0,
      playlistCount: 0,
      deploymentStatus: {},
      needsRepair: false,
      scriptChannels: [],
    };
    // No channels added
    mockRepo.getScriptAllowingMissing.calledWith(scriptId).mockResolvedValue(script);

    const converter = new ScriptConverter(mockRepo);
    const result = await converter.convertScript(scriptId);

    expect(result).toBeDefined();
    expect(result.size).toBe(3); // all 3 locations

    // Each location gets a no-op buffer terminator
    for (const [, value] of result) {
      expect(value).toBe('0|0|0');
    }
  });
});

//#endregion
//#region GPIO and random spans

describe('GPIO and random span conversion', () => {
  const mockRepo = mock<ScriptRepository>();
  let warnSpy: MockInstance<typeof logger.warn>;

  beforeEach(() => {
    mockReset(mockRepo);
    // A fresh map per call, as the repository builds: convertScript clears the
    // maps it was handed, so a shared one would leave a second conversion on
    // the same converter with no modules or GPIO channels.
    mockRepo.getModules.calledWith().mockImplementation(async () => getModules());
    mockRepo.getLocationIds.calledWith().mockResolvedValue([coreLocId, domeLocId, bodyLocId]);
    // Keyed by the GPIO channel's own id, as ScriptRepository.getGpioChannelMap keys it.
    mockRepo.getGpioChannelMap
      .calledWith()
      .mockImplementation(async () => new Map([[coreGpioChannelId, coreGpioChannelNumber]]));
    // mocked so fixture warnings stay out of the real API log
    warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    vi.spyOn(logger, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const scriptId = 'script-under-test';

  async function convertWith(
    converter: ScriptConverter,
    channels: ScriptChannel[],
  ): Promise<Map<string, string>> {
    for (const ch of channels) {
      ch.scriptId = scriptId;
    }
    mockRepo.getScriptAllowingMissing
      .calledWith(scriptId)
      .mockResolvedValue(scriptWith(scriptId, channels));
    return converter.convertScript(scriptId);
  }

  async function convert(...channels: ScriptChannel[]): Promise<Map<string, string>> {
    return convertWith(new ScriptConverter(mockRepo), channels);
  }

  async function skipsFor(...channels: ScriptChannel[]): Promise<readonly SkippedSpan[]> {
    const converter = new ScriptConverter(mockRepo);
    await convertWith(converter, channels);
    return converter.skippedSpans();
  }

  it("a gpio point event converts by its channel's moduleChannelId", async () => {
    const gpioCh = coreGpioScriptCh();
    expect(gpioCh.id).not.toBe(gpioCh.moduleChannelId);
    addEvent(gpioCh, 2, null, { setHigh: true } as GpioEvent);

    const result = await convert(gpioCh);

    expect(result.get(coreLocId)).toBe('0|2000|0;5|0|5|1');
    expect(result.get(domeLocId)).toBe('0|2000|0;0|0|0');
    expect(result.get(bodyLocId)).toBe('0|2000|0;0|0|0');
  });

  it('an event without an endTime key converts as a point', async () => {
    const gpioCh = coreGpioScriptCh();
    const evt: Partial<ScriptEvent> = addEvent(gpioCh, 2, null, { setHigh: true } as GpioEvent);
    delete evt.endTime;

    const result = await convert(gpioCh);

    expect(result.get(coreLocId)).toBe('0|2000|0;5|0|5|1');
  });

  it('gpio random span', async () => {
    const gpioCh = coreGpioScriptCh();
    addEvent(gpioCh, 2, 16, { minGapMs: 50, maxGapMs: 400 } as RandomGpioEvent);

    const result = await convert(gpioCh);

    expect(result.get(coreLocId)).toBe('0|2000|0;7|14000|5|14000|50|400;0|0|0');
    expect(result.get(domeLocId)).toBe('0|16000|0;0|0|0');
    expect(result.get(bodyLocId)).toBe('0|16000|0;0|0|0');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('maestro random span', async () => {
    const maestroCh = coreMaestroScriptCh(true);
    addEvent(maestroCh, 0, 14, {
      channel: 4,
      isServo: true,
      minGapMs: 400,
      maxGapMs: 2000,
      minPos: 20,
      maxPos: 100,
      minMove: 15,
      maxMove: 60,
      minSpeed: 0,
      maxSpeed: 0,
    } as RandomMaestroEvent);

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('6|14000|3|4|14000|400|2000|20|100|15|60|0|0|0;0|0|0');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('maestro random span sends its speed range, then accel 0', async () => {
    const maestroCh = coreMaestroScriptCh(true);
    addEvent(maestroCh, 0, 14, servoSpan({ minSpeed: 20, maxSpeed: 60 }));

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('6|14000|3|4|14000|400|2000|20|100|15|60|20|60|0;0|0|0');
  });

  it('null maxMove is sent as 0', async () => {
    const maestroCh = coreMaestroScriptCh(true);
    addEvent(maestroCh, 0, 14, servoSpan({ maxMove: null }));

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('6|14000|3|4|14000|400|2000|20|100|15|0|0|0|0;0|0|0');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('a 2.01 s gap is sent as 2010', async () => {
    const gpioCh = coreGpioScriptCh();
    const minGapMs = 2.01 * 1000;
    expect(minGapMs).toBe(2009.9999999999998);
    addEvent(gpioCh, 0, 10, { minGapMs, maxGapMs: 3000 } as RandomGpioEvent);

    const core = (await convert(gpioCh)).get(coreLocId);

    expect(core).toContain('7|10000|5|10000|2010|3000');
    expect(core).not.toContain('.');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('a gpio max gap is rounded too', async () => {
    const gpioCh = coreGpioScriptCh();
    const maxGapMs = 2.03 * 1000;
    expect(maxGapMs).toBe(2029.9999999999998);
    addEvent(gpioCh, 0, 10, { minGapMs: 50, maxGapMs } as RandomGpioEvent);

    const result = await convert(gpioCh);

    expect(result.get(coreLocId)).toBe('7|10000|5|10000|50|2030;0|0|0');
  });

  it('maestro gaps are rounded too', async () => {
    const maestroCh = coreMaestroScriptCh(true);
    addEvent(maestroCh, 0, 14, servoSpan({ minGapMs: 2.01 * 1000, maxGapMs: 2.03 * 1000 }));

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('6|14000|3|4|14000|2010|2030|20|100|15|60|0|0|0;0|0|0');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('a 16.1 → 16.2 s span with a 100 ms min gap is valid', async () => {
    const gpioCh = coreGpioScriptCh();
    expect(16.2 * 1000 - 16.1 * 1000).toBe(99.99999999999818);
    addEvent(gpioCh, 16.1, 16.2, { minGapMs: 100, maxGapMs: 100 } as RandomGpioEvent);

    const result = await convert(gpioCh);

    expect(result.get(coreLocId)).toBe('0|16100|0;7|100|5|100|100|100;0|0|0');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('digital maestro span zeroes the servo fields', async () => {
    const maestroCh = coreMaestroScriptCh(false);
    addEvent(maestroCh, 0, 14, servoSpan({ isServo: false, minSpeed: 30, maxSpeed: 7 }));

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('6|14000|3|4|14000|400|2000|0|0|0|0|0|0|0;0|0|0');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  // A stale tab's payload (speed/acceleration, no minSpeed) on a toggle still
  // plays: a digital channel sends seven 0s whatever the payload holds.
  it('an old-shape digital maestro span still plays as seven 0s', async () => {
    const maestroCh = coreMaestroScriptCh(false);
    const oldShape = {
      ...omit(servoSpan({ isServo: false }), 'minSpeed', 'maxSpeed'),
      speed: 30,
      acceleration: 0,
    } as unknown as RandomMaestroEvent;
    addEvent(maestroCh, 0, 14, oldShape);

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('6|14000|3|4|14000|400|2000|0|0|0|0|0|0|0;0|0|0');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("a span's end extends every location's end buffer", async () => {
    const domeCh = domeSerialScriptCh();
    addEvent(domeCh, 5, null, { value: 'dome 5' } as GenericSerialEvent);
    const gpioCh = coreGpioScriptCh();
    addEvent(gpioCh, 0, 20, { minGapMs: 50, maxGapMs: 400 } as RandomGpioEvent);

    const result = await convert(domeCh, gpioCh);

    expect(result.get(domeLocId)).toBe('0|5000|0;3|15000|2|9602|dome 5;0|0|0');
    expect(result.get(coreLocId)).toBe('7|20000|5|20000|50|400;0|0|0');
    expect(result.get(bodyLocId)).toBe('0|20000|0;0|0|0');
  });

  // A core Maestro span at 4.0 → 9.0 s that breaks one rule (brokenServoSpan),
  // between GPIO points at 1.0 and 6.0 s on a second core channel.
  function invalidSpanBetweenGpioPoints() {
    const maestroCh = coreMaestroScriptCh(true);
    const span = addEvent(maestroCh, 4, 9, brokenServoSpan());
    const gpioCh = coreGpioScriptCh();
    addEvent(gpioCh, 1, null, { setHigh: true } as GpioEvent);
    addEvent(gpioCh, 6, null, { setHigh: false } as GpioEvent);
    return { channels: [maestroCh, gpioCh], span };
  }

  it('an invalid span becomes a buffer that keeps the delay chain', async () => {
    const { channels, span } = invalidSpanBetweenGpioPoints();

    const result = await convert(...channels);

    expect(result.get(coreLocId)).toBe('0|1000|0;5|3000|5|1;0|2000|0;5|3000|5|0;0|0|0');
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      `ScriptConverter: skipping random span ${span.id} on channel ${channels[0].id} in script ${scriptId}: ` +
        'minMove 81 is not between 1 and the range (80)',
    );
  });

  it('an invalid span still extends the script to its end time', async () => {
    const { channels } = invalidSpanBetweenGpioPoints();

    const result = await convert(...channels);

    expect(result.get(domeLocId)).toBe('0|9000|0;0|0|0');
    expect(result.get(bodyLocId)).toBe('0|9000|0;0|0|0');
  });

  it('a span whose gpio channel mapping is missing is skipped, not thrown', async () => {
    mockRepo.getGpioChannelMap.calledWith().mockResolvedValue(new Map());
    const gpioCh = coreGpioScriptCh();
    const span = addEvent(gpioCh, 2, 16, { minGapMs: 50, maxGapMs: 400 } as RandomGpioEvent);
    const domeCh = domeSerialScriptCh();
    addEvent(domeCh, 5, null, { value: 'dome 5' } as GenericSerialEvent);

    const result = await convert(gpioCh, domeCh);

    expect(result.get(coreLocId)).toBe('0|2000|0;0|14000|0;0|0|0');
    expect(result.get(domeLocId)).toBe('0|5000|0;3|11000|2|9602|dome 5;0|0|0');
    expect(result.get(bodyLocId)).toBe('0|16000|0;0|0|0');
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(span.id));
  });

  it('a span whose gpio channel number is negative is skipped', async () => {
    mockRepo.getGpioChannelMap.calledWith().mockResolvedValue(new Map([[coreGpioChannelId, -1]]));
    const gpioCh = coreGpioScriptCh();
    const span = addEvent(gpioCh, 2, 16, { minGapMs: 50, maxGapMs: 400 } as RandomGpioEvent);

    const result = await convert(gpioCh);

    expect(result.get(coreLocId)).toBe('0|2000|0;0|14000|0;0|0|0');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(span.id));
  });

  it('a maestro span whose uart idx is negative is skipped', async () => {
    const modules = getModules();
    (modules.get(coreMaestroModId) as UartModule).idx = -1;
    mockRepo.getModules.calledWith().mockResolvedValue(modules);
    const maestroCh = coreMaestroScriptCh(true);
    const span = addEvent(maestroCh, 0, 14, servoSpan());

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('0|14000|0;0|0|0');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(span.id));
  });

  it('a maestro span with no uart module is skipped, not thrown', async () => {
    // Parented to the core I2C module, so the UART lookup finds nothing.
    const maestroCh = { ...coreMaestroScriptCh(true), parentModuleId: coreI2cModId };
    const span = addEvent(maestroCh, 0, 14, servoSpan());

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('0|14000|0;0|0|0');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(span.id));
  });

  it('a maestro span whose channel has no servo/digital setting is skipped', async () => {
    const maestroCh = {
      ...coreMaestroScriptCh(true),
      moduleChannel: new UartChannel(uuid(), coreMaestroModId, '', ModuleSubType.maestro, true),
    };
    const span = addEvent(maestroCh, 0, 14, servoSpan());

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('0|14000|0;0|0|0');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(span.id));
  });

  it('a span whose payload is not an object is skipped, not thrown', async () => {
    const gpioCh = coreGpioScriptCh();
    const nullSpan = addEvent(gpioCh, 2, 4, null as unknown as RandomGpioEvent);
    const maestroCh = coreMaestroScriptCh(true);
    const stringSpan = addEvent(maestroCh, 6, 8, 'junk' as unknown as RandomMaestroEvent);
    const domeCh = domeSerialScriptCh();
    addEvent(domeCh, 5, null, { value: 'dome 5' } as GenericSerialEvent);

    const result = await convert(gpioCh, maestroCh, domeCh);

    expect(result.get(coreLocId)).toBe('0|2000|0;0|4000|0;0|2000|0;0|0|0');
    expect(result.get(domeLocId)).toBe('0|5000|0;3|3000|2|9602|dome 5;0|0|0');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(nullSpan.id));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(stringSpan.id));
  });

  it('a span whose end is before its start ends the script at its start', async () => {
    const gpioCh = coreGpioScriptCh();
    addEvent(gpioCh, 10, 5, { minGapMs: 50, maxGapMs: 400 } as RandomGpioEvent);

    const result = await convert(gpioCh);

    expect(result.get(coreLocId)).toBe('0|10000|0;0|0|0');
    expect(result.get(domeLocId)).toBe('0|10000|0;0|0|0');
  });

  it.each([NaN, Infinity])('a span ending at %s does not move the end buffers', async (end) => {
    const gpioCh = coreGpioScriptCh();
    addEvent(gpioCh, 2, end, { minGapMs: 50, maxGapMs: 400 } as RandomGpioEvent);
    const domeCh = domeSerialScriptCh();
    addEvent(domeCh, 5, null, { value: 'dome 5' } as GenericSerialEvent);

    const result = await convert(gpioCh, domeCh);

    expect(result.get(coreLocId)).toBe('0|2000|0;0|3000|0;0|0|0');
    expect(result.get(domeLocId)).toBe('0|5000|0;3|0|2|9602|dome 5');
    expect(result.get(bodyLocId)).toBe('0|5000|0;0|0|0');
  });

  it('a span whose gpio channel number is not an integer is skipped', async () => {
    mockRepo.getGpioChannelMap.calledWith().mockResolvedValue(new Map([[coreGpioChannelId, 2.5]]));
    const gpioCh = coreGpioScriptCh();
    const span = addEvent(gpioCh, 2, 16, { minGapMs: 50, maxGapMs: 400 } as RandomGpioEvent);

    const result = await convert(gpioCh);

    expect(result.get(coreLocId)).toBe('0|2000|0;0|14000|0;0|0|0');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(span.id));
  });

  it('a maestro span whose uart idx is not an integer is skipped', async () => {
    const modules = getModules();
    (modules.get(coreMaestroModId) as UartModule).idx = 1.5;
    mockRepo.getModules.calledWith().mockResolvedValue(modules);
    const maestroCh = coreMaestroScriptCh(true);
    const span = addEvent(maestroCh, 0, 14, servoSpan());

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('0|14000|0;0|0|0');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(span.id));
  });

  it("a maestro span sends its payload's channel, not the module channel's number", async () => {
    // saveScriptChannel copies the module channel's number into the payload;
    // the converter sends the payload's copy, as the point path does.
    const maestroCh = coreMaestroScriptCh(true, 7);
    addEvent(maestroCh, 0, 14, servoSpan({ channel: 4 }));

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('6|14000|3|4|14000|400|2000|20|100|15|60|0|0|0;0|0|0');
  });

  it('a gpio span followed by a point sends the delta to the point, not its span length', async () => {
    const gpioCh = coreGpioScriptCh();
    addEvent(gpioCh, 2, 16, { minGapMs: 50, maxGapMs: 400 } as RandomGpioEvent);
    addEvent(gpioCh, 5, null, { setHigh: true } as GpioEvent);

    const result = await convert(gpioCh);

    expect(result.get(coreLocId)).toBe('0|2000|0;7|3000|5|14000|50|400;5|11000|5|1;0|0|0');
  });

  it('two spans at one time: only the last in wire order carries the delta', async () => {
    const gpioCh = coreGpioScriptCh();
    addEvent(gpioCh, 2, 16, { minGapMs: 50, maxGapMs: 400 } as RandomGpioEvent);
    addEvent(gpioCh, 5, null, { setHigh: true } as GpioEvent);
    const maestroCh = coreMaestroScriptCh(true);
    addEvent(maestroCh, 2, 10, servoSpan());

    const result = await convert(gpioCh, maestroCh);

    expect(result.get(coreLocId)).toBe(
      '0|2000|0;6|0|3|4|8000|400|2000|20|100|15|60|0|0|0;7|3000|5|14000|50|400;5|11000|5|1;0|0|0',
    );
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('a span sharing its start with an earlier-listed point carries no delta', async () => {
    const gpioCh = coreGpioScriptCh();
    addEvent(gpioCh, 1, null, { setHigh: true } as GpioEvent);
    const maestroCh = coreMaestroScriptCh(true);
    addEvent(maestroCh, 1, 5, servoSpan());

    const result = await convert(gpioCh, maestroCh);

    expect(result.get(coreLocId)).toBe(
      '0|1000|0;6|0|3|4|4000|400|2000|20|100|15|60|0|0|0;5|4000|5|1;0|0|0',
    );
  });

  it('a skipped span sharing its start with a point carries no delta', async () => {
    const gpioCh = coreGpioScriptCh();
    addEvent(gpioCh, 1, null, { setHigh: true } as GpioEvent);
    const maestroCh = coreMaestroScriptCh(true);
    addEvent(maestroCh, 1, 5, brokenServoSpan());

    const result = await convert(gpioCh, maestroCh);

    expect(result.get(coreLocId)).toBe('0|1000|0;0|0|0;5|4000|5|1;0|0|0');
  });

  it('a digital span with only the gaps and a 20 ms min gap is sent', async () => {
    const maestroCh = coreMaestroScriptCh(false);
    addEvent(maestroCh, 0, 14, {
      channel: 4,
      isServo: false,
      minGapMs: 20,
      maxGapMs: 50,
    } as RandomMaestroEvent);

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('6|14000|3|4|14000|20|50|0|0|0|0|0|0|0;0|0|0');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('a digital span with no channel in its payload is skipped', async () => {
    const maestroCh = coreMaestroScriptCh(false);
    const span = addEvent(maestroCh, 0, 14, {
      isServo: false,
      minGapMs: 400,
      maxGapMs: 2000,
    } as RandomMaestroEvent);

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('0|14000|0;0|0|0');
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(`${span.id}.*channel undefined is not an integer`)),
    );
  });

  it("a span whose gap can't become a primitive is skipped, not thrown", async () => {
    // JSON can carry an object whose toString / valueOf aren't functions;
    // Math.round and string interpolation both throw on it
    const unprintable = { toString: 1, valueOf: 1 } as unknown as number;
    const gpioCh = coreGpioScriptCh();
    const gpioSpan = addEvent(gpioCh, 2, 4, { minGapMs: unprintable, maxGapMs: 400 });
    const maestroCh = coreMaestroScriptCh(true);
    const maestroSpan = addEvent(maestroCh, 6, 8, servoSpan({ minPos: unprintable }));
    const domeCh = domeSerialScriptCh();
    addEvent(domeCh, 5, null, { value: 'dome 5' } as GenericSerialEvent);

    const result = await convert(gpioCh, maestroCh, domeCh);

    expect(result.get(coreLocId)).toBe('0|2000|0;0|4000|0;0|2000|0;0|0|0');
    expect(result.get(domeLocId)).toBe('0|5000|0;3|3000|2|9602|dome 5;0|0|0');
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(`${gpioSpan.id}.*unexpected error`)),
    );
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(`${maestroSpan.id}.*unexpected error`)),
    );
    expect(logger.error).toHaveBeenCalledTimes(2);
  });

  // The bad row's own controller still gets a NaN delta (PLAN.md Backlog:
  // non-finite event times); this pins only that it can't spread.
  it("a point with a NaN start does not poison other locations' end buffers", async () => {
    const domeCh = domeSerialScriptCh();
    addEvent(domeCh, NaN, null, { value: 'bad row' } as GenericSerialEvent);
    const gpioCh = coreGpioScriptCh();
    addEvent(gpioCh, 0, 10, { minGapMs: 50, maxGapMs: 400 } as RandomGpioEvent);

    const result = await convert(domeCh, gpioCh);

    expect(result.get(coreLocId)).toBe('7|10000|5|10000|50|400;0|0|0');
    expect(result.get(bodyLocId)).toBe('0|10000|0;0|0|0');
  });

  it('a span on a disabled gpio channel is skipped and says so', async () => {
    mockRepo.getGpioChannelMap.calledWith().mockResolvedValue(new Map());
    const gpioCh = coreGpioScriptCh(false);
    const span = addEvent(gpioCh, 2, 16, { minGapMs: 50, maxGapMs: 400 } as RandomGpioEvent);

    const result = await convert(gpioCh);

    expect(result.get(coreLocId)).toBe('0|2000|0;0|14000|0;0|0|0');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(span.id));
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining(`GPIO channel 5 (${coreGpioChannelId}) is disabled`),
    );
  });

  it('a span on a sub-type without a span payload is skipped', async () => {
    const domeCh = domeSerialScriptCh();
    const span = addEvent(domeCh, 1, 3, { value: 'not a span' } as GenericSerialEvent);

    const result = await convert(domeCh);

    expect(result.get(domeLocId)).toBe('0|1000|0;0|2000|0;0|0|0');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(span.id));
  });

  it("a maestro span follows the channel's servo/digital setting, not the payload's", async () => {
    const maestroCh = coreMaestroScriptCh(false);
    addEvent(maestroCh, 0, 14, servoSpan({ isServo: true, minSpeed: 30, maxSpeed: 70 }));

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('6|14000|3|4|14000|400|2000|0|0|0|0|0|0|0;0|0|0');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('a digital payload on a servo channel is validated as servo', async () => {
    const maestroCh = coreMaestroScriptCh(true);
    const span = addEvent(maestroCh, 0, 14, {
      channel: 4,
      isServo: false,
      minGapMs: 400,
      maxGapMs: 2000,
    } as RandomMaestroEvent);

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('0|14000|0;0|0|0');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(span.id));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('minPos undefined'));
  });

  it('a maestro span with no channel in its payload is skipped', async () => {
    const maestroCh = coreMaestroScriptCh(true);
    const payload: Partial<RandomMaestroEvent> = servoSpan();
    delete payload.channel;
    const span = addEvent(maestroCh, 0, 14, payload as RandomMaestroEvent);

    const result = await convert(maestroCh);

    expect(result.get(coreLocId)).toBe('0|14000|0;0|0|0');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(span.id));
  });

  it('a maestro span whose channel is still -1 is skipped', async () => {
    const maestroCh = coreMaestroScriptCh(true);
    const span = addEvent(maestroCh, 1, 5, servoSpan({ channel: -1 }));
    const gpioCh = coreGpioScriptCh();
    addEvent(gpioCh, 3, null, { setHigh: true } as GpioEvent);

    const result = await convert(maestroCh, gpioCh);

    expect(result.get(coreLocId)).toBe('0|1000|0;0|2000|0;5|2000|5|1;0|0|0');
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(span.id));
  });

  describe('skippedSpans', () => {
    const validGpioSpan = () => ({ minGapMs: 50, maxGapMs: 400 }) as RandomGpioEvent;
    const notAnObject = null as unknown as RandomGpioEvent;

    // Reasons are written out, not read from the enum: they are wire codes.
    function skip(span: ScriptEvent, ch: ScriptChannel, reason: string) {
      return { eventId: span.id, scriptChannelId: ch.id, reason };
    }

    // A conversion that throws reports nothing too, so the commands are
    // checked as well.
    it('a valid span reports nothing', async () => {
      const gpioCh = coreGpioScriptCh();
      addEvent(gpioCh, 2, 16, validGpioSpan());
      const maestroCh = coreMaestroScriptCh(true);
      addEvent(maestroCh, 0, 14, servoSpan());
      const converter = new ScriptConverter(mockRepo);

      const result = await convertWith(converter, [gpioCh, maestroCh]);

      expect(result.get(coreLocId)).toBe(
        '6|2000|3|4|14000|400|2000|20|100|15|60|0|0|0;7|14000|5|14000|50|400;0|0|0',
      );
      expect(converter.skippedSpans()).toEqual([]);
    });

    it.each([
      ['null', null],
      ['a string', 'junk'],
      ['a number', 7],
    ])('a payload that is %s reports SPAN_PAYLOAD_INVALID', async (_label, payload) => {
      const gpioCh = coreGpioScriptCh();
      const span = addEvent(gpioCh, 2, 4, payload as unknown as RandomGpioEvent);

      expect(await skipsFor(gpioCh)).toEqual([skip(span, gpioCh, 'SPAN_PAYLOAD_INVALID')]);
    });

    it('a gpio span with no channel mapping reports SPAN_CHANNEL_NOT_FOUND', async () => {
      mockRepo.getGpioChannelMap.calledWith().mockResolvedValue(new Map());
      const gpioCh = coreGpioScriptCh();
      const span = addEvent(gpioCh, 2, 16, validGpioSpan());

      expect(await skipsFor(gpioCh)).toEqual([skip(span, gpioCh, 'SPAN_CHANNEL_NOT_FOUND')]);
    });

    it('a maestro span with no uart module reports SPAN_CHANNEL_NOT_FOUND', async () => {
      // Parented to the core I2C module, so the UART lookup finds nothing.
      const maestroCh = { ...coreMaestroScriptCh(true), parentModuleId: coreI2cModId };
      const span = addEvent(maestroCh, 0, 14, servoSpan());

      expect(await skipsFor(maestroCh)).toEqual([skip(span, maestroCh, 'SPAN_CHANNEL_NOT_FOUND')]);
    });

    it('a maestro span whose channel is not a Maestro channel reports SPAN_CHANNEL_NOT_FOUND', async () => {
      const maestroCh = {
        ...coreMaestroScriptCh(true),
        moduleChannel: new UartChannel(uuid(), coreMaestroModId, '', ModuleSubType.maestro, true),
      };
      const span = addEvent(maestroCh, 0, 14, servoSpan());

      expect(await skipsFor(maestroCh)).toEqual([skip(span, maestroCh, 'SPAN_CHANNEL_NOT_FOUND')]);
    });

    // A stale browser tab, or a span row inserted by hand in the old shape: the
    // migration converted the saved ones once, and nothing reads both shapes.
    it('an old-shape maestro payload reports SPAN_PARAMETERS_INVALID, naming minSpeed', async () => {
      const maestroCh = coreMaestroScriptCh(true);
      const oldShape = {
        ...omit(servoSpan(), 'minSpeed', 'maxSpeed'),
        speed: 30,
        acceleration: 0,
      } as unknown as RandomMaestroEvent;
      const span = addEvent(maestroCh, 0, 14, oldShape);

      expect(await skipsFor(maestroCh)).toEqual([skip(span, maestroCh, 'SPAN_PARAMETERS_INVALID')]);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringMatching(new RegExp(`${span.id}.*minSpeed undefined is not an integer`)),
      );
    });

    it('a span breaking a span rule reports SPAN_PARAMETERS_INVALID', async () => {
      const { channels, span } = invalidSpanBetweenGpioPoints();

      expect(await skipsFor(...channels)).toEqual([
        skip(span, channels[0], 'SPAN_PARAMETERS_INVALID'),
      ]);
    });

    // Fixed on the Modules page, not in the script (Jeff, 2026-12-01).
    it('a gpio channel number below 0 reports SPAN_CHANNEL_NOT_FOUND', async () => {
      mockRepo.getGpioChannelMap.calledWith().mockResolvedValue(new Map([[coreGpioChannelId, -1]]));
      const gpioCh = coreGpioScriptCh();
      const span = addEvent(gpioCh, 2, 16, validGpioSpan());

      expect(await skipsFor(gpioCh)).toEqual([skip(span, gpioCh, 'SPAN_CHANNEL_NOT_FOUND')]);
    });

    it('a uart idx below 0 reports SPAN_CHANNEL_NOT_FOUND', async () => {
      const modules = getModules();
      (modules.get(coreMaestroModId) as UartModule).idx = -1;
      mockRepo.getModules.calledWith().mockResolvedValue(modules);
      const maestroCh = coreMaestroScriptCh(true);
      const span = addEvent(maestroCh, 0, 14, servoSpan());

      expect(await skipsFor(maestroCh)).toEqual([skip(span, maestroCh, 'SPAN_CHANNEL_NOT_FOUND')]);
    });

    // The firmware refuses a span on a disabled channel (DISABLED_CHANNEL), so
    // it is sent as a no-op and reported, as a disabled GPIO channel is.
    it('a maestro span on a disabled channel is sent as a no-op and reports SPAN_CHANNEL_NOT_FOUND', async () => {
      const maestroCh = coreMaestroScriptCh(true, 4, false);
      const span = addEvent(maestroCh, 0, 14, servoSpan());
      const converter = new ScriptConverter(mockRepo);

      const result = await convertWith(converter, [maestroCh]);

      expect(result.get(coreLocId)).toBe('0|14000|0;0|0|0');
      expect(converter.skippedSpans()).toEqual([skip(span, maestroCh, 'SPAN_CHANNEL_NOT_FOUND')]);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining(`Maestro channel 4 (${maestroCh.moduleChannelId}) is disabled`),
      );
    });

    // Channel problems are checked before the span's own rules: the warning
    // then points to the Modules page, the blocker to fix first.
    it('a disabled maestro channel wins over a broken span rule', async () => {
      const maestroCh = coreMaestroScriptCh(true, 4, false);
      const span = addEvent(maestroCh, 0, 14, brokenServoSpan());

      expect(await skipsFor(maestroCh)).toEqual([skip(span, maestroCh, 'SPAN_CHANNEL_NOT_FOUND')]);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/is disabled$/));
    });

    it('a gpio channel number below 0 wins over a broken span rule', async () => {
      mockRepo.getGpioChannelMap
        .calledWith()
        .mockImplementation(async () => new Map([[coreGpioChannelId, -1]]));
      const gpioCh = coreGpioScriptCh();
      const span = addEvent(gpioCh, 2, 16, { minGapMs: 10, maxGapMs: 400 } as RandomGpioEvent);

      expect(await skipsFor(gpioCh)).toEqual([skip(span, gpioCh, 'SPAN_CHANNEL_NOT_FOUND')]);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringMatching(/GPIO channel -1 is not an integer ≥ 0$/),
      );
    });

    it('a uart idx below 0 wins over a broken span rule', async () => {
      const modules = getModules();
      (modules.get(coreMaestroModId) as UartModule).idx = -1;
      mockRepo.getModules.calledWith().mockResolvedValue(modules);
      const maestroCh = coreMaestroScriptCh(true);
      const span = addEvent(maestroCh, 0, 14, brokenServoSpan());

      expect(await skipsFor(maestroCh)).toEqual([skip(span, maestroCh, 'SPAN_CHANNEL_NOT_FOUND')]);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringMatching(/UART idx -1 is not an integer ≥ 0$/),
      );
    });

    it('a span on a sub-type without spans reports SPAN_UNSUPPORTED_SUBTYPE', async () => {
      const domeCh = domeSerialScriptCh();
      const span = addEvent(domeCh, 1, 3, { value: 'not a span' } as GenericSerialEvent);

      expect(await skipsFor(domeCh)).toEqual([skip(span, domeCh, 'SPAN_UNSUPPORTED_SUBTYPE')]);
    });

    it('a conversion that throws reports SPAN_CONVERSION_ERROR', async () => {
      // Math.round throws on an object whose toString / valueOf aren't functions
      const unprintable = { toString: 1, valueOf: 1 } as unknown as number;
      const gpioCh = coreGpioScriptCh();
      const span = addEvent(gpioCh, 2, 4, { minGapMs: unprintable, maxGapMs: 400 });

      expect(await skipsFor(gpioCh)).toEqual([skip(span, gpioCh, 'SPAN_CONVERSION_ERROR')]);
    });

    it('every skipped span in the script is reported', async () => {
      const gpioCh = coreGpioScriptCh();
      const gpioSpan = addEvent(gpioCh, 2, 4, notAnObject);
      addEvent(gpioCh, 6, 9, validGpioSpan());
      const domeCh = domeSerialScriptCh();
      const domeSpan = addEvent(domeCh, 1, 3, { value: 'not a span' } as GenericSerialEvent);

      const skipped = await skipsFor(gpioCh, domeCh);

      expect(skipped).toHaveLength(2);
      expect(skipped).toEqual(
        expect.arrayContaining([
          skip(gpioSpan, gpioCh, 'SPAN_PAYLOAD_INVALID'),
          skip(domeSpan, domeCh, 'SPAN_UNSUPPORTED_SUBTYPE'),
        ]),
      );
    });

    it('a conversion does not report the skips of the one before', async () => {
      const converter = new ScriptConverter(mockRepo);
      const badCh = coreGpioScriptCh();
      addEvent(badCh, 2, 4, notAnObject);
      await convertWith(converter, [badCh]);
      expect(converter.skippedSpans()).toHaveLength(1);

      const goodCh = coreGpioScriptCh();
      addEvent(goodCh, 2, 16, validGpioSpan());
      const second = await convertWith(converter, [goodCh]);

      // the second conversion ran (a throw would also report nothing)
      expect(second.get(coreLocId)).toBe('0|2000|0;7|14000|5|14000|50|400;0|0|0');
      expect(converter.skippedSpans()).toEqual([]);
    });

    // A point whose GPIO channel is missing refuses the script (T-026), so
    // convertScript returns an empty map and no controller gets the span.
    // Conversion runs backwards in time, so the later span is recorded before
    // the point's problem.
    it('a refused conversion reports no spans', async () => {
      mockRepo.getGpioChannelMap.calledWith().mockResolvedValue(new Map());
      const gpioCh = coreGpioScriptCh();
      addEvent(gpioCh, 1, null, { setHigh: true } as GpioEvent);
      addEvent(gpioCh, 2, 16, validGpioSpan());
      const converter = new ScriptConverter(mockRepo);

      const result = await convertWith(converter, [gpioCh]);

      expect(result.size).toBe(0);
      expect(converter.skippedSpans()).toEqual([]);
    });

    it('the list from one conversion is not changed by the next', async () => {
      const converter = new ScriptConverter(mockRepo);
      const firstCh = coreGpioScriptCh();
      const firstSpan = addEvent(firstCh, 2, 4, notAnObject);
      await convertWith(converter, [firstCh]);
      const first = converter.skippedSpans();

      const secondCh = domeSerialScriptCh();
      addEvent(secondCh, 1, 3, { value: 'not a span' } as GenericSerialEvent);
      await convertWith(converter, [secondCh]);

      expect(first).toEqual([skip(firstSpan, firstCh, 'SPAN_PAYLOAD_INVALID')]);
    });
  });

  // T-026: a script plays whole or not at all, so any point event that can't
  // be converted refuses the whole upload.
  describe('uploadProblems', () => {
    // Codes are written out, not read from the enum: they are wire codes.
    function problem(code: string, evt: ScriptEvent | null, ch: ScriptChannel | null) {
      return { code, eventId: evt?.id ?? null, scriptChannelId: ch?.id ?? null };
    }

    function i2cScriptCh(parentModuleId: string): ScriptChannel {
      const i2cChannel = new I2cChannel(uuid(), parentModuleId, '', true);
      return {
        id: uuid(),
        scriptId: '',
        channelType: ScriptChannelType.GENERIC_I2C,
        parentModuleId,
        moduleChannelId: i2cChannel.id,
        moduleChannelType: ModuleChannelTypes.I2cChannel,
        moduleChannel: i2cChannel,
        maxDuration: 0,
        events: {},
        label: null,
        channelState: ScriptChannelState.Ok,
      };
    }

    async function problemsFor(...channels: ScriptChannel[]) {
      const converter = new ScriptConverter(mockRepo);
      await convertWith(converter, channels);
      return converter.uploadProblems();
    }

    // A converter's commands for core: a Maestro point at 1 s, a GPIO point at 3 s.
    const validCoreCommands = '0|1000|0;1|2000|3|4|1500|0|0;5|0|5|1';

    function validCoreChannels(): ScriptChannel[] {
      const maestroCh = coreMaestroScriptCh(true);
      addEvent(maestroCh, 1, null, maestroPoint());
      const gpioCh = coreGpioScriptCh();
      addEvent(gpioCh, 3, null, { setHigh: true } as GpioEvent);
      return [maestroCh, gpioCh];
    }

    it('a script that converts reports nothing', async () => {
      const converter = new ScriptConverter(mockRepo);

      const result = await convertWith(converter, validCoreChannels());

      expect(result.get(coreLocId)).toBe(validCoreCommands);
      expect(converter.uploadProblems()).toEqual([]);
    });

    //#region SCRIPT_CHANNEL_UNAVAILABLE

    it('a gpio point with no channel mapping reports SCRIPT_CHANNEL_UNAVAILABLE', async () => {
      mockRepo.getGpioChannelMap.calledWith().mockResolvedValue(new Map());
      const gpioCh = coreGpioScriptCh();
      const point = addEvent(gpioCh, 1, null, { setHigh: true } as GpioEvent);

      expect(await problemsFor(gpioCh)).toEqual([
        problem('SCRIPT_CHANNEL_UNAVAILABLE', point, gpioCh),
      ]);
    });

    // getGpioChannelMap holds enabled channels only; the warn line says why
    it('a gpio point on a disabled channel reports SCRIPT_CHANNEL_UNAVAILABLE and logs why', async () => {
      mockRepo.getGpioChannelMap.calledWith().mockResolvedValue(new Map());
      const gpioCh = coreGpioScriptCh(false);
      const point = addEvent(gpioCh, 1, null, { setHigh: true } as GpioEvent);

      expect(await problemsFor(gpioCh)).toEqual([
        problem('SCRIPT_CHANNEL_UNAVAILABLE', point, gpioCh),
      ]);
      expect(warnSpy).toHaveBeenCalledWith(
        `ScriptConverter: can't convert event ${point.id} on channel ${gpioCh.id} in script ${scriptId}: ` +
          `GPIO channel ${coreGpioChannelNumber} (${coreGpioChannelId}) is disabled`,
      );
    });

    // Parented to the core I2C module, so the UART lookup finds nothing.
    it.each([
      ['generic serial', ModuleSubType.genericSerial, { value: 'hello' } as GenericSerialEvent],
      [
        'HCR',
        ModuleSubType.humanCyborgRelationsSerial,
        { commands: [] } as unknown as HumanCyborgRelationsEvent,
      ],
      ['Kangaroo', ModuleSubType.kangaroo, {} as KangarooEvent],
      ['Maestro', ModuleSubType.maestro, maestroPoint()],
    ])(
      'a %s point with no UART module reports SCRIPT_CHANNEL_UNAVAILABLE',
      async (_label, subType, payload) => {
        const ch = uartScriptCh(subType, coreI2cModId);
        const point = addEvent(ch, 1, null, payload);

        expect(await problemsFor(ch)).toEqual([problem('SCRIPT_CHANNEL_UNAVAILABLE', point, ch)]);
      },
    );

    it('an i2c point with no I2C module reports SCRIPT_CHANNEL_UNAVAILABLE', async () => {
      // Parented to a UART module, so the I2C lookup finds nothing.
      const ch = i2cScriptCh(coreGenSerialModId);
      const point = addEvent(ch, 1, null, { message: 'hi' } as I2cEvent);

      expect(await problemsFor(ch)).toEqual([problem('SCRIPT_CHANNEL_UNAVAILABLE', point, ch)]);
    });

    // One entry for the channel, not one per event: every event on it is lost.
    it('a channel whose module is gone reports one channel-level SCRIPT_CHANNEL_UNAVAILABLE', async () => {
      const ch = { ...domeSerialScriptCh(), parentModuleId: uuid() };
      addEvent(ch, 1, null, { value: 'one' } as GenericSerialEvent);
      addEvent(ch, 2, null, { value: 'two' } as GenericSerialEvent);

      expect(await problemsFor(ch)).toEqual([problem('SCRIPT_CHANNEL_UNAVAILABLE', null, ch)]);
    });

    it('a channel with no events whose module is gone is still reported', async () => {
      const ch = { ...domeSerialScriptCh(), parentModuleId: uuid() };

      expect(await problemsFor(ch)).toEqual([problem('SCRIPT_CHANNEL_UNAVAILABLE', null, ch)]);
    });

    // A span on such a channel is lost with it (it never reaches the span path).
    it('a channel holding only a span whose module is gone is refused, not skipped', async () => {
      const gpioCh = { ...coreGpioScriptCh(), parentModuleId: uuid() };
      addEvent(gpioCh, 2, 16, { minGapMs: 50, maxGapMs: 400 } as RandomGpioEvent);
      const converter = new ScriptConverter(mockRepo);

      await convertWith(converter, [gpioCh]);

      expect(converter.uploadProblems()).toEqual([
        problem('SCRIPT_CHANNEL_UNAVAILABLE', null, gpioCh),
      ]);
      expect(converter.skippedSpans()).toEqual([]);
    });

    // The UART module lookup runs before the payload checks: the Modules page
    // is the fix to make first.
    it('a maestro point with no UART module, channel -1 and no position reports the module', async () => {
      const ch = uartScriptCh(ModuleSubType.maestro, coreI2cModId);
      const point = addEvent(ch, 1, null, maestroPoint({ channel: -1, position: NaN }));

      expect(await problemsFor(ch)).toEqual([problem('SCRIPT_CHANNEL_UNAVAILABLE', point, ch)]);
    });

    // T-037: the repository loads a disabled Maestro channel (getGpioChannelMap
    // leaves a disabled GPIO one out), and since AstrOs.ESP T-015 the firmware
    // ignores moves on it, so the script would play without them.
    it.each([
      ['servo', true, 1500],
      ['digital', false, 2500],
    ])(
      'a maestro point on a disabled %s channel reports SCRIPT_CHANNEL_UNAVAILABLE and logs why',
      async (_label, isServo, position) => {
        const ch = coreMaestroScriptCh(isServo, 4, false);
        const point = addEvent(ch, 1, null, maestroPoint({ isServo, position }));

        expect(await problemsFor(ch)).toEqual([problem('SCRIPT_CHANNEL_UNAVAILABLE', point, ch)]);
        expect(warnSpy).toHaveBeenCalledWith(
          `ScriptConverter: can't convert event ${point.id} on channel ${ch.id} in script ${scriptId}: ` +
            `Maestro channel 4 (${ch.moduleChannelId}) is disabled`,
        );
      },
    );

    // As for a missing UART module: the Modules page is the fix to make first.
    it('a maestro point on a disabled channel, with channel -1 and no position, reports the channel', async () => {
      const ch = coreMaestroScriptCh(true, 4, false);
      const point = addEvent(ch, 1, null, maestroPoint({ channel: -1, position: NaN }));

      expect(await problemsFor(ch)).toEqual([problem('SCRIPT_CHANNEL_UNAVAILABLE', point, ch)]);
    });

    // One per event, so the toast counts every move the firmware would skip.
    // (The converter walks a controller's events from the last, so the order
    // isn't asserted.)
    it('each point on a disabled maestro channel is its own problem', async () => {
      const ch = coreMaestroScriptCh(true, 4, false);
      const first = addEvent(ch, 1, null, maestroPoint());
      const second = addEvent(ch, 2, null, maestroPoint({ position: 2000 }));

      const problems = await problemsFor(ch);

      expect(problems).toHaveLength(2);
      expect(problems).toEqual(
        expect.arrayContaining([
          problem('SCRIPT_CHANNEL_UNAVAILABLE', first, ch),
          problem('SCRIPT_CHANNEL_UNAVAILABLE', second, ch),
        ]),
      );
    });

    // Only a point refuses: a disabled channel's spans are skipped (T-010),
    // and one with no events plays nothing either way.
    it('a disabled maestro channel with no events uploads', async () => {
      const maestroCh = coreMaestroScriptCh(true, 4, false);
      const gpioCh = coreGpioScriptCh();
      addEvent(gpioCh, 3, null, { setHigh: true } as GpioEvent);
      const converter = new ScriptConverter(mockRepo);

      const result = await convertWith(converter, [maestroCh, gpioCh]);

      expect(converter.uploadProblems()).toEqual([]);
      expect(result.get(coreLocId)).toBe('0|3000|0;5|0|5|1');
    });

    //#endregion
    //#region SCRIPT_CHANNEL_NEEDS_REPAIR

    // T-037: a channel deleted, or switched between servo and digital, since
    // the script was saved. Opening the script repairs it (the wizard), so it
    // refuses the upload as one problem for the channel, whatever it holds.
    const NEEDS_REPAIR = [
      ['missing', ScriptChannelState.Missing],
      ['type-changed', ScriptChannelState.TypeChanged],
    ] as const;

    // A Maestro servo lane broken as getScriptAllowingMissing (T-034) loads it:
    // a missing one gets the placeholder moduleChannel, a type-changed one its
    // channel as stored now (digital). Add the events first: they keep the
    // types they were saved with.
    function needsRepair(ch: ScriptChannel, state: ScriptChannelState): ScriptChannel {
      if (state === ScriptChannelState.Missing) {
        return {
          ...ch,
          moduleChannel: new BaseChannel('', '', '', ModuleType.none, ModuleSubType.none, false),
          channelState: state,
        };
      }
      (ch.moduleChannel as MaestroChannel).isServo = false;
      return { ...ch, channelState: state };
    }

    // A point refused on its own (channel -1) shows whether the channel's
    // events were converted.
    it.each(NEEDS_REPAIR)(
      'a %s channel reports one channel-level SCRIPT_CHANNEL_NEEDS_REPAIR and converts none of its events',
      async (_label, state) => {
        const ch = coreMaestroScriptCh(true);
        addEvent(ch, 1, null, maestroPoint({ channel: -1 }));
        addEvent(ch, 2, null, maestroPoint());
        const repair = needsRepair(ch, state);

        expect(await problemsFor(repair)).toEqual([
          problem('SCRIPT_CHANNEL_NEEDS_REPAIR', null, repair),
        ]);
      },
    );

    it.each(NEEDS_REPAIR)(
      'a %s channel with no events is still reported',
      async (_label, state) => {
        const repair = needsRepair(coreMaestroScriptCh(true), state);

        expect(await problemsFor(repair)).toEqual([
          problem('SCRIPT_CHANNEL_NEEDS_REPAIR', null, repair),
        ]);
      },
    );

    // Its spans never reach the span path. A span on channel -1 is skipped as
    // servo or digital, and its warn line would show it got there.
    it.each(NEEDS_REPAIR)(
      'a %s channel holding only a span is refused, not skipped',
      async (_label, state) => {
        const ch = coreMaestroScriptCh(true);
        const span = addEvent(ch, 0, 14, servoSpan({ channel: -1 }));
        const repair = needsRepair(ch, state);

        expect(await problemsFor(repair)).toEqual([
          problem('SCRIPT_CHANNEL_NEEDS_REPAIR', null, repair),
        ]);
        expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining(span.id));
      },
    );

    // scriptChannelState calls a channel both disabled and switched
    // TypeChanged: re-enabling it wouldn't fix the script. So its point is
    // never judged by the disabled check.
    it('a type-changed channel that is also disabled reports only SCRIPT_CHANNEL_NEEDS_REPAIR', async () => {
      const ch = coreMaestroScriptCh(true, 4, false);
      addEvent(ch, 1, null, maestroPoint());
      const repair = needsRepair(ch, ScriptChannelState.TypeChanged);

      expect(await problemsFor(repair)).toEqual([
        problem('SCRIPT_CHANNEL_NEEDS_REPAIR', null, repair),
      ]);
    });

    // A deleted module takes its channel rows with it, so a missing channel's
    // module is usually gone too: still the one repair problem.
    it('a missing channel whose module is gone reports only SCRIPT_CHANNEL_NEEDS_REPAIR', async () => {
      const repair = {
        ...needsRepair(coreMaestroScriptCh(true), ScriptChannelState.Missing),
        parentModuleId: uuid(),
      };

      expect(await problemsFor(repair)).toEqual([
        problem('SCRIPT_CHANNEL_NEEDS_REPAIR', null, repair),
      ]);
    });

    // Each lane as the repository stores it, its module (`moduleId`) deleted: a
    // UART or I2C lane's channel row is the module's own (the same id), and a
    // Kangaroo's is deleted with it. Whatever the lane's type, the fix is the
    // wizard, not the Modules page.
    it.each([
      [
        'generic serial',
        (moduleId: string) => ({
          ...uartScriptCh(ModuleSubType.genericSerial, moduleId),
          moduleChannelId: moduleId,
        }),
        { value: 'hello' } as GenericSerialEvent,
      ],
      [
        'HCR',
        (moduleId: string) => ({
          ...uartScriptCh(ModuleSubType.humanCyborgRelationsSerial, moduleId),
          channelType: ScriptChannelType.AUDIO,
          moduleChannelId: moduleId,
        }),
        { commands: [] } as unknown as HumanCyborgRelationsEvent,
      ],
      [
        'Kangaroo',
        (moduleId: string) => ({
          ...uartScriptCh(ModuleSubType.kangaroo, moduleId),
          channelType: ScriptChannelType.KANGAROO,
          moduleChannelType: ModuleChannelTypes.KangarooX2Channel,
          moduleChannelId: uuid(),
        }),
        {} as KangarooEvent,
      ],
      [
        'I2C',
        (moduleId: string) => ({ ...i2cScriptCh(moduleId), moduleChannelId: moduleId }),
        { message: 'hi' } as I2cEvent,
      ],
    ])(
      'a missing %s channel whose module is gone reports only SCRIPT_CHANNEL_NEEDS_REPAIR',
      async (_label, storedLane, payload) => {
        const ch = storedLane(uuid());
        addEvent(ch, 1, null, payload);
        const repair = needsRepair(ch, ScriptChannelState.Missing);

        expect(await problemsFor(repair)).toEqual([
          problem('SCRIPT_CHANNEL_NEEDS_REPAIR', null, repair),
        ]);
        expect(warnSpy).toHaveBeenCalledWith(
          `ScriptConverter: can't convert channel ${repair.id} in script ${scriptId}: ` +
            `${repair.moduleChannelType} ${repair.moduleChannelId} is missing: open the script to repair it`,
        );
      },
    );

    // Deleting a Maestro module breaks every lane on it: one problem each, so
    // the toast counts them all.
    it('each channel that needs repair is its own problem', async () => {
      const first = needsRepair(coreMaestroScriptCh(true, 4), ScriptChannelState.Missing);
      const second = needsRepair(coreMaestroScriptCh(true, 5), ScriptChannelState.Missing);

      expect(await problemsFor(first, second)).toEqual([
        problem('SCRIPT_CHANNEL_NEEDS_REPAIR', null, first),
        problem('SCRIPT_CHANNEL_NEEDS_REPAIR', null, second),
      ]);
    });

    // A state added later refuses until the converter is taught it, as the
    // scripter's wizard opens for any state but ok.
    it('a channel in a state the converter does not know reports SCRIPT_CHANNEL_NEEDS_REPAIR', async () => {
      const ch = coreMaestroScriptCh(true);
      addEvent(ch, 1, null, maestroPoint());
      const unknown = { ...ch, channelState: 'renamed' as unknown as ScriptChannelState };

      expect(await problemsFor(unknown)).toEqual([
        problem('SCRIPT_CHANNEL_NEEDS_REPAIR', null, unknown),
      ]);
    });

    it.each(NEEDS_REPAIR)(
      "a %s channel logs its state and its channel's id",
      async (_label, state) => {
        const repair = needsRepair(coreMaestroScriptCh(true), state);

        await problemsFor(repair);

        expect(warnSpy).toHaveBeenCalledWith(
          `ScriptConverter: can't convert channel ${repair.id} in script ${scriptId}: ` +
            `MaestroChannel ${repair.moduleChannelId} is ${state}: open the script to repair it`,
        );
      },
    );

    // The rest of the script still converts, so every problem is listed.
    it('a channel that needs repair is listed with the other problems', async () => {
      mockRepo.getGpioChannelMap.calledWith().mockResolvedValue(new Map());
      const gpioCh = coreGpioScriptCh();
      const gpioPoint = addEvent(gpioCh, 3, null, { setHigh: true } as GpioEvent);
      const repair = needsRepair(coreMaestroScriptCh(true), ScriptChannelState.Missing);

      expect(await problemsFor(repair, gpioCh)).toEqual([
        problem('SCRIPT_CHANNEL_NEEDS_REPAIR', null, repair),
        problem('SCRIPT_CHANNEL_UNAVAILABLE', gpioPoint, gpioCh),
      ]);
    });

    //#endregion
    //#region SCRIPT_EVENT_INVALID

    // A position that isn't a finite number aborts the firmware's std::stoi.
    it.each([
      ['missing', undefined],
      ['null', null],
      ['empty text', ''],
      ['NaN', NaN],
    ])(
      'a maestro point whose position is %s reports SCRIPT_EVENT_INVALID',
      async (_label, position) => {
        const ch = coreMaestroScriptCh(true);
        const point = addEvent(
          ch,
          1,
          null,
          maestroPoint({ position: position as unknown as number }),
        );

        expect(await problemsFor(ch)).toEqual([problem('SCRIPT_EVENT_INVALID', point, ch)]);
        expect(warnSpy).toHaveBeenCalledWith(
          `ScriptConverter: can't convert event ${point.id} on channel ${ch.id} in script ${scriptId}: ` +
            `position ${String(position)} is not a number`,
        );
      },
    );

    it('a maestro point whose channel is still -1 reports SCRIPT_EVENT_INVALID', async () => {
      const ch = coreMaestroScriptCh(true);
      const point = addEvent(ch, 1, null, maestroPoint({ channel: -1 }));

      expect(await problemsFor(ch)).toEqual([problem('SCRIPT_EVENT_INVALID', point, ch)]);
    });

    it('a maestro point on channel 0 converts', async () => {
      const ch = coreMaestroScriptCh(true, 0);
      addEvent(ch, 1, null, maestroPoint({ channel: 0 }));
      const converter = new ScriptConverter(mockRepo);

      const result = await convertWith(converter, [ch]);

      expect(converter.uploadProblems()).toEqual([]);
      expect(result.get(coreLocId)).toBe('0|1000|0;1|0|3|0|1500|0|0');
    });

    it('a uart point of a sub-type with no case reports SCRIPT_EVENT_INVALID', async () => {
      const ch = domeSerialScriptCh();
      const point = addEvent(ch, 1, null, { value: 'hello' } as GenericSerialEvent);
      point.moduleSubType = ModuleSubType.genericI2C;

      expect(await problemsFor(ch)).toEqual([problem('SCRIPT_EVENT_INVALID', point, ch)]);
    });

    // Only generic I2C has a conversion: an HCR-over-I2C row would send its
    // missing message as the text "undefined".
    it('an i2c point of a sub-type with no case reports SCRIPT_EVENT_INVALID', async () => {
      const ch = i2cScriptCh(coreI2cModId);
      const point = addEvent(ch, 1, null, { message: 'hi' } as I2cEvent);
      point.moduleSubType = ModuleSubType.humanCyborgRelationsI2C;

      expect(await problemsFor(ch)).toEqual([problem('SCRIPT_EVENT_INVALID', point, ch)]);
    });

    // As for a Maestro point: the Modules page is the fix to make first.
    it('an i2c point of a sub-type with no case and no I2C module reports the module', async () => {
      const ch = i2cScriptCh(coreGenSerialModId);
      const point = addEvent(ch, 1, null, { message: 'hi' } as I2cEvent);
      point.moduleSubType = ModuleSubType.humanCyborgRelationsI2C;

      expect(await problemsFor(ch)).toEqual([problem('SCRIPT_CHANNEL_UNAVAILABLE', point, ch)]);
    });

    it('a generic i2c point converts', async () => {
      const ch = i2cScriptCh(coreI2cModId);
      addEvent(ch, 1, null, { message: 'hi' } as I2cEvent);

      expect(await problemsFor(ch)).toEqual([]);
    });

    it('a point of a module type with no case reports SCRIPT_EVENT_INVALID', async () => {
      const ch = domeSerialScriptCh();
      const point = addEvent(ch, 1, null, { value: 'hello' } as GenericSerialEvent);
      point.moduleType = 99 as ModuleType;

      expect(await problemsFor(ch)).toEqual([problem('SCRIPT_EVENT_INVALID', point, ch)]);
    });

    // Module type none is the converter's own buffer; a stored event can't be one.
    it('a stored point of module type none reports SCRIPT_EVENT_INVALID', async () => {
      const ch = domeSerialScriptCh();
      const point = addEvent(ch, 1, null, { value: 'hello' } as GenericSerialEvent);
      point.moduleType = ModuleType.none;

      expect(await problemsFor(ch)).toEqual([problem('SCRIPT_EVENT_INVALID', point, ch)]);
    });

    //#endregion
    //#region SCRIPT_CONVERSION_FAILED

    it.each([
      [
        'location ids',
        () => mockRepo.getLocationIds.calledWith().mockRejectedValue(new Error('x')),
      ],
      ['modules', () => mockRepo.getModules.calledWith().mockRejectedValue(new Error('x'))],
      [
        'script row',
        () =>
          mockRepo.getScriptAllowingMissing.calledWith(scriptId).mockRejectedValue(new Error('x')),
      ],
      [
        'GPIO channels',
        () => mockRepo.getGpioChannelMap.calledWith().mockRejectedValue(new Error('x')),
      ],
    ])("a script whose %s can't be read reports SCRIPT_CONVERSION_FAILED", async (_label, fail) => {
      mockRepo.getScriptAllowingMissing
        .calledWith(scriptId)
        .mockResolvedValue(scriptWith(scriptId, validCoreChannels()));
      fail();
      const converter = new ScriptConverter(mockRepo);

      const result = await converter.convertScript(scriptId);

      expect(result.size).toBe(0);
      expect(converter.uploadProblems()).toEqual([problem('SCRIPT_CONVERSION_FAILED', null, null)]);
    });

    it('a module with no location id reports SCRIPT_CONVERSION_FAILED for its channel', async () => {
      const modules = getModules();
      (modules.get(coreLocId) as GpioModule).locationId = undefined as unknown as string;
      mockRepo.getModules.calledWith().mockResolvedValue(modules);
      const gpioCh = coreGpioScriptCh();
      addEvent(gpioCh, 1, null, { setHigh: true } as GpioEvent);

      expect(await problemsFor(gpioCh)).toEqual([
        problem('SCRIPT_CONVERSION_FAILED', null, gpioCh),
      ]);
    });

    // Conversion runs backwards in time, so the GPIO point at 5 s is recorded
    // before the HCR point at 1 s throws on its null payload.
    it('a conversion that throws keeps the problems before it and adds SCRIPT_CONVERSION_FAILED', async () => {
      mockRepo.getGpioChannelMap.calledWith().mockResolvedValue(new Map());
      const gpioCh = coreGpioScriptCh();
      const gpioPoint = addEvent(gpioCh, 5, null, { setHigh: true } as GpioEvent);
      const hcrCh = uartScriptCh(ModuleSubType.humanCyborgRelationsSerial, coreHCRModId);
      addEvent(hcrCh, 1, null, null as unknown as HumanCyborgRelationsEvent);

      expect(await problemsFor(gpioCh, hcrCh)).toEqual([
        problem('SCRIPT_CHANNEL_UNAVAILABLE', gpioPoint, gpioCh),
        problem('SCRIPT_CONVERSION_FAILED', null, null),
      ]);
    });

    // The span at 6 s is recorded as skipped before the HCR point at 1 s
    // throws; nothing is sent, so it isn't reported.
    it('a conversion that throws reports no spans', async () => {
      const gpioCh = coreGpioScriptCh();
      addEvent(gpioCh, 6, 9, { minGapMs: 10, maxGapMs: 400 } as RandomGpioEvent);
      const hcrCh = uartScriptCh(ModuleSubType.humanCyborgRelationsSerial, coreHCRModId);
      addEvent(hcrCh, 1, null, null as unknown as HumanCyborgRelationsEvent);
      const converter = new ScriptConverter(mockRepo);

      const result = await convertWith(converter, [gpioCh, hcrCh]);

      expect(converter.uploadProblems()).toEqual([problem('SCRIPT_CONVERSION_FAILED', null, null)]);
      expect(result.size).toBe(0);
      expect(converter.skippedSpans()).toEqual([]);
    });

    //#endregion
    //#region The whole script

    it('every problem in the script is listed', async () => {
      mockRepo.getGpioChannelMap.calledWith().mockResolvedValue(new Map());
      const gpioCh = coreGpioScriptCh();
      const gpioPoint = addEvent(gpioCh, 3, null, { setHigh: true } as GpioEvent);
      const maestroCh = coreMaestroScriptCh(true);
      const maestroPt = addEvent(maestroCh, 1, null, maestroPoint({ position: NaN }));
      const domeCh = { ...domeSerialScriptCh(), parentModuleId: domeI2cModId };
      const domePoint = addEvent(domeCh, 2, null, { value: 'dome' } as GenericSerialEvent);

      const problems = await problemsFor(gpioCh, maestroCh, domeCh);

      expect(warnSpy).toHaveBeenCalledWith(
        `ScriptConverter: script ${scriptId} can't be fully converted (3 problem(s)): returning no commands for any controller`,
      );
      expect(problems).toHaveLength(3);
      expect(problems).toEqual(
        expect.arrayContaining([
          problem('SCRIPT_CHANNEL_UNAVAILABLE', gpioPoint, gpioCh),
          problem('SCRIPT_EVENT_INVALID', maestroPt, maestroCh),
          problem('SCRIPT_CHANNEL_UNAVAILABLE', domePoint, domeCh),
        ]),
      );
    });

    // Dome converts on its own here: it still gets nothing, and the span
    // skipped on core isn't reported.
    it('a refused script sends no controller anything and reports no spans', async () => {
      const maestroCh = coreMaestroScriptCh(true);
      addEvent(maestroCh, 1, null, maestroPoint({ position: NaN }));
      addEvent(maestroCh, 2, 9, brokenServoSpan());
      const domeCh = domeSerialScriptCh();
      addEvent(domeCh, 2, null, { value: 'dome' } as GenericSerialEvent);
      const converter = new ScriptConverter(mockRepo);

      const result = await convertWith(converter, [maestroCh, domeCh]);

      expect(converter.uploadProblems()).toHaveLength(1);
      expect(result.size).toBe(0);
      expect(converter.skippedSpans()).toEqual([]);
    });

    it('a conversion does not report the problems of the one before', async () => {
      const converter = new ScriptConverter(mockRepo);
      const badCh = coreMaestroScriptCh(true);
      addEvent(badCh, 1, null, maestroPoint({ channel: -1 }));
      await convertWith(converter, [badCh]);
      expect(converter.uploadProblems()).toHaveLength(1);

      const second = await convertWith(converter, validCoreChannels());

      // the second conversion ran (a refusal would also leave an empty map)
      expect(second.get(coreLocId)).toBe(validCoreCommands);
      expect(converter.uploadProblems()).toEqual([]);
    });

    it('the list from one conversion is not changed by the next', async () => {
      const converter = new ScriptConverter(mockRepo);
      const firstCh = coreMaestroScriptCh(true);
      const firstPoint = addEvent(firstCh, 1, null, maestroPoint({ channel: -1 }));
      await convertWith(converter, [firstCh]);
      const first = converter.uploadProblems();

      const secondCh = domeSerialScriptCh();
      const secondPoint = addEvent(secondCh, 1, null, { value: 'x' } as GenericSerialEvent);
      secondPoint.moduleType = 99 as ModuleType;
      await convertWith(converter, [secondCh]);

      expect(first).toEqual([problem('SCRIPT_EVENT_INVALID', firstPoint, firstCh)]);
    });

    //#endregion
  });
});

//#endregion
//#region Commands

describe('script commands', () => {
  const mockRepo = mock<ScriptRepository>();

  beforeEach(() => {
    mockReset(mockRepo);
    mockRepo.getModules.calledWith().mockResolvedValue(getModules());
  });

  it('should create generic serial command', async () => {
    const event = { value: 'test val' } as GenericSerialEvent;
    const cmd = {
      controllerId: coreLocId,
      moduleId: coreGenSerialModId,
      moduleType: ModuleType.uart,
      moduleSubType: ModuleSubType.genericSerial,
      channelId: uuid(),
      event: event,
    } as ISingleCommand;

    const converter = new ScriptConverter(mockRepo);
    const result = await converter.convertCommand(cmd);

    expect(result).toBeDefined();

    const parts = result.split('|');

    expect(parts.length).toBe(5);
    expect(parts[0]).toBe(CommandType.genericSerial.toString());
    expect(parts[1]).toBe('0');
    expect(parts[2]).toBe('1');
    expect(parts[3]).toBe('9600');
    expect(parts[4]).toBe(event.value);
  });

  it('should create HCR command', async () => {
    const commands = Array<HcrCommand>(3);
    commands[0] = {
      id: uuid(),
      category: HcrCommandCategory.sdWav,
      command: HumanCyborgRelationsCmd.playWavOnA,
      valueA: 5,
      valueB: 0,
    } as HcrCommand;

    commands[1] = {
      id: uuid(),
      category: HcrCommandCategory.stimuli,
      command: HumanCyborgRelationsCmd.extremeHappy,
      valueA: 0,
      valueB: 0,
    } as HcrCommand;

    commands[2] = {
      id: uuid(),
      category: HcrCommandCategory.volume,
      command: HumanCyborgRelationsCmd.vocalizerVolume,
      valueA: 8,
      valueB: 0,
    } as HcrCommand;

    const event = { commands } as HumanCyborgRelationsEvent;
    const cmd = {
      controllerId: coreLocId,
      moduleId: coreHCRModId,
      moduleType: ModuleType.uart,
      moduleSubType: ModuleSubType.humanCyborgRelationsSerial,
      channelId: uuid(),
      event: event,
    } as ISingleCommand;

    const converter = new ScriptConverter(mockRepo);
    const result = await converter.convertCommand(cmd);

    expect(result).toBeDefined();

    const parts = result.split('|');

    expect(parts.length).toBe(5);
    expect(parts[0]).toBe(CommandType.genericSerial.toString());
    expect(parts[1]).toBe('0');
    expect(parts[2]).toBe('1');
    expect(parts[3]).toBe('38400');
    expect(parts[4]).toBe('<CA0005,SH1,PVV8>');
  });

  it('should create Kangaroo X2 command', async () => {
    const event = {
      ch1Action: KangarooAction.start,
      ch1Speed: 0,
      ch1Position: 0,
      ch2Action: KangarooAction.position,
      ch2Speed: 5,
      ch2Position: 10,
    } as KangarooEvent;

    const cmd = {
      controllerId: coreLocId,
      moduleId: coreKangarooModId,
      moduleType: ModuleType.uart,
      moduleSubType: ModuleSubType.kangaroo,
      channelId: uuid(),
      event: event,
    } as ISingleCommand;

    const converter = new ScriptConverter(mockRepo);
    const result = await converter.convertCommand(cmd);

    expect(result).toBeDefined();

    const cmds = result.split(';');

    expect(cmds.length).toBe(2);

    const cmd1Parts = cmds[0].split('|');

    expect(cmd1Parts.length).toBe(8);
    expect(cmd1Parts[0]).toBe(CommandType.kangaroo.toString());
    expect(cmd1Parts[1]).toBe('0');
    expect(cmd1Parts[2]).toBe('1');
    expect(cmd1Parts[3]).toBe('19600');
    expect(cmd1Parts[4]).toBe('1');
    expect(cmd1Parts[5]).toBe(KangarooAction.start.toString());
    expect(cmd1Parts[6]).toBe('0');
    expect(cmd1Parts[7]).toBe('0');

    const cmd2Parts = cmds[1].split('|');

    expect(cmd2Parts.length).toBe(8);
    expect(cmd2Parts[0]).toBe(CommandType.kangaroo.toString());
    expect(cmd2Parts[1]).toBe('0');
    expect(cmd2Parts[2]).toBe('1');
    expect(cmd2Parts[3]).toBe('19600');
    expect(cmd2Parts[4]).toBe('2');
    expect(cmd2Parts[5]).toBe(KangarooAction.position.toString());
    expect(cmd2Parts[6]).toBe('5');
    expect(cmd2Parts[7]).toBe('10');
  });

  it('should create Maestro command', async () => {
    const event = {
      channel: 5,
      isServo: false,
      position: 1000,
      speed: 5,
      acceleration: 10,
    } as MaestroEvent;
    const cmd = {
      controllerId: coreLocId,
      moduleId: coreMaestroModId,
      moduleType: ModuleType.uart,
      moduleSubType: ModuleSubType.maestro,
      channelId: uuid(),
      event: event,
    } as ISingleCommand;

    const converter = new ScriptConverter(mockRepo);
    const result = await converter.convertCommand(cmd);

    expect(result).toBeDefined();

    const parts = result.split('|');

    expect(parts.length).toBe(7);
    expect(parts[0]).toBe(CommandType.maestro.toString());
    expect(parts[1]).toBe('0');
    expect(parts[2]).toBe('3');
    expect(parts[3]).toBe(event.channel.toString());
    expect(parts[4]).toBe(event.position.toString());
    expect(parts[5]).toBe(event.speed.toString());
    expect(parts[6]).toBe(event.acceleration.toString());
  });

  it('should create generic I2C command', async () => {
    const event = { message: 'test val' } as I2cEvent;
    const cmd = {
      controllerId: coreLocId,
      moduleId: coreI2cModId,
      moduleType: ModuleType.i2c,
      moduleSubType: ModuleSubType.genericI2C,
      channelId: uuid(),
      event: event,
    } as ISingleCommand;

    const converter = new ScriptConverter(mockRepo);
    const result = await converter.convertCommand(cmd);

    expect(result).toBeDefined();

    const parts = result.split('|');

    expect(parts.length).toBe(4);
    expect(parts[0]).toBe(CommandType.i2c.toString());
    expect(parts[1]).toBe('0');
    expect(parts[2]).toBe('27');
    expect(parts[3]).toBe(event.message);
  });

  it('should create generic GPIO command', async () => {
    const event = { setHigh: true } as GpioEvent;
    const cmd = {
      controllerId: coreLocId,
      moduleId: coreLocId,
      moduleType: ModuleType.gpio,
      moduleSubType: ModuleSubType.genericGpio,
      channelId: coreGpioChannelId,
      event: event,
    } as ISingleCommand;

    const converter = new ScriptConverter(mockRepo);
    const result = await converter.convertCommand(cmd);

    expect(result).toBeDefined();

    const parts = result.split('|');

    expect(parts.length).toBe(4);
    expect(parts[0]).toBe(CommandType.gpio.toString());
    expect(parts[1]).toBe('0');
    expect(parts[2]).toBe('5');
    expect(parts[3]).toBe('1');
  });
});

//#region Helpers

function scriptWith(id: string, scriptChannels: ScriptChannel[]): Script {
  return {
    id,
    scriptName: 'test',
    description: 'test',
    lastSaved: new Date(),
    durationDS: 0,
    playlistCount: 0,
    deploymentStatus: {},
    needsRepair: false,
    scriptChannels,
  };
}

// The script channel gets its own id, distinct from its GPIO channel's (as
// the Vue scripter assigns them), so a lookup by the wrong key fails here.
function coreGpioScriptCh(enabled = true): ScriptChannel {
  const gpioChannel = new GpioChannel(
    coreGpioChannelId,
    coreLocId,
    coreGpioChannelNumber,
    enabled,
    'GPIO 5',
    false,
  );

  return {
    id: uuid(),
    scriptId: '',
    channelType: ScriptChannelType.GPIO,
    parentModuleId: coreLocId,
    moduleChannelId: gpioChannel.id,
    moduleChannelType: ModuleChannelTypes.GpioChannel,
    moduleChannel: gpioChannel,
    maxDuration: 0,
    events: {},
    label: null,
    // as the repository would load it: disabled when the channel is
    channelState: scriptChannelState(ScriptChannelType.GPIO, gpioChannel),
  };
}

function coreMaestroScriptCh(isServo: boolean, channelNumber = 4, enabled = true): ScriptChannel {
  // a Maestro channel's parent is its board, not the UART module
  const maestroChannel = new MaestroChannel(
    uuid(),
    coreMaestroBoardId,
    `Maestro ${channelNumber}`,
    enabled,
    channelNumber,
    isServo,
    500,
    2500,
    1500,
    false,
    5000,
  );
  const channelType = isServo ? ScriptChannelType.SERVO : ScriptChannelType.GPIO;

  return {
    id: uuid(),
    scriptId: '',
    channelType,
    parentModuleId: coreMaestroModId,
    moduleChannelId: maestroChannel.id,
    moduleChannelType: ModuleChannelTypes.MaestroChannel,
    moduleChannel: maestroChannel,
    maxDuration: 0,
    events: {},
    label: null,
    // as the repository would load it: disabled when the channel is
    channelState: scriptChannelState(channelType, maestroChannel),
  };
}

function domeSerialScriptCh(): ScriptChannel {
  const uartChannel = new UartChannel(
    uuid(),
    domeGenSerialModId,
    '',
    ModuleSubType.genericSerial,
    true,
  );

  return {
    id: uuid(),
    scriptId: '',
    channelType: ScriptChannelType.GENERIC_UART,
    parentModuleId: domeGenSerialModId,
    moduleChannelId: uartChannel.id,
    moduleChannelType: ModuleChannelTypes.UartChannel,
    moduleChannel: uartChannel,
    maxDuration: 0,
    events: {},
    label: null,
    channelState: ScriptChannelState.Ok,
  };
}

// A valid servo span payload on Maestro channel 4.
function servoSpan(overrides: Partial<RandomMaestroEvent> = {}): RandomMaestroEvent {
  return {
    channel: 4,
    isServo: true,
    minGapMs: 400,
    maxGapMs: 2000,
    minPos: 20,
    maxPos: 100,
    minMove: 15,
    maxMove: 60,
    minSpeed: 0,
    maxSpeed: 0,
    ...overrides,
  };
}

// A copy of obj without the named keys.
function omit(obj: object, ...keys: string[]): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...obj };
  for (const key of keys) {
    delete copy[key];
  }
  return copy;
}

// A servo span payload that breaks exactly one span rule, minMove ≤ range (81
// on 20–100), with no max move to break a second. Every test here that needs
// a broken servo span uses this one, so the SPAN_PARAMETERS_INVALID test
// proves it is still broken for the tests that only rely on it.
function brokenServoSpan(): RandomMaestroEvent {
  return servoSpan({ minMove: 81, maxMove: null });
}

// A valid Maestro point on channel 4.
function maestroPoint(overrides: Partial<MaestroEvent> = {}): MaestroEvent {
  return { channel: 4, isServo: true, position: 1500, speed: 0, acceleration: 0, ...overrides };
}

// A UART script channel of the given sub-type under `parentModuleId`.
function uartScriptCh(subType: ModuleSubType, parentModuleId: string): ScriptChannel {
  const uartChannel = new UartChannel(uuid(), parentModuleId, '', subType, true);

  return {
    id: uuid(),
    scriptId: '',
    channelType: ScriptChannelType.GENERIC_UART,
    parentModuleId,
    moduleChannelId: uartChannel.id,
    moduleChannelType: ModuleChannelTypes.UartChannel,
    moduleChannel: uartChannel,
    maxDuration: 0,
    events: {},
    label: null,
    channelState: ScriptChannelState.Ok,
  };
}

// Times in seconds, as the repository loads them; the converter scales to ms.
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

function generateScript(id: string): Script {
  const script: Script = {
    id,
    scriptName: 'test',
    description: 'test',
    lastSaved: new Date(),
    durationDS: 0,
    playlistCount: 0,
    deploymentStatus: {},
    needsRepair: false,
    scriptChannels: [],
  };

  switch (id) {
    case 'coreGenericSerial': {
      script.scriptChannels.push(coreGenericSeriaScriptCh(id));
      return script;
    }
    case 'domeTwoChannelScript': {
      script.scriptChannels.push(domeGenericSerialScriptCh(id));
      script.scriptChannels.push(domeI2cScriptCh(id));
      return script;
    }
    case 'domeAndCoreScript': {
      script.scriptChannels.push(coreGenericSeriaScriptCh(id));
      script.scriptChannels.push(domeGenericSerialScriptCh(id));
      script.scriptChannels.push(domeI2cScriptCh(id));
      return script;
    }
    default:
      return script;
  }
}

function generateSerialScriptChannel(scriptId: string): ScriptChannel {
  const uartChannel = new UartChannel(
    uuid(),
    coreGenSerialModId,
    '',
    ModuleSubType.genericSerial,
    true,
  );

  const scriptCh: ScriptChannel = {
    id: uuid(),
    scriptId,
    channelType: ScriptChannelType.GENERIC_UART,
    parentModuleId: coreGenSerialModId,
    moduleChannelId: uartChannel.id,
    moduleChannelType: ModuleChannelTypes.UartChannel,
    moduleChannel: uartChannel,
    maxDuration: 3000,
    events: {},
    label: null,
    channelState: ScriptChannelState.Ok,
  };

  return scriptCh;
}

function generateCoreScriptSerialEventByDecSec(tenthOfSeconds: number, chId: string): ScriptEvent {
  const evt = { value: `test ${tenthOfSeconds}` } as GenericSerialEvent;

  const sevt: ScriptEvent = {
    id: uuid(),
    scriptChannel: chId,
    moduleType: ModuleType.uart,
    moduleSubType: ModuleSubType.genericSerial,
    time: tenthOfSeconds,
    endTime: null,
    event: evt,
  };

  return sevt;
}

function coreGenericSeriaScriptCh(scriptId: string): ScriptChannel {
  const uartChannel = new UartChannel(
    uuid(),
    coreGenSerialModId,
    '',
    ModuleSubType.genericSerial,
    true,
  );

  const scriptCh: ScriptChannel = {
    id: uuid(),
    scriptId,
    channelType: ScriptChannelType.GENERIC_UART,
    parentModuleId: coreGenSerialModId,
    moduleChannelId: uartChannel.id,
    moduleChannelType: ModuleChannelTypes.UartChannel,
    moduleChannel: uartChannel,
    maxDuration: 3000,
    events: {},
    label: null,
    channelState: ScriptChannelState.Ok,
  };

  for (let i = 0; i < 3; i++) {
    const evt = { value: `test ${i}` } as GenericSerialEvent;
    const sevt: ScriptEvent = {
      id: uuid(),
      scriptChannel: scriptCh.id,
      moduleType: ModuleType.uart,
      moduleSubType: ModuleSubType.genericSerial,
      time: i,
      endTime: null,
      event: evt,
    };
    scriptCh.events[uuid()] = sevt;
  }

  return scriptCh;
}

function domeGenericSerialScriptCh(scriptId: string): ScriptChannel {
  const uartChannel = new UartChannel(
    uuid(),
    domeGenSerialModId,
    '',
    ModuleSubType.genericSerial,
    true,
  );

  const scriptCh: ScriptChannel = {
    id: uuid(),
    scriptId,
    channelType: ScriptChannelType.GENERIC_UART,
    parentModuleId: domeGenSerialModId,
    moduleChannelId: uartChannel.id,
    moduleChannelType: ModuleChannelTypes.UartChannel,
    moduleChannel: uartChannel,
    maxDuration: 3000,
    events: {},
    label: null,
    channelState: ScriptChannelState.Ok,
  };

  for (let i = 0; i < 6; i++) {
    if (i % 2 === 0) {
      const evt = { value: `UART ${i}` } as GenericSerialEvent;
      const sevt: ScriptEvent = {
        id: uuid(),
        scriptChannel: scriptCh.id,
        moduleType: ModuleType.uart,
        moduleSubType: ModuleSubType.genericSerial,
        time: i,
        endTime: null,
        event: evt,
      };
      scriptCh.events[uuid()] = sevt;
    }
  }

  return scriptCh;
}

function domeI2cScriptCh(scriptId: string): ScriptChannel {
  const i2cChannel = new I2cChannel(uuid(), domeI2cModId, '', true);

  const scriptCh: ScriptChannel = {
    id: uuid(),
    scriptId,
    channelType: ScriptChannelType.GENERIC_I2C,
    parentModuleId: domeI2cModId,
    moduleChannelId: i2cChannel.id,
    moduleChannelType: ModuleChannelTypes.I2cChannel,
    moduleChannel: i2cChannel,
    maxDuration: 3000,
    events: {},
    label: null,
    channelState: ScriptChannelState.Ok,
  };

  for (let i = 0; i < 6; i++) {
    if (i % 2 !== 0) {
      const evt = { message: `I2C ${i}` } as I2cEvent;
      const sevt: ScriptEvent = {
        id: uuid(),
        scriptChannel: scriptCh.id,
        moduleType: ModuleType.i2c,
        moduleSubType: ModuleSubType.genericI2C,
        time: i,
        endTime: null,
        event: evt,
      };
      scriptCh.events[uuid()] = sevt;
    }
  }

  return scriptCh;
}

function getModules() {
  const map = new Map<string, ModuleClassType>();

  // core
  map.set(
    coreGenSerialModId,
    new UartModule(
      0,
      coreGenSerialModId,
      'Core Gen Serial',
      coreLocId,
      ModuleSubType.genericSerial,
      1,
      9600,
    ),
  );
  map.set(
    coreKangarooModId,
    new UartModule(
      0,
      coreKangarooModId,
      'Core Kangaroo',
      coreLocId,
      ModuleSubType.kangaroo,
      1,
      19600,
    ),
  );
  map.set(
    coreHCRModId,
    new UartModule(
      0,
      coreHCRModId,
      'Core HCR',
      coreLocId,
      ModuleSubType.humanCyborgRelationsSerial,
      1,
      38400,
    ),
  );
  map.set(
    coreMaestroModId,
    new UartModule(3, coreMaestroModId, 'Core Maestro', coreLocId, ModuleSubType.maestro, 1, 57600),
  );
  map.set(
    coreI2cModId,
    new I2cModule(0, coreI2cModId, 'Core I2C', coreLocId, 27, ModuleSubType.genericI2C),
  );
  const coreGpioModule = new GpioModule(coreLocId);

  coreGpioModule.channels.push(
    new GpioChannel(coreGpioChannelId, coreLocId, coreGpioChannelNumber, true, 'GPIO 5', false),
  );
  map.set(coreLocId, coreGpioModule);

  // dome
  map.set(
    domeGenSerialModId,
    new UartModule(
      0,
      domeGenSerialModId,
      'Dome Gen Serial',
      domeLocId,
      ModuleSubType.genericSerial,
      2,
      9602,
    ),
  );
  map.set(
    domeKangarooModId,
    new UartModule(
      0,
      domeKangarooModId,
      'Dome Kangaroo',
      domeLocId,
      ModuleSubType.kangaroo,
      2,
      19602,
    ),
  );
  map.set(
    domeHCRModId,
    new UartModule(
      0,
      domeHCRModId,
      'Dome HCR',
      domeLocId,
      ModuleSubType.humanCyborgRelationsSerial,
      2,
      38402,
    ),
  );
  map.set(
    domeMaestroModId,
    new UartModule(3, domeMaestroModId, 'Dome Maestro', domeLocId, ModuleSubType.maestro, 2, 57602),
  );
  map.set(
    domeI2cModId,
    new I2cModule(0, domeI2cModId, 'Dome I2C', domeLocId, 37, ModuleSubType.genericI2C),
  );
  const domeGpioModule = new GpioModule(domeLocId);
  map.set(domeLocId, domeGpioModule);

  // body
  map.set(
    bodyGenSerialModId,
    new UartModule(
      0,
      bodyGenSerialModId,
      'Body Gen Serial',
      bodyLocId,
      ModuleSubType.genericSerial,
      3,
      9603,
    ),
  );
  map.set(
    bodyKangarooModId,
    new UartModule(
      0,
      bodyKangarooModId,
      'Body Kangaroo',
      bodyLocId,
      ModuleSubType.kangaroo,
      3,
      19603,
    ),
  );
  map.set(
    bodyHCRModId,
    new UartModule(
      0,
      bodyHCRModId,
      'Body HCR',
      bodyLocId,
      ModuleSubType.humanCyborgRelationsSerial,
      3,
      38403,
    ),
  );
  map.set(
    bodyMaestroModId,
    new UartModule(3, bodyMaestroModId, 'Body Maestro', bodyLocId, ModuleSubType.maestro, 3, 57603),
  );
  map.set(
    bodyI2cModId,
    new I2cModule(0, bodyI2cModId, 'Body I2C', bodyLocId, 47, ModuleSubType.genericI2C),
  );
  const bodyGpioModule = new GpioModule(bodyLocId);
  map.set(bodyLocId, bodyGpioModule);

  return map;
}
