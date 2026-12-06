import { describe, it, expect } from 'vitest';
import { ModuleSubType, ModuleType } from '@/enums';
import type { GpioChannel, MaestroChannel, PwmChannel, ScriptEvent } from '@/models';
import { useEventConverter } from '../useEventConverter';

const SPAN_ERROR = 'Random spans convert only between ESP GPIO and Maestro digital channels';
const SERVO_SPAN_ERROR = /Maestro servo channel/;

const maestroChannel: MaestroChannel = {
  id: 'maestro-ch',
  parentId: 'maestro-board',
  channelName: 'Relay 7',
  enabled: true,
  moduleType: ModuleType.UART,
  moduleSubType: ModuleSubType.MAESTRO,
  channelNumber: 7,
  isServo: false,
  minPos: 500,
  maxPos: 2500,
  homePos: 1500,
  inverted: false,
  releaseMs: 5000,
};

const maestroServoChannel: MaestroChannel = {
  ...maestroChannel,
  id: 'maestro-servo-ch',
  channelName: 'Servo 3',
  channelNumber: 3,
  isServo: true,
};

const gpioChannel: GpioChannel = {
  id: 'gpio-ch',
  parentId: 'location',
  channelName: 'GPIO 2',
  enabled: true,
  moduleType: ModuleType.GPIO,
  moduleSubType: ModuleSubType.GENERIC_GPIO,
  channelNumber: 2,
  defaultHigh: false,
};

const pwmChannel: PwmChannel = {
  id: 'pwm-ch',
  parentId: 'pwm-board',
  channelName: 'PWM 0',
  enabled: true,
  moduleType: ModuleType.I2C,
  moduleSubType: ModuleSubType.PWM_BOARD,
  channelId: 0,
  minPos: 500,
  maxPos: 2500,
  homePos: 1500,
  inverted: false,
};

function gpioPoint(id: string, time: number, setHigh: boolean): ScriptEvent {
  return {
    id,
    scriptChannel: 'sc-1',
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
    time,
    endTime: null,
    event: { setHigh },
  };
}

function gpioSpan(id: string): ScriptEvent {
  return {
    id,
    scriptChannel: 'sc-1',
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
    time: 1.0,
    endTime: 6.0,
    event: { minGapMs: 50, maxGapMs: 400 },
  };
}

function maestroPoint(id: string, time: number, position: number): ScriptEvent {
  return {
    id,
    scriptChannel: 'sc-1',
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    time,
    endTime: null,
    event: { channel: 7, isServo: false, position, speed: 0, acceleration: 0 },
  };
}

// Digital by default, with nonzero servo fields, so a conversion that
// copied them across would show. isServo true makes it a servo span.
function maestroSpan(id: string, isServo = false): ScriptEvent {
  return {
    id,
    scriptChannel: 'sc-1',
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    time: 2.0,
    endTime: 18.5,
    event: {
      channel: 7,
      isServo,
      minGapMs: 400,
      maxGapMs: 2000,
      minPos: 10,
      maxPos: 90,
      minMove: 5,
      maxMove: 40,
      speed: 3,
      acceleration: 2,
    },
  };
}

describe('useEventConverter', () => {
  const { convertEventsForChannelType } = useEventConverter();

  describe('ESP GPIO to Maestro digital', () => {
    it('converts a span, keeping its times and gaps, on the target channel', () => {
      const converted = convertEventsForChannelType(
        { s: gpioSpan('s') },
        ModuleSubType.GENERIC_GPIO,
        maestroChannel,
      );

      expect(converted).toEqual({
        s: {
          id: 's',
          scriptChannel: 'sc-1',
          moduleType: ModuleType.UART,
          moduleSubType: ModuleSubType.MAESTRO,
          time: 1.0,
          endTime: 6.0,
          event: {
            channel: 7,
            isServo: false,
            minGapMs: 50,
            maxGapMs: 400,
            minPos: 0,
            maxPos: 0,
            minMove: 0,
            maxMove: null,
            speed: 0,
            acceleration: 0,
          },
        },
      });
    });

    it('converts each event of a mixed lane by its own kind', () => {
      const converted = convertEventsForChannelType(
        { p: gpioPoint('p', 0.5, true), s: gpioSpan('s') },
        ModuleSubType.GENERIC_GPIO,
        maestroChannel,
      );

      expect(converted.p?.endTime).toBeNull();
      expect(converted.p?.event).toEqual({
        channel: 7,
        isServo: false,
        position: 2500,
        speed: 0,
        acceleration: 0,
      });
      expect(converted.s?.endTime).toBe(6.0);
      expect(converted.s?.event).toMatchObject({ channel: 7, minGapMs: 50, maxGapMs: 400 });
    });
  });

  describe('Maestro digital to ESP GPIO', () => {
    it('converts a span, keeping its times and gaps and dropping the Maestro fields', () => {
      const converted = convertEventsForChannelType(
        { s: maestroSpan('s') },
        ModuleSubType.MAESTRO,
        gpioChannel,
      );

      expect(converted).toEqual({
        s: {
          id: 's',
          scriptChannel: 'sc-1',
          moduleType: ModuleType.GPIO,
          moduleSubType: ModuleSubType.GENERIC_GPIO,
          time: 2.0,
          endTime: 18.5,
          event: { minGapMs: 400, maxGapMs: 2000 },
        },
      });
    });

    it('converts each event of a mixed lane by its own kind', () => {
      const converted = convertEventsForChannelType(
        { p: maestroPoint('p', 0.5, 500), s: maestroSpan('s') },
        ModuleSubType.MAESTRO,
        gpioChannel,
      );

      expect(converted.p?.endTime).toBeNull();
      expect(converted.p?.event).toEqual({ setHigh: false });
      expect(converted.s?.endTime).toBe(18.5);
      expect(converted.s?.event).toEqual({ minGapMs: 400, maxGapMs: 2000 });
    });
  });

  it('brings a GPIO span back unchanged after a swap to Maestro digital and back', () => {
    const there = convertEventsForChannelType(
      { s: gpioSpan('s') },
      ModuleSubType.GENERIC_GPIO,
      maestroChannel,
    );
    const back = convertEventsForChannelType(there, ModuleSubType.MAESTRO, gpioChannel);

    expect(back).toEqual({ s: gpioSpan('s') });
  });

  // The timeline's boxes hold the store's event objects, and a drag or edit
  // writes to them: new objects would leave the boxes behind after a swap.
  describe('converts in place', () => {
    it('rewrites the same map and event objects, GPIO to Maestro', () => {
      const point = gpioPoint('p', 0.5, true);
      const span = gpioSpan('s');
      const events = { p: point, s: span };

      const converted = convertEventsForChannelType(
        events,
        ModuleSubType.GENERIC_GPIO,
        maestroChannel,
      );

      expect(converted).toBe(events);
      expect(converted.p).toBe(point);
      expect(converted.s).toBe(span);
      expect(point.moduleSubType).toBe(ModuleSubType.MAESTRO);
      expect(span.moduleSubType).toBe(ModuleSubType.MAESTRO);
      expect(span.event).toMatchObject({ channel: 7, minGapMs: 50, maxGapMs: 400 });
    });

    it('rewrites the same map and event objects, Maestro to GPIO', () => {
      const point = maestroPoint('p', 0.5, 2500);
      const span = maestroSpan('s');
      const events = { p: point, s: span };

      const converted = convertEventsForChannelType(events, ModuleSubType.MAESTRO, gpioChannel);

      expect(converted).toBe(events);
      expect(converted.p).toBe(point);
      expect(converted.s).toBe(span);
      expect(point.event).toEqual({ setHigh: true });
      expect(span.event).toEqual({ minGapMs: 400, maxGapMs: 2000 });
    });

    // The point comes first, so a conversion that wrote as it went would
    // have rewritten it before reaching the span it refuses.
    it('leaves every event untouched when it throws', () => {
      const toServo = { p: gpioPoint('p', 0.5, true), s: gpioSpan('s') };
      const fromServo = { p: maestroPoint('p', 0.5, 2500), s: maestroSpan('s', true) };

      expect(() =>
        convertEventsForChannelType(toServo, ModuleSubType.GENERIC_GPIO, maestroServoChannel),
      ).toThrow();
      expect(() =>
        convertEventsForChannelType(fromServo, ModuleSubType.MAESTRO, gpioChannel),
      ).toThrow();

      expect(toServo).toEqual({ p: gpioPoint('p', 0.5, true), s: gpioSpan('s') });
      expect(fromServo).toEqual({ p: maestroPoint('p', 0.5, 2500), s: maestroSpan('s', true) });
    });

    // A missing payload (only a hand edit makes one) throws while the new
    // payloads are built, before the valid point ahead of it is rewritten.
    it('leaves every event untouched when a payload is missing', () => {
      const unreadable: ScriptEvent = { ...gpioPoint('bad', 3.0, true), event: undefined };
      const events = { p: gpioPoint('p', 0.5, true), bad: unreadable };

      expect(() =>
        convertEventsForChannelType(events, ModuleSubType.GENERIC_GPIO, maestroChannel),
      ).toThrow();

      expect(events).toEqual({
        p: gpioPoint('p', 0.5, true),
        bad: { ...gpioPoint('bad', 3.0, true), event: undefined },
      });
    });
  });

  describe('Maestro servo spans are never converted', () => {
    it('throws when a GPIO lane holding a span moves to a Maestro servo channel', () => {
      // A point first: the span is refused even when it is not the first event.
      const events = { p: gpioPoint('p', 0.5, true), s: gpioSpan('s') };

      expect(() =>
        convertEventsForChannelType(events, ModuleSubType.GENERIC_GPIO, maestroServoChannel),
      ).toThrow(SERVO_SPAN_ERROR);
    });

    it('throws when a Maestro lane holds a servo span', () => {
      const events = { p: maestroPoint('p', 0.5, 2500), s: maestroSpan('s', true) };

      expect(() => convertEventsForChannelType(events, ModuleSubType.MAESTRO, gpioChannel)).toThrow(
        SERVO_SPAN_ERROR,
      );
    });

    // A digital span first: every span is checked, not only the first.
    it('throws when a servo span follows a digital one', () => {
      const servo = { ...maestroSpan('servo', true), time: 20, endTime: 25 };
      const events = { digital: maestroSpan('digital'), servo };

      expect(() => convertEventsForChannelType(events, ModuleSubType.MAESTRO, gpioChannel)).toThrow(
        SERVO_SPAN_ERROR,
      );
    });

    // Two Maestro servo channels share a sub-type, so a servo lane's swap
    // passes through: the servo guards are for a cross-type swap only.
    it('passes a servo span through to another Maestro servo channel', () => {
      const events = { s: maestroSpan('s', true) };

      expect(convertEventsForChannelType(events, ModuleSubType.MAESTRO, maestroServoChannel)).toBe(
        events,
      );
      expect(events).toEqual({ s: maestroSpan('s', true) });
    });

    // Points still convert to a servo channel, as before T-025: only a span
    // is refused.
    it('still converts a lane of GPIO points to a Maestro servo channel', () => {
      const converted = convertEventsForChannelType(
        { p: gpioPoint('p', 0.5, true) },
        ModuleSubType.GENERIC_GPIO,
        maestroServoChannel,
      );

      expect(converted.p?.moduleSubType).toBe(ModuleSubType.MAESTRO);
      expect(converted.p?.event).toMatchObject({ channel: 3, position: 2500 });
    });
  });

  describe('every other pair keeps throwing', () => {
    it('throws the span error for a span', () => {
      expect(() =>
        convertEventsForChannelType({ s: gpioSpan('s') }, ModuleSubType.GENERIC_GPIO, pwmChannel),
      ).toThrow(SPAN_ERROR);
      expect(() =>
        convertEventsForChannelType(
          { s: maestroSpan('s', true) },
          ModuleSubType.MAESTRO,
          pwmChannel,
        ),
      ).toThrow(SPAN_ERROR);
    });

    it('throws for a lane of points', () => {
      expect(() =>
        convertEventsForChannelType(
          { p: gpioPoint('p', 0.5, true) },
          ModuleSubType.GENERIC_GPIO,
          pwmChannel,
        ),
      ).toThrow('is not supported');
    });
  });

  // Swapping to another channel of the same sub-type is not a conversion.
  // A conversion in place also returns the same map, so the events are
  // checked too: converting the point would rewrite its payload.
  it('passes a lane through unchanged when the sub-type does not change', () => {
    const events = { p: gpioPoint('p', 0.5, true), s: gpioSpan('s') };

    expect(convertEventsForChannelType(events, ModuleSubType.GENERIC_GPIO, gpioChannel)).toBe(
      events,
    );
    expect(events).toEqual({ p: gpioPoint('p', 0.5, true), s: gpioSpan('s') });
  });

  it('converts GPIO points to Maestro points with a null endTime', () => {
    const events = { a: gpioPoint('a', 0.5, true), b: gpioPoint('b', 3.2, false) };

    expect(convertEventsForChannelType(events, ModuleSubType.GENERIC_GPIO, maestroChannel)).toEqual(
      {
        a: {
          id: 'a',
          scriptChannel: 'sc-1',
          moduleType: ModuleType.UART,
          moduleSubType: ModuleSubType.MAESTRO,
          time: 0.5,
          endTime: null,
          event: { channel: 7, isServo: false, position: 2500, speed: 0, acceleration: 0 },
        },
        b: {
          id: 'b',
          scriptChannel: 'sc-1',
          moduleType: ModuleType.UART,
          moduleSubType: ModuleSubType.MAESTRO,
          time: 3.2,
          endTime: null,
          event: { channel: 7, isServo: false, position: 500, speed: 0, acceleration: 0 },
        },
      },
    );
  });

  it('converts Maestro points to GPIO points with a null endTime', () => {
    expect(
      convertEventsForChannelType(
        { m: maestroPoint('m', 4.0, 2500) },
        ModuleSubType.MAESTRO,
        gpioChannel,
      ),
    ).toEqual({
      m: {
        id: 'm',
        scriptChannel: 'sc-1',
        moduleType: ModuleType.GPIO,
        moduleSubType: ModuleSubType.GENERIC_GPIO,
        time: 4.0,
        endTime: null,
        event: { setHigh: true },
      },
    });
  });

  // Matches the API, which saves an event that omits endTime as a point.
  // The servo target refuses spans: taken for a span by the guard, an event
  // without endTime would throw; taken for one by the payload builder, it
  // would get a span payload.
  it('converts an event without an endTime property as a point', () => {
    const point = gpioPoint('p', 1.0, true);
    delete (point as Partial<ScriptEvent>).endTime;

    const converted = convertEventsForChannelType(
      { p: point },
      ModuleSubType.GENERIC_GPIO,
      maestroServoChannel,
    );

    expect(converted.p).toEqual({
      id: 'p',
      scriptChannel: 'sc-1',
      moduleType: ModuleType.UART,
      moduleSubType: ModuleSubType.MAESTRO,
      time: 1.0,
      endTime: null,
      event: { channel: 3, isServo: false, position: 2500, speed: 0, acceleration: 0 },
    });
  });

  it('converts a Maestro event without an endTime property as a point', () => {
    const point = maestroPoint('m', 1.0, 2500);
    delete (point as Partial<ScriptEvent>).endTime;

    const converted = convertEventsForChannelType({ m: point }, ModuleSubType.MAESTRO, gpioChannel);

    expect(converted.m).toEqual({
      id: 'm',
      scriptChannel: 'sc-1',
      moduleType: ModuleType.GPIO,
      moduleSubType: ModuleSubType.GENERIC_GPIO,
      time: 1.0,
      endTime: null,
      event: { setHigh: true },
    });
  });
});
