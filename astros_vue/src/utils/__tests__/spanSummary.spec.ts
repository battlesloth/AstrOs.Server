import { describe, it, expect } from 'vitest';
import { createI18n } from 'vue-i18n';
import enUS from '@/locales/enUS.json';
import { ModuleSubType, ModuleType, ScriptChannelType } from '@/enums';
import type { ScriptEvent } from '@/models';
import type { ScriptEventTypes } from '@/models/scripts/events/scriptEventTypes';
import { spanSummary } from '@/utils/spanSummary';

// The real enUS strings, so a missing or misnamed key fails here rather
// than drawing its key path on the timeline.
const { t } = createI18n({
  legacy: false,
  locale: 'enUS',
  fallbackLocale: 'enUS',
  messages: { enUS },
}).global;

function spanEvent(moduleSubType: ModuleSubType, event: ScriptEventTypes): ScriptEvent {
  return {
    id: 'e1',
    scriptChannel: 'ch1',
    moduleType: moduleSubType === ModuleSubType.GENERIC_GPIO ? ModuleType.GPIO : ModuleType.UART,
    moduleSubType,
    time: 10,
    endTime: 15,
    event,
  };
}

function servoSpan(overrides: Record<string, unknown> = {}): ScriptEvent {
  return spanEvent(ModuleSubType.MAESTRO, {
    channel: 3,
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
  } as ScriptEventTypes);
}

const SERVO = ScriptChannelType.SERVO;
const GPIO = ScriptChannelType.GPIO;

// A span's summary on a servo lane, and on a GPIO lane (an ESP GPIO or a
// Maestro digital channel).
const onServoLane = (event: ScriptEvent) => spanSummary(event, SERVO, t);
const onGpioLane = (event: ScriptEvent) => spanSummary(event, GPIO, t);

function gpioSpan(minGapMs: unknown, maxGapMs: unknown): ScriptEvent {
  return spanEvent(ModuleSubType.GENERIC_GPIO, { minGapMs, maxGapMs } as ScriptEventTypes);
}

describe('spanSummary', () => {
  it('writes out a servo span: gaps, position range, move range and speed', () => {
    expect(onServoLane(servoSpan())).toBe(
      'Random · every 0.4–2.0 s / pos 20–100% · move 15–60% · speed unlimited',
    );
  });

  it('reads a blank max move as open-ended', () => {
    expect(onServoLane(servoSpan({ maxMove: null }))).toBe(
      'Random · every 0.4–2.0 s / pos 20–100% · move ≥15% · speed unlimited',
    );
  });

  it('reads a missing max move as blank, as the API does', () => {
    const event = servoSpan();
    delete (event.event as unknown as Record<string, unknown>).maxMove;
    expect(onServoLane(event)).toBe(
      'Random · every 0.4–2.0 s / pos 20–100% · move ≥15% · speed unlimited',
    );
  });

  // 0 and 0 is unlimited (T-032), the dialog's word for it.
  describe('speed', () => {
    const MOVE = 'Random · every 0.4–2.0 s / pos 20–100% · move';

    it.each([
      ['a range', 20, 60, '20–60'],
      ['one speed', 40, 40, '40'],
      ['0 and 0', 0, 0, 'unlimited'],
      ['a hand-edited 0 and 50', 0, 50, '0–50'],
      ['a hand-edited 50 and 0', 50, 0, '50–0'],
      ['a missing min', undefined, 60, '?–60'],
      ['a max that is a string', 20, '60', '20–?'],
      ['neither (an old-shape payload)', undefined, undefined, '?–?'],
    ])('%s: %j and %j reads "speed %s"', (_name, minSpeed, maxSpeed, expected) => {
      expect(onServoLane(servoSpan({ minSpeed, maxSpeed }))).toBe(
        `${MOVE} 15–60% · speed ${expected}`,
      );
      expect(onServoLane(servoSpan({ minSpeed, maxSpeed, maxMove: null }))).toBe(
        `${MOVE} ≥15% · speed ${expected}`,
      );
    });
  });

  it('writes out an ESP GPIO span as toggles', () => {
    expect(onGpioLane(gpioSpan(50, 400))).toBe('Random · toggle every 0.05–0.40 s');
  });

  it('writes out a digital Maestro span as toggles, ignoring its unused servo fields', () => {
    const event = servoSpan({
      isServo: false,
      minGapMs: 50,
      maxGapMs: 400,
      minPos: 0,
      maxPos: 0,
      minSpeed: 20,
      maxSpeed: 60,
    });
    expect(onGpioLane(event)).toBe('Random · toggle every 0.05–0.40 s');
  });

  // The bar shows its lane's kind, as its icon and band do (Jeff,
  // 2026-12-05). A payload's isServo is a copy the API rewrites from the
  // Maestro channel's current setting on save, so after a channel switch it
  // can disagree with the lane; such a lane opens in the repair wizard, not
  // on the timeline, until it is reassigned or removed.
  describe('the kind comes from the lane, not the payload', () => {
    it('reads a span on a servo lane as a servo, though its payload says digital', () => {
      expect(onServoLane(servoSpan({ isServo: false }))).toBe(
        'Random · every 0.4–2.0 s / pos 20–100% · move 15–60% · speed unlimited',
      );
    });

    it('reads a span on a digital lane as toggles, though its payload says servo', () => {
      const event = servoSpan({ minGapMs: 50, maxGapMs: 400 });
      expect(onGpioLane(event)).toBe('Random · toggle every 0.05–0.40 s');
    });

    it('reads a Maestro span with no isServo (an old or hand-edited payload) by its lane', () => {
      const event = servoSpan({ minGapMs: 50, maxGapMs: 400 });
      delete (event.event as unknown as Record<string, unknown>).isServo;
      expect(onServoLane(event)).toBe(
        'Random · every 0.05–0.40 s / pos 20–100% · move 15–60% · speed unlimited',
      );
      expect(onGpioLane(event)).toBe('Random · toggle every 0.05–0.40 s');
    });
  });

  describe('gap decimals: both ends share the fewest decimals (1 to 3) that show each exactly', () => {
    it.each([
      [100, 1000, '0.1–1.0'],
      [450, 2000, '0.45–2.00'],
      [20, 20, '0.02–0.02'],
      [125, 500, '0.125–0.500'],
      [1000, 60000, '1.0–60.0'],
      [400, 2050, '0.40–2.05'],
    ])('%i–%i ms reads %s s', (minGapMs, maxGapMs, expected) => {
      expect(onGpioLane(gpioSpan(minGapMs, maxGapMs))).toBe(`Random · toggle every ${expected} s`);
    });
  });

  it('judges a gap in whole ms, as stored: a hand-edited 2009.9999999999998 ms reads 2.01 s', () => {
    expect(onGpioLane(gpioSpan(20, 2009.9999999999998))).toBe('Random · toggle every 0.02–2.01 s');
  });

  describe('a value that is not a number (only a hand edit makes one) reads "?"', () => {
    it('a missing gap', () => {
      expect(onGpioLane(gpioSpan(undefined, 400))).toBe('Random · toggle every ?–0.4 s');
    });

    it('a position that is a string', () => {
      expect(onServoLane(servoSpan({ minPos: '20' }))).toBe(
        'Random · every 0.4–2.0 s / pos ?–100% · move 15–60% · speed unlimited',
      );
    });

    it('a max move that is set but not a number', () => {
      expect(onServoLane(servoSpan({ maxMove: 'lots' }))).toBe(
        'Random · every 0.4–2.0 s / pos 20–100% · move 15–?% · speed unlimited',
      );
    });

    it('a span with no payload', () => {
      expect(onGpioLane(spanEvent(ModuleSubType.GENERIC_GPIO, undefined))).toBe(
        'Random · toggle every ?–? s',
      );
    });
  });

  it.each([
    ['a Kangaroo', ScriptChannelType.KANGAROO],
    ['an untyped', ScriptChannelType.NONE],
  ])('says only "Random" on %s lane, which has no random mode', (_name, lane) => {
    expect(spanSummary(spanEvent(ModuleSubType.KANGAROO, undefined), lane, t)).toBe('Random');
    expect(spanSummary(gpioSpan(50, 400), lane, t)).toBe('Random');
  });
});
