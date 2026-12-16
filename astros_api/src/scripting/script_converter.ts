import {
  MaestroEvent,
  I2cEvent,
  HumanCyborgRelationsEvent,
  HumanCyborgRelationsModule,
  KangarooAction,
  KangarooEvent,
  ScriptChannel,
  ScriptEvent,
  GenericSerialEvent,
  GpioEvent,
  ModuleType,
  ModuleSubType,
  ModuleClassType,
  UartModule,
  I2cModule,
  GpioChannel,
  GpioModule,
  HumanCyborgRelationsCmd,
  MaestroChannel,
  RandomGpioEvent,
  RandomMaestroEvent,
  ScriptChannelState,
} from '../models/index.js';
import { v4 as uuid } from 'uuid';
import { logger } from '../logger.js';
import { ScriptRepository } from '../dal/repositories/script_repository.js';
import { randomSpanProblems } from './random_span_validation.js';
import { SkippedSpan, SpanSkipReason } from './span_skip_reason.js';
import { ScriptUploadProblem, UploadProblem } from './script_upload_problem.js';

interface IUartValues {
  idx: number;
  ch: number;
  baud: number;
}

// Why a random span can't be sent: the code reported in the upload reply (as
// a SkippedSpan), and the details for the warn line only.
interface SpanSkipCause {
  reason: SpanSkipReason;
  details: string[];
}

function skipCause(reason: SpanSkipReason, details: string[]): SpanSkipCause {
  return { reason, details };
}

export interface ISingleCommand {
  controllerId: string;
  moduleId: string;
  moduleType: ModuleType;
  moduleSubType: ModuleSubType;
  channelId: string;
  event: unknown;
}

// The wire command types of .docs/protocol.md § C (the firmware's
// MODULE_TYPE). Append only.
export enum CommandType {
  none = 0,
  maestro = 1,
  i2c = 2,
  genericSerial = 3,
  kangaroo = 4,
  gpio = 5,
  maestroRandom = 6,
  gpioRandom = 7,
}

export class ScriptConverter {
  readonly TAG = 'ScriptConverter';

  locationIds: string[];
  private readonly scriptChannelMap: Map<string, ScriptChannel>;
  scriptChannelModuleMap: Map<string, string>;
  // enabled GPIO channels only, keyed by the GPIO channel's own id (a script
  // channel's moduleChannelId)
  gpioChannelNumberMap: Map<string, number>;
  // the script being converted, for log lines
  private scriptId = '';
  // convertScript replaces these lists rather than emptying them, so one
  // already handed out by skippedSpans() or uploadProblems() doesn't change
  private skipped: SkippedSpan[] = [];
  private problems: UploadProblem[] = [];
  modulesMap: Map<string, ModuleClassType>;

  constructor(private readonly scriptRepo: ScriptRepository) {
    this.locationIds = [];
    this.scriptChannelMap = new Map<string, ScriptChannel>();
    this.scriptChannelModuleMap = new Map<string, string>();
    this.gpioChannelNumberMap = new Map<string, number>();
    this.modulesMap = new Map<string, ModuleClassType>();
  }

  /**
   * Create a single command for testing
   * @param command
   * @returns
   */
  public async convertCommand(command: unknown): Promise<string> {
    let script = '';

    if (command === undefined || command === null) {
      return '';
    }

    this.modulesMap.clear();
    this.modulesMap = await this.scriptRepo.getModules();

    const cmd = command as ISingleCommand;

    switch (cmd.moduleSubType) {
      case ModuleSubType.genericSerial: {
        const mod = this.modulesMap.get(cmd.moduleId) as UartModule;
        script = this.genericSerialAsString(
          cmd.event as GenericSerialEvent,
          { idx: mod.idx, ch: mod.uartChannel, baud: mod.baudRate },
          0,
        );
        break;
      }
      case ModuleSubType.humanCyborgRelationsSerial: {
        const mod = this.modulesMap.get(cmd.moduleId) as UartModule;
        script = this.hcrAsString(
          cmd.event as HumanCyborgRelationsEvent,
          { idx: mod.idx, ch: mod.uartChannel, baud: mod.baudRate },
          0,
        );
        break;
      }
      case ModuleSubType.kangaroo: {
        const mod = this.modulesMap.get(cmd.moduleId) as UartModule;
        script = this.kangarooAsString(
          cmd.event as KangarooEvent,
          { idx: mod.idx, ch: mod.uartChannel, baud: mod.baudRate },
          0,
        );
        break;
      }
      case ModuleSubType.maestro: {
        const mod = this.modulesMap.get(cmd.moduleId) as UartModule;
        script = this.maestroAsToString(
          cmd.event as MaestroEvent,
          { idx: mod.idx, ch: mod.uartChannel, baud: mod.baudRate },
          0,
        );
        break;
      }
      case ModuleSubType.genericI2C: {
        const mod = this.modulesMap.get(cmd.moduleId) as I2cModule;
        script = this.i2cAsString(cmd.event as I2cEvent, mod.i2cAddress, 0);
        break;
      }
      case ModuleSubType.genericGpio: {
        const mod = this.modulesMap.get(cmd.moduleId) as GpioModule;

        const idx = mod.channels.findIndex((ch: GpioChannel) => ch.id === cmd.channelId);
        if (idx < 0) {
          logger.error(
            `No GPIO channel found for command channel id: ${cmd.channelId} in module: ${cmd.moduleId}`,
          );
          return '';
        }

        script = this.gpioEvtAsString(cmd.event as GpioEvent, mod.channels[idx].channelNumber, 0);
        break;
      }
      default:
        logger.error(`No module found for test command: ${cmd.moduleSubType}`);
        return '';
    }

    // remove the last semicolon
    if (script.endsWith(';')) {
      script = script.slice(0, -1);
    }

    return script;
  }

  // The random spans the last convertScript call sent as buffers. Empty when
  // it found upload problems: nothing is sent then.
  public skippedSpans(): readonly SkippedSpan[] {
    return this.skipped;
  }

  // The problems the last convertScript call found (T-026), empty when the
  // script converted. A script plays whole or not at all, so with any problem
  // it returned no commands and the upload is refused. Every point problem is
  // listed. A whole-channel problem (it needs repair, or its module is missing
  // or has no location id) adds one entry with that channel's id and eventId
  // null. A read failure or an unexpected throw adds one ConversionFailed
  // entry with both ids null. A deleted module takes its channel rows with it;
  // the load returns such a channel as missing, so it shows as
  // ChannelNeedsRepair (T-037).
  // This and skippedSpans() describe the last call on this instance: don't
  // share one instance between concurrent conversions.
  public uploadProblems(): readonly UploadProblem[] {
    return this.problems;
  }

  /**
   * Convert a script to a string of commands for uploading to the controllers
   * @param scriptId
   * @returns each location's command string, keyed by location id. Empty when
   * uploadProblems() isn't: the script is refused and nothing may be sent.
   */
  public async convertScript(scriptId: string): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    const eventMap = new Map<string, Map<number, Array<ScriptEvent>>>();

    this.scriptId = scriptId;
    this.skipped = [];
    this.problems = [];
    this.gpioChannelNumberMap.clear();
    this.scriptChannelMap.clear();
    this.scriptChannelModuleMap.clear();
    this.modulesMap.clear();

    try {
      this.locationIds = await this.scriptRepo.getLocationIds();
      this.modulesMap = await this.scriptRepo.getModules();
      // Not getScript, which throws for a channel row that is gone: a channel
      // that needs repair is its own problem, with its script channel id (T-037)
      const script = await this.scriptRepo.getScriptAllowingMissing(scriptId);

      this.gpioChannelNumberMap = await this.scriptRepo.getGpioChannelMap();

      // sort events by the location id and time
      for (const ch of script.scriptChannels) {
        this.mapEventsByControllerAndTime(ch, eventMap);
      }

      // add a buffer event to all channels that don't have one
      this.addBufferEvents(eventMap);

      // convert the events to script strings
      for (const ctl of eventMap.keys()) {
        const map = eventMap.get(ctl);
        if (map !== undefined) {
          const scriptString = this.convertScriptEvents(map);
          result.set(ctl, scriptString);
        }
      }

      if (this.problems.length > 0) {
        logger.warn(
          `${this.TAG}: script ${scriptId} can't be fully converted (${this.problems.length} problem(s)): returning no commands for any controller`,
        );
        return this.refused();
      }

      return result;
    } catch (err) {
      logger.error(
        { err },
        `Exception converting script ${scriptId}: returning no commands for any controller`,
      );
      this.problems.push({
        code: ScriptUploadProblem.ConversionFailed,
        eventId: null,
        scriptChannelId: null,
      });
      return this.refused();
    }
  }

  // Nothing is sent, so the spans recorded so far weren't sent as buffers either.
  private refused(): Map<string, string> {
    this.skipped = [];
    return new Map<string, string>();
  }

  // Records why an event can't be sent, logs the detail, and returns a buffer
  // in its place so the conversion goes on and lists every problem.
  private eventProblem(
    code: ScriptUploadProblem,
    evt: ScriptEvent,
    detail: string,
    timeTillNextEvent: number,
  ): string {
    this.problems.push({ code, eventId: evt.id, scriptChannelId: evt.scriptChannel });
    logger.warn(
      `${this.TAG}: can't convert event ${evt.id} on channel ${evt.scriptChannel} in script ${this.scriptId}: ${detail}`,
    );
    return this.noneAsString(timeTillNextEvent);
  }

  // A problem with a whole script channel, so with every event on it.
  private channelProblem(code: ScriptUploadProblem, channel: ScriptChannel, detail: string): void {
    this.problems.push({ code, eventId: null, scriptChannelId: channel.id });
    logger.warn(
      `${this.TAG}: can't convert channel ${channel.id} in script ${this.scriptId}: ${detail}`,
    );
  }

  private mapEventsByControllerAndTime(
    channel: ScriptChannel,
    map: Map<string, Map<number, Array<ScriptEvent>>>,
  ): void {
    let locationId = undefined;

    // Before the module lookup: a deleted module's channels are missing, and
    // the fix is the scripter's repair wizard, not the Modules page. Named by
    // the states that convert, so a state added later refuses until it's
    // taught here (the wizard opens for any state but ok).
    if (
      channel.channelState !== ScriptChannelState.Ok &&
      channel.channelState !== ScriptChannelState.Disabled
    ) {
      this.channelProblem(
        ScriptUploadProblem.ChannelNeedsRepair,
        channel,
        `${channel.moduleChannelType} ${channel.moduleChannelId} is ${channel.channelState}: open the script to repair it`,
      );
      return;
    }

    const module = this.modulesMap.get(channel.parentModuleId);

    if (module === undefined) {
      this.channelProblem(
        ScriptUploadProblem.ChannelUnavailable,
        channel,
        `no module ${channel.parentModuleId} found`,
      );
      return;
    }

    locationId = module.locationId;

    if (locationId === undefined) {
      this.channelProblem(
        ScriptUploadProblem.ConversionFailed,
        channel,
        `module ${module.id} has no location id`,
      );
      return;
    }

    this.scriptChannelMap.set(channel.id, channel);
    this.scriptChannelModuleMap.set(channel.id, module.id);

    for (const key in channel.events) {
      const evt = channel.events[key] as ScriptEvent;

      // convert from seconds to ms
      evt.time = evt.time * 1000;
      if (evt.endTime != null) {
        evt.endTime = evt.endTime * 1000;
      }

      if (map.has(locationId)) {
        if (map.get(locationId)?.has(evt.time)) {
          map.get(locationId)?.get(evt.time)?.push(evt);
        } else {
          map.get(locationId)?.set(evt.time, new Array<ScriptEvent>());
          map.get(locationId)?.get(evt.time)?.push(evt);
        }
      } else {
        map.set(locationId, new Map<number, Array<ScriptEvent>>());
        map.get(locationId)?.set(evt.time, new Array<ScriptEvent>());
        map.get(locationId)?.get(evt.time)?.push(evt);
      }
    }
  }

  private addBufferEvents(map: Map<string, Map<number, Array<ScriptEvent>>>): void {
    // The script ends at the latest event start or span end across all
    // locations; a span skipped as invalid still counts. A non-finite start
    // is ignored, and a non-finite end, or one before the start, counts as
    // the span's start, so one bad row can't poison or shorten every
    // location's end buffer.
    let maxDuration = 0;
    for (const locationEvents of map.values()) {
      for (const events of locationEvents.values()) {
        for (const evt of events) {
          if (!Number.isFinite(evt.time)) {
            continue;
          }
          const end = Number.isFinite(evt.endTime) ? Number(evt.endTime) : evt.time;
          maxDuration = Math.max(maxDuration, evt.time, end);
        }
      }
    }

    // add a buffer event to the end of all locations with
    // a shorter duration
    for (const location of map.keys()) {
      const locationEvents = map.get(location);
      if (locationEvents === undefined) {
        continue;
      }

      // if the location doesn't have an event at time 0
      // add a buffer event at time for script start timming
      if (!locationEvents.has(0)) {
        this.addBufferEvent(locationEvents, 0);
      }

      // if the location doesn't have an event at the max duration
      // add a buffer event at the max duration so we don't load the
      // next script until this one is done
      if (!locationEvents.has(maxDuration)) {
        this.addBufferEvent(locationEvents, maxDuration);
      }
    }

    // add a buffer events to all locations that don't have
    // any script events so scripts timeout properly across
    // locations when multiple scripts are queued
    for (const loc of this.locationIds) {
      if (!map.has(loc)) {
        const locEvents = new Map<number, Array<ScriptEvent>>();

        this.addBufferEvent(locEvents, 0);
        this.addBufferEvent(locEvents, maxDuration);

        map.set(loc, locEvents);
      }
    }
  }

  private addBufferEvent(map: Map<number, Array<ScriptEvent>>, time: number): void {
    if (map.has(time)) {
      const events = map.get(time);
      if (events !== undefined && events.length > 0) {
        // don't add a buffer event if there are already events at this time
        return;
      }
    }

    const bufferEvent: ScriptEvent = {
      id: uuid(),
      scriptChannel: 'buffer',
      moduleType: ModuleType.none,
      moduleSubType: ModuleSubType.none,
      time,
      endTime: null,
      event: undefined,
    };
    map.set(time, new Array<ScriptEvent>());
    map.get(time)?.push(bufferEvent);
  }

  private convertScriptEvents(timeMap: Map<number, Array<ScriptEvent>>): string {
    let script = '';

    const times = Array.from(timeMap.keys());

    // sort event times
    const sortedTimes = times.sort((n1, n2) => n1 - n2);

    let nextEventTime = 0;

    // starting with the last event, work backwards so we
    // properly set the delay till next event
    for (let i = sortedTimes.length - 1; i >= 0; i--) {
      const events = timeMap.get(sortedTimes[i]);

      if (events?.length === undefined || events?.length < 1) {
        continue;
      }

      // calculate the time to delay until the next set of events
      const timeTill = Math.max(0, nextEventTime - events[0].time);

      for (let j = 0; j < events.length; j++) {
        // if there are more events at this time only
        // add the time till next on the first event added
        const timeToSend = j === 0 ? timeTill : 0;

        const event = events[j];
        if (event.endTime != null) {
          script = this.convertRandomSpanEvent(event, timeToSend) + script;
          continue;
        }

        switch (event.moduleType) {
          case ModuleType.uart:
            script = this.convertUartEvent(event, timeToSend) + script;
            break;
          case ModuleType.i2c:
            script = this.convertI2cEvent(event, timeToSend) + script;
            break;
          case ModuleType.gpio:
            script = this.convertGpioEvent(event, timeToSend) + script;
            break;
          case ModuleType.none:
            script = this.convertBufferEvent(event, timeToSend) + script;
            break;
          default:
            script =
              this.eventProblem(
                ScriptUploadProblem.EventInvalid,
                event,
                `module type ${event.moduleType} has no conversion`,
                timeToSend,
              ) + script;
        }
      }

      nextEventTime = sortedTimes[i];
    }

    // remove the last semicolon
    if (script.endsWith(';')) {
      script = script.slice(0, -1);
    }

    return script;
  }

  //#region UART events

  private convertUartEvent(evt: ScriptEvent, timeTillNextEvent: number): string {
    switch (evt.moduleSubType) {
      case ModuleSubType.genericSerial:
        return this.convertGenericSerialEvent(evt, timeTillNextEvent);
      case ModuleSubType.humanCyborgRelationsSerial:
        return this.convertHcrEvent(evt, timeTillNextEvent);
      case ModuleSubType.kangaroo:
        return this.convertKangarooEvent(evt, timeTillNextEvent);
      case ModuleSubType.maestro:
        return this.convertMaestroEvent(evt, timeTillNextEvent);
      default:
        return this.eventProblem(
          ScriptUploadProblem.EventInvalid,
          evt,
          `UART sub-type ${evt.moduleSubType} has no conversion`,
          timeTillNextEvent,
        );
    }
  }

  private noUartModule(evt: ScriptEvent, timeTillNextEvent: number): string {
    return this.eventProblem(
      ScriptUploadProblem.ChannelUnavailable,
      evt,
      'no UART module found',
      timeTillNextEvent,
    );
  }

  //#endregion
  //#region GenericSerial events

  // |___|_________|___________|___________|___________;
  //  evt time_till serial ch   baud rate   msg
  private convertGenericSerialEvent(evt: ScriptEvent, timeTillNextEvent: number): string {
    const serial = evt.event as GenericSerialEvent;

    const uart = this.getUartValues(evt.scriptChannel);

    if (uart === undefined) {
      return this.noUartModule(evt, timeTillNextEvent);
    }

    return this.genericSerialAsString(serial, uart, timeTillNextEvent);
  }

  genericSerialAsString(
    val: GenericSerialEvent,
    uart: IUartValues,
    timeTillNextEvent: number,
  ): string {
    return `${CommandType.genericSerial}|${this.toMsStr(timeTillNextEvent)}|${uart.ch}|${uart.baud}|${val.value};`;
  }

  //#endregion
  //#region HCR events

  // |___|_________|___________|___________|___________;
  //  evt time_till serial ch   baud rate   msg
  private convertHcrEvent(evt: ScriptEvent, timeTillNextEvent: number): string {
    const hcr = evt.event as HumanCyborgRelationsEvent;

    const uart = this.getUartValues(evt.scriptChannel);

    if (uart === undefined) {
      return this.noUartModule(evt, timeTillNextEvent);
    }

    return this.hcrAsString(hcr, uart, timeTillNextEvent);
  }

  hcrAsString(
    hcr: HumanCyborgRelationsEvent,
    uart: IUartValues,
    timeTillNextEvent: number,
  ): string {
    let val = '<';

    for (const cmd of hcr.commands) {
      if (cmd.valueA === null || cmd.valueA === undefined) {
        cmd.valueA = 0;
      }

      if (cmd.valueB === null || cmd.valueB === undefined) {
        cmd.valueB = 0;
      }

      let cmdS = HumanCyborgRelationsModule.getCommandString(cmd.command);
      let re = /#/;
      cmdS = cmdS.replace(re, this.hcrValueAsString(cmd.command, cmd.valueA));
      re = /\*/;
      cmdS = cmdS.replace(re, this.hcrValueAsString(cmd.command, cmd.valueB));
      val += cmdS + ',';
    }

    val = val.slice(0, -1);

    val += '>';

    return `${CommandType.genericSerial}|${this.toMsStr(timeTillNextEvent)}|${uart.ch}|${uart.baud}|${val};`;
  }

  hcrValueAsString(cmd: HumanCyborgRelationsCmd, val: number): string {
    if (
      cmd === HumanCyborgRelationsCmd.playWavOnA ||
      cmd === HumanCyborgRelationsCmd.playWavOnB ||
      cmd === HumanCyborgRelationsCmd.playSdRandomOnA ||
      cmd === HumanCyborgRelationsCmd.playSdRandomOnB
    ) {
      // for these commands the value is 4 positions with leading zeros, so pad the value with leading zeros if needed
      const valStr = val.toString().padStart(4, '0');
      return valStr;
    }

    return val.toString();
  }

  //#endregion
  //#region Kangaroo events

  // |___|_________|__________|__________|___|____|____|____;
  //  evt time_till serial ch  baud rate  ch  cmd  spd  pos
  private convertKangarooEvent(evt: ScriptEvent, timeTillNextEvent: number): string {
    const uart = this.getUartValues(evt.scriptChannel);

    if (uart === undefined) {
      return this.noUartModule(evt, timeTillNextEvent);
    }

    const kangaroo = evt.event as KangarooEvent;

    return this.kangarooAsString(kangaroo, uart, timeTillNextEvent);
  }

  kangarooAsString(evt: KangarooEvent, uart: IUartValues, timeTillNextEvent: number): string {
    let command = '';

    if (evt.ch1Action != KangarooAction.none) {
      const evtTime = evt.ch2Action === KangarooAction.none ? timeTillNextEvent : 0;

      // if the ch2 action is none, use timeTill. Otherwise we have 2 actions for the
      // same time period, so don't delay untill after second action is done.
      command = `${CommandType.kangaroo}|${this.toMsStr(evtTime)}|${uart.ch}|${uart.baud}|1|${evt.ch1Action}|${evt.ch1Speed}|${evt.ch1Position};`;
    }
    if (evt.ch2Action != KangarooAction.none) {
      command =
        command +
        `${CommandType.kangaroo}|${this.toMsStr(timeTillNextEvent)}|${uart.ch}|${uart.baud}|2|${evt.ch2Action}|${evt.ch2Speed}|${evt.ch2Position};`;
    }

    return command;
  }

  //#endregion
  //#region Maestro events

  // |___|_________|_____|___|_____|____|____;
  //  evt time_till ctrl  ch  pos  speed accel
  // The UART module and disabled channel checks run before the payload checks:
  // the Modules page is the fix to make first.
  private convertMaestroEvent(evt: ScriptEvent, timeTillNextEvent: number): string {
    const maestro = evt.event as MaestroEvent;

    const uart = this.getUartValues(evt.scriptChannel);
    if (uart === undefined) {
      return this.noUartModule(evt, timeTillNextEvent);
    }

    // Since AstrOs.ESP T-015 the firmware ignores moves on a disabled channel,
    // so the script would play without them (T-037)
    const maestroChannel = this.getMaestroChannel(evt.scriptChannel);
    if (maestroChannel !== undefined && !maestroChannel.enabled) {
      return this.eventProblem(
        ScriptUploadProblem.ChannelUnavailable,
        evt,
        `Maestro channel ${maestroChannel.channelNumber} (${maestroChannel.id}) is disabled`,
        timeTillNextEvent,
      );
    }

    if (maestro.channel < 0) {
      return this.eventProblem(
        ScriptUploadProblem.EventInvalid,
        evt,
        `Maestro channel ${maestro.channel} is below 0`,
        timeTillNextEvent,
      );
    }

    // a position that isn't a finite number (undefined, null, "") aborts the
    // firmware's std::stoi and reboots the controller
    if (!Number.isFinite(maestro.position)) {
      return this.eventProblem(
        ScriptUploadProblem.EventInvalid,
        evt,
        `position ${maestro.position} is not a number`,
        timeTillNextEvent,
      );
    }

    return this.maestroAsToString(maestro, uart, timeTillNextEvent);
  }

  maestroAsToString(evt: MaestroEvent, uart: IUartValues, next: number): string {
    return `${CommandType.maestro}|${this.toMsStr(next)}|${uart.idx}|${evt.channel}|${evt.position}|${evt.speed}|${evt.acceleration};`;
  }

  //#endregion
  //#region I2C events

  // |___|_________|___|________;
  //  evt time_till ch   msg
  private convertI2cEvent(evt: ScriptEvent, timeTillNextEvent: number): string {
    const i2c = evt.event as I2cEvent;

    const i2cAddress = this.getI2cChannel(evt.scriptChannel);
    if (i2cAddress === undefined) {
      return this.eventProblem(
        ScriptUploadProblem.ChannelUnavailable,
        evt,
        'no I2C module found',
        timeTillNextEvent,
      );
    }

    if (evt.moduleSubType !== ModuleSubType.genericI2C) {
      return this.eventProblem(
        ScriptUploadProblem.EventInvalid,
        evt,
        `I2C sub-type ${evt.moduleSubType} has no conversion`,
        timeTillNextEvent,
      );
    }

    return this.i2cAsString(i2c, i2cAddress, timeTillNextEvent);
  }

  i2cAsString(evt: I2cEvent, i2cAddress: number, timeTillNextEvent: number): string {
    return `${CommandType.i2c}|${this.toMsStr(timeTillNextEvent)}|${i2cAddress}|${evt.message};`;
  }

  //#endregion
  //#region GPIO events

  // |___|_________|___|____;
  //  evt time_till ch  val
  private convertGpioEvent(evt: ScriptEvent, timeTillNextEvent: number): string {
    const gpio = evt.event as GpioEvent;

    const gpioChannel = this.getGpioChannelNumber(evt.scriptChannel);
    if (gpioChannel === undefined) {
      return this.eventProblem(
        ScriptUploadProblem.ChannelUnavailable,
        evt,
        this.missingGpioChannelReason(evt.scriptChannel),
        timeTillNextEvent,
      );
    }

    return this.gpioEvtAsString(gpio, gpioChannel, timeTillNextEvent);
  }

  gpioEvtAsString(evt: GpioEvent, gpioChannel: number, timeTillNextEvent: number): string {
    return `${CommandType.gpio}|${this.toMsStr(timeTillNextEvent)}|${gpioChannel}|${evt.setHigh ? 1 : 0};`;
  }

  //#endregion
  //#region Random span events

  // A span that can't be sent becomes a buffer with the same delay, so the
  // events after it keep their times. Spans are best-effort (T-010), so this
  // never throws: a throw in convertScript refuses the whole upload.
  private convertRandomSpanEvent(evt: ScriptEvent, timeTillNextEvent: number): string {
    // both already ms; rounded once, so validation and the wire see the same value
    const spanMs = Math.round(Number(evt.endTime) - evt.time);

    let result: string | SpanSkipCause;
    try {
      result = this.randomSpanCommand(evt, spanMs, timeTillNextEvent);
    } catch (err) {
      // stored JSON can hold values that throw on Math.round or interpolation;
      // logged at error with the stack in case it is a converter bug instead
      logger.error({ err }, `${this.TAG}: converting random span ${evt.id} threw`);
      result = skipCause(SpanSkipReason.ConversionError, [
        `unexpected error: ${err instanceof Error ? err.message : 'unknown'}`,
      ]);
    }
    if (typeof result === 'string') {
      return result;
    }

    this.skipped.push({
      eventId: evt.id,
      scriptChannelId: evt.scriptChannel,
      reason: result.reason,
    });
    logger.warn(
      `${this.TAG}: skipping random span ${evt.id} on channel ${evt.scriptChannel} in script ${this.scriptId}: ${result.details.join('; ')}`,
    );
    return this.noneAsString(timeTillNextEvent);
  }

  // The span's command, or why it can't be sent.
  private randomSpanCommand(
    evt: ScriptEvent,
    spanMs: number,
    next: number,
  ): string | SpanSkipCause {
    if (evt.event === null || typeof evt.event !== 'object') {
      return skipCause(SpanSkipReason.PayloadInvalid, [
        `payload ${JSON.stringify(evt.event)} is not an object`,
      ]);
    }

    switch (evt.moduleSubType) {
      case ModuleSubType.genericGpio: {
        const gpioChannel = this.getGpioChannelNumber(evt.scriptChannel);
        if (gpioChannel === undefined) {
          return skipCause(SpanSkipReason.ChannelNotFound, [
            this.missingGpioChannelReason(evt.scriptChannel),
          ]);
        }
        // module config, fixed on the Modules page like a missing channel
        if (!(Number.isInteger(gpioChannel) && gpioChannel >= 0)) {
          return skipCause(SpanSkipReason.ChannelNotFound, [
            `GPIO channel ${gpioChannel} is not an integer ≥ 0`,
          ]);
        }

        const span = evt.event as RandomGpioEvent;
        const sent: RandomGpioEvent = {
          minGapMs: Math.round(span.minGapMs),
          maxGapMs: Math.round(span.maxGapMs),
        };

        const problems = randomSpanProblems(spanMs, sent, false);
        return problems.length > 0
          ? skipCause(SpanSkipReason.ParametersInvalid, problems)
          : this.randomGpioAsString(sent, gpioChannel, spanMs, next);
      }
      case ModuleSubType.maestro: {
        const uart = this.getUartValues(evt.scriptChannel);
        if (uart === undefined) {
          return skipCause(SpanSkipReason.ChannelNotFound, ['no UART module found']);
        }
        if (!(Number.isInteger(uart.idx) && uart.idx >= 0)) {
          return skipCause(SpanSkipReason.ChannelNotFound, [
            `UART idx ${uart.idx} is not an integer ≥ 0`,
          ]);
        }

        const maestroChannel = this.getMaestroChannel(evt.scriptChannel);
        if (maestroChannel === undefined) {
          return skipCause(SpanSkipReason.ChannelNotFound, ['no Maestro channel found']);
        }
        // the firmware refuses a span on a disabled channel (DISABLED_CHANNEL)
        if (!maestroChannel.enabled) {
          return skipCause(SpanSkipReason.ChannelNotFound, [
            `Maestro channel ${maestroChannel.channelNumber} (${maestroChannel.id}) is disabled`,
          ]);
        }
        const isServo = maestroChannel.isServo;

        // Copy each wire field by name. Without isServo, the validator knows a
        // Maestro payload by its channel key, so naming channel here gets it
        // checked (and failed) when the stored payload lacks it, instead of
        // sent as "undefined". Servo or digital is the channel's current
        // setting, not the payload's.
        const span = evt.event as RandomMaestroEvent;
        const sent: RandomMaestroEvent = {
          channel: span.channel,
          isServo,
          minGapMs: Math.round(span.minGapMs),
          maxGapMs: Math.round(span.maxGapMs),
          minPos: span.minPos,
          maxPos: span.maxPos,
          minMove: span.minMove,
          maxMove: span.maxMove,
          minSpeed: span.minSpeed,
          maxSpeed: span.maxSpeed,
        };

        const problems = randomSpanProblems(spanMs, sent, isServo);
        return problems.length > 0
          ? skipCause(SpanSkipReason.ParametersInvalid, problems)
          : this.randomMaestroAsString(sent, uart, spanMs, next);
      }
      default:
        return skipCause(SpanSkipReason.UnsupportedSubtype, [
          `moduleSubType ${evt.moduleSubType} has no random span`,
        ]);
    }
  }

  // |___|_________|____|______|________|________;
  //  evt time_till gpio spanMs minGapMs maxGapMs
  randomGpioAsString(
    evt: RandomGpioEvent,
    gpioChannel: number,
    spanMs: number,
    next: number,
  ): string {
    return `${CommandType.gpioRandom}|${this.toMsStr(next)}|${gpioChannel}|${this.toMsStr(spanMs)}|${this.toMsStr(evt.minGapMs)}|${this.toMsStr(evt.maxGapMs)};`;
  }

  // |___|_________|____|___|______|________|________|______|______|_______|_______|________|________|_____;
  //  evt time_till ctrl ch  spanMs minGapMs maxGapMs minPos maxPos minMove maxMove minSpeed maxSpeed accel
  // A digital channel sends the seven fields after maxGapMs as 0. maxMove null is
  // sent as 0, and accel is always 0 (random spans have no acceleration).
  randomMaestroAsString(
    evt: RandomMaestroEvent,
    uart: IUartValues,
    spanMs: number,
    next: number,
  ): string {
    const servoFields = evt.isServo
      ? [evt.minPos, evt.maxPos, evt.minMove, evt.maxMove ?? 0, evt.minSpeed, evt.maxSpeed, 0]
      : [0, 0, 0, 0, 0, 0, 0];

    return `${CommandType.maestroRandom}|${this.toMsStr(next)}|${uart.idx}|${evt.channel}|${this.toMsStr(spanMs)}|${this.toMsStr(evt.minGapMs)}|${this.toMsStr(evt.maxGapMs)}|${servoFields.join('|')};`;
  }

  //#endregion
  //#region Buffer event

  // |___|_________|____;
  //  evt time_till ch (event is at least 3 parts)
  // Module type none is the converter's own buffer (addBufferEvent); a stored
  // event can't be sent as one.
  private convertBufferEvent(evt: ScriptEvent, timeTillNextEvent: number): string {
    if (evt.scriptChannel !== 'buffer') {
      return this.eventProblem(
        ScriptUploadProblem.EventInvalid,
        evt,
        'a stored event has module type none',
        timeTillNextEvent,
      );
    }

    return this.noneAsString(timeTillNextEvent);
  }

  noneAsString(timeTillNextEvent: number): string {
    return `${CommandType.none}|${this.toMsStr(timeTillNextEvent)}|0;`;
  }

  //#endregion
  //#region Utility functions

  getUartValues(scriptCh: string): IUartValues | undefined {
    const moduleId = this.scriptChannelModuleMap.get(scriptCh);

    if (moduleId === undefined) {
      return undefined;
    }

    const module = this.modulesMap.get(moduleId);
    if (module === undefined) {
      return undefined;
    }

    if (module.moduleType !== ModuleType.uart) {
      return undefined;
    }

    const val = module as UartModule;

    return { idx: val.idx, ch: val.uartChannel, baud: val.baudRate };
  }

  getGpioChannelNumber(scriptCh: string): number | undefined {
    const channel = this.scriptChannelMap.get(scriptCh);

    if (channel === undefined) {
      return undefined;
    }

    return this.gpioChannelNumberMap.get(channel.moduleChannelId);
  }

  // getGpioChannelMap holds enabled channels only, so a disabled one misses too
  private missingGpioChannelReason(scriptCh: string): string {
    const channel = this.scriptChannelMap.get(scriptCh)?.moduleChannel;

    if (channel instanceof GpioChannel && !channel.enabled) {
      return `GPIO channel ${channel.channelNumber} (${channel.id}) is disabled`;
    }

    return `no GPIO channel found for ${channel?.id || 'an unknown channel'}`;
  }

  getMaestroChannel(scriptCh: string): MaestroChannel | undefined {
    const channel = this.scriptChannelMap.get(scriptCh)?.moduleChannel;

    return channel instanceof MaestroChannel ? channel : undefined;
  }

  getI2cChannel(scriptCh: string): number | undefined {
    const moduleId = this.scriptChannelModuleMap.get(scriptCh);

    if (moduleId === undefined) {
      return undefined;
    }

    const module = this.modulesMap.get(moduleId);
    if (module === undefined) {
      return undefined;
    }

    if (module.moduleType !== ModuleType.i2c) {
      return undefined;
    }

    const val = module as unknown as I2cModule;

    return val.i2cAddress;
  }

  toMsStr(time: number): string {
    // remove any decimal places and convert to string
    return time.toFixed(0);
  }
}
