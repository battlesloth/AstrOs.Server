import type {
  GpioEvent,
  MaestroChannel,
  MaestroEvent,
  ModuleChannelType,
  RandomGpioEvent,
  RandomMaestroEvent,
  ScriptEvent,
} from '@/models';
import type { ScriptEventTypes } from '@/models/scripts/events/scriptEventTypes';
import { ModuleSubType, ModuleType } from '@/enums';
import { isSpanEvent } from '@/utils/spanRules';

export function useEventConverter() {
  /**
   * Converts events for a swap, a repair or a copy from `fromSubType` to `toChannel`.
   * Rewrites `events` and its event objects in place and returns the same
   * map: the timeline's boxes hold these objects, so a drag or edit after a
   * swap still reaches the store.
   *
   * A span converts only between ESP GPIO and Maestro digital channels. Both
   * share the 0.02 s gap floor, so a span valid on one is valid on the other,
   * and its times and gaps carry over unchanged. Every guard runs, and every
   * new payload is built, before the first write, so a throw leaves the
   * events as they were. A swap's caller (`updateChannelValues`) has already
   * re-pointed the lane by then: PLAN.md Backlog. The scripter store's
   * `applyRepairs` tries each conversion on a copy first, and `copyEvent`
   * converts only the new copy.
   */
  function convertEventsForChannelType(
    events: { [key: string]: ScriptEvent },
    fromSubType: ModuleSubType,
    toChannel: ModuleChannelType,
  ): { [key: string]: ScriptEvent } {
    if (fromSubType === toChannel.moduleSubType) {
      return events;
    }

    const spans = Object.values(events).filter(isSpanEvent);

    if (
      fromSubType === ModuleSubType.GENERIC_GPIO &&
      toChannel.moduleSubType === ModuleSubType.MAESTRO
    ) {
      const maestroChannel = toChannel as MaestroChannel;
      if (maestroChannel.isServo && spans.length > 0) {
        throw new Error('A random span cannot be converted to a Maestro servo channel');
      }
      return convertFromGpioToMaestroGpio(events, maestroChannel.channelNumber);
    }

    if (
      fromSubType === ModuleSubType.MAESTRO &&
      toChannel.moduleSubType === ModuleSubType.GENERIC_GPIO
    ) {
      // The payload's isServo is the only servo signal here: the converter
      // gets the source sub-type, not the source channel.
      if (spans.some((span) => (span.event as RandomMaestroEvent).isServo)) {
        throw new Error('A random span on a Maestro servo channel cannot be converted');
      }
      return convertFromMaestroGpioToGpio(events);
    }

    if (spans.length > 0) {
      throw new Error('Random spans convert only between ESP GPIO and Maestro digital channels');
    }

    throw new Error(
      `Event conversion from ${fromSubType} to ${toChannel.moduleSubType} is not supported.`,
    );
  }

  function convertFromGpioToMaestroGpio(
    events: { [key: string]: ScriptEvent },
    channelNumber: number,
  ): {
    [key: string]: ScriptEvent;
  } {
    return rewriteInPlace(events, ModuleType.UART, ModuleSubType.MAESTRO, (event) =>
      isSpanEvent(event)
        ? maestroSpanFromGpio(event.event as RandomGpioEvent, channelNumber)
        : maestroPointFromGpio(event.event as GpioEvent, channelNumber),
    );
  }

  function convertFromMaestroGpioToGpio(events: { [key: string]: ScriptEvent }): {
    [key: string]: ScriptEvent;
  } {
    return rewriteInPlace(events, ModuleType.GPIO, ModuleSubType.GENERIC_GPIO, (event) =>
      isSpanEvent(event)
        ? gpioSpanFromMaestro(event.event as RandomMaestroEvent)
        : gpioPointFromMaestro(event.event as MaestroEvent),
    );
  }

  // Builds every payload first, so a missing payload (only a hand edit makes
  // one) throws before any event is rewritten. A payload of the wrong shape
  // isn't checked and converts silently: a point comes out Low, a span's
  // gaps are undefined (PLAN.md Backlog).
  function rewriteInPlace(
    events: { [key: string]: ScriptEvent },
    moduleType: ModuleType,
    moduleSubType: ModuleSubType,
    payloadFor: (event: ScriptEvent) => ScriptEventTypes,
  ): { [key: string]: ScriptEvent } {
    const payloads = Object.values(events).map((event) => [event, payloadFor(event)] as const);
    for (const [event, payload] of payloads) {
      event.moduleType = moduleType;
      event.moduleSubType = moduleSubType;
      event.endTime = event.endTime ?? null;
      event.event = payload;
    }
    return events;
  }

  function maestroPointFromGpio(point: GpioEvent, channelNumber: number): MaestroEvent {
    return {
      channel: channelNumber,
      isServo: false,
      position: point.setHigh ? 2500 : 500,
      speed: 0,
      acceleration: 0,
    };
  }

  // A digital Maestro span uses only channel and the gaps: isServo is false
  // and the rest are 0 / null, as the GPIO event dialog writes them.
  function maestroSpanFromGpio(span: RandomGpioEvent, channelNumber: number): RandomMaestroEvent {
    return {
      channel: channelNumber,
      isServo: false,
      minGapMs: span.minGapMs,
      maxGapMs: span.maxGapMs,
      minPos: 0,
      maxPos: 0,
      minMove: 0,
      maxMove: null,
      minSpeed: 0,
      maxSpeed: 0,
    };
  }

  function gpioPointFromMaestro(point: MaestroEvent): GpioEvent {
    return { setHigh: point.position >= 1250 };
  }

  function gpioSpanFromMaestro(span: RandomMaestroEvent): RandomGpioEvent {
    return { minGapMs: span.minGapMs, maxGapMs: span.maxGapMs };
  }

  return {
    convertEventsForChannelType,
  };
}
