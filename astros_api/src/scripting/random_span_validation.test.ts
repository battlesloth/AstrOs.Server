import { describe, expect, it } from 'vitest';
import { randomSpanProblems } from './random_span_validation.js';
import { RandomGpioEvent, RandomMaestroEvent } from '../models/index.js';

// Most cases change one field of a valid baseline and expect exactly one
// problem, naming that field. The position cases move minPos and maxPos
// together to keep the range valid. The min move cases past the baseline's
// max move (60) also blank maxMove, so only minMove's problem shows.
const SPAN_MS = 14000;

function servo(overrides: Partial<RandomMaestroEvent> = {}): RandomMaestroEvent {
  return {
    channel: 2,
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

function gpio(overrides: Partial<RandomGpioEvent> = {}): RandomGpioEvent {
  return { minGapMs: 50, maxGapMs: 400, ...overrides };
}

// A copy of obj without the named keys.
function omit(obj: object, ...keys: string[]): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...obj };
  for (const key of keys) {
    delete copy[key];
  }
  return copy;
}

// Each message starts with the field it is about.
function oneProblemNaming(field: string) {
  return [expect.stringMatching(new RegExp(`^${field}`))];
}

describe('randomSpanProblems', () => {
  it('the baselines are valid', () => {
    expect(randomSpanProblems(SPAN_MS, servo(), true)).toEqual([]);
    expect(randomSpanProblems(SPAN_MS, gpio(), false)).toEqual([]);
  });

  it('minMove past half the range is valid', () => {
    expect(randomSpanProblems(SPAN_MS, servo({ minMove: 41 }), true)).toEqual([]);
  });

  it('minMove equal to the range is valid; one more is rejected', () => {
    expect(randomSpanProblems(SPAN_MS, servo({ minMove: 80, maxMove: null }), true)).toEqual([]);
    expect(randomSpanProblems(SPAN_MS, servo({ minMove: 81, maxMove: null }), true)).toEqual(
      oneProblemNaming('minMove'),
    );
  });

  it('minMove 1 is valid; 0 is rejected', () => {
    expect(randomSpanProblems(SPAN_MS, servo({ minMove: 1 }), true)).toEqual([]);
    expect(randomSpanProblems(SPAN_MS, servo({ minMove: 0 }), true)).toEqual(
      oneProblemNaming('minMove'),
    );
  });

  it('maxMove equal to the range is valid; one more is rejected', () => {
    expect(randomSpanProblems(SPAN_MS, servo({ maxMove: 80 }), true)).toEqual([]);
    expect(randomSpanProblems(SPAN_MS, servo({ maxMove: 81 }), true)).toEqual(
      oneProblemNaming('maxMove'),
    );
  });

  it('maxMove equal to minMove is valid; below it is rejected', () => {
    expect(randomSpanProblems(SPAN_MS, servo({ maxMove: 15 }), true)).toEqual([]);
    expect(randomSpanProblems(SPAN_MS, servo({ maxMove: 14 }), true)).toEqual(
      oneProblemNaming('maxMove'),
    );
  });

  it('a null or missing maxMove is valid', () => {
    expect(randomSpanProblems(SPAN_MS, servo({ maxMove: null }), true)).toEqual([]);
    const missing: Partial<RandomMaestroEvent> = servo();
    delete missing.maxMove;
    expect(randomSpanProblems(SPAN_MS, missing as RandomMaestroEvent, true)).toEqual([]);
  });

  it('minMove equal to an odd range is valid; one more is rejected', () => {
    // 19–100 is 81 wide
    expect(
      randomSpanProblems(SPAN_MS, servo({ minPos: 19, minMove: 81, maxMove: null }), true),
    ).toEqual([]);
    expect(
      randomSpanProblems(SPAN_MS, servo({ minPos: 19, minMove: 82, maxMove: null }), true),
    ).toEqual(oneProblemNaming('minMove'));
  });

  it('servo minGapMs 100 valid / 99 rejected', () => {
    expect(randomSpanProblems(SPAN_MS, servo({ minGapMs: 100 }), true)).toEqual([]);
    expect(randomSpanProblems(SPAN_MS, servo({ minGapMs: 99 }), true)).toEqual(
      oneProblemNaming('minGapMs'),
    );
  });

  it('gpio minGapMs 20 valid / 19 rejected', () => {
    expect(randomSpanProblems(SPAN_MS, gpio({ minGapMs: 20 }), false)).toEqual([]);
    expect(randomSpanProblems(SPAN_MS, gpio({ minGapMs: 19 }), false)).toEqual(
      oneProblemNaming('minGapMs'),
    );
  });

  it('spanMs equal to minGapMs is valid; one less is rejected', () => {
    expect(randomSpanProblems(50, gpio(), false)).toEqual([]);
    expect(randomSpanProblems(49, gpio(), false)).toEqual(oneProblemNaming('spanMs'));
  });

  it('maxGapMs equal to minGapMs is valid; below it is rejected', () => {
    expect(randomSpanProblems(SPAN_MS, gpio({ maxGapMs: 50 }), false)).toEqual([]);
    expect(randomSpanProblems(SPAN_MS, gpio({ maxGapMs: 49 }), false)).toEqual(
      oneProblemNaming('maxGapMs'),
    );
  });

  it('minPos equal to maxPos is rejected', () => {
    const problems = randomSpanProblems(
      SPAN_MS,
      servo({ minPos: 50, maxPos: 50, minMove: 0, maxMove: null }),
      true,
    );
    expect(problems).toContainEqual(expect.stringMatching(/minPos.*maxPos/));
  });

  it('a range of 0 refuses every min move, 1 included', () => {
    expect(
      randomSpanProblems(
        SPAN_MS,
        servo({ minPos: 50, maxPos: 50, minMove: 1, maxMove: null }),
        true,
      ),
    ).toEqual([
      expect.stringMatching(/^minPos/),
      expect.stringMatching(/^minMove 1 .*range \(0\)/),
    ]);
  });

  it('a NaN minMove breaks the range rule too, not only the integer rule', () => {
    expect(randomSpanProblems(SPAN_MS, servo({ minMove: NaN }), true)).toContainEqual(
      expect.stringMatching(/^minMove NaN is not between 1 and the range/),
    );
  });

  it('minPos 0 is valid; -1 is rejected', () => {
    expect(randomSpanProblems(SPAN_MS, servo({ minPos: 0, maxPos: 80 }), true)).toEqual([]);
    expect(randomSpanProblems(SPAN_MS, servo({ minPos: -1, maxPos: 79 }), true)).toEqual(
      oneProblemNaming('minPos'),
    );
  });

  it('maxPos 100 is valid; 101 is rejected', () => {
    expect(randomSpanProblems(SPAN_MS, servo({ minPos: 20, maxPos: 100 }), true)).toEqual([]);
    expect(randomSpanProblems(SPAN_MS, servo({ minPos: 21, maxPos: 101 }), true)).toEqual(
      oneProblemNaming('minPos 21 and maxPos 101'),
    );
  });

  // 0 and 0 is unlimited; any real range is 1–255 with min ≤ max (T-032).
  it.each([
    [0, 0],
    [1, 1],
    [20, 60],
    [1, 255],
    [255, 255],
  ])('speed range %i–%i is valid', (minSpeed, maxSpeed) => {
    expect(randomSpanProblems(SPAN_MS, servo({ minSpeed, maxSpeed }), true)).toEqual([]);
  });

  it.each([
    [0, 50],
    [50, 0],
    [60, 20],
    [1, 256],
    [256, 256],
    [-1, 5],
  ])('speed range %i–%i gives the one speed-rule problem', (minSpeed, maxSpeed) => {
    expect(randomSpanProblems(SPAN_MS, servo({ minSpeed, maxSpeed }), true)).toEqual([
      `minSpeed ${minSpeed} and maxSpeed ${maxSpeed} break minSpeed = maxSpeed = 0 or 1 ≤ minSpeed ≤ maxSpeed ≤ 255`,
    ]);
  });

  // A stale browser tab, or a span row inserted by hand in the old shape.
  it('an old-shape payload (speed, acceleration, no minSpeed) is rejected', () => {
    const oldShape = {
      ...omit(servo(), 'minSpeed', 'maxSpeed'),
      speed: 30,
      acceleration: 0,
    } as unknown as RandomMaestroEvent;

    const problems = randomSpanProblems(SPAN_MS, oldShape, true);

    expect(problems).toContain('minSpeed undefined is not an integer');
    expect(problems).toContain('maxSpeed undefined is not an integer');
  });

  // Each value breaks only the integer rule.
  it.each([
    ['maxPos 99.5', { maxPos: 99.5 }],
    ['minMove 15.5', { minMove: 15.5 }],
    ['minSpeed 1.5', { minSpeed: 1.5, maxSpeed: 20 }],
    ['maxSpeed 20.5', { minSpeed: 1, maxSpeed: 20.5 }],
    ['channel 2.5', { channel: 2.5 }],
  ] as const)('a non-integer %s is rejected', (field, overrides) => {
    expect(randomSpanProblems(SPAN_MS, servo(overrides), true)).toEqual(oneProblemNaming(field));
  });

  // The speed rule's message also starts with the field and its value, so
  // the prefix match above can't tell the two apart.
  it.each([
    [{ minSpeed: 1.5, maxSpeed: 20 }, 'minSpeed 1.5 is not an integer'],
    [{ minSpeed: 1, maxSpeed: 20.5 }, 'maxSpeed 20.5 is not an integer'],
  ] as const)('a non-integer speed reports only the integer rule (%o)', (overrides, message) => {
    expect(randomSpanProblems(SPAN_MS, servo(overrides), true)).toEqual([message]);
  });

  it('a non-integer minPos is rejected', () => {
    expect(randomSpanProblems(SPAN_MS, servo({ minPos: 20.5 }), true)).toContainEqual(
      expect.stringContaining('minPos 20.5'),
    );
  });

  it('a non-integer maxMove is rejected', () => {
    expect(randomSpanProblems(SPAN_MS, servo({ maxMove: 30.5 }), true)).toEqual(
      oneProblemNaming('maxMove 30.5'),
    );
  });

  it('a negative maestro channel is rejected', () => {
    expect(randomSpanProblems(SPAN_MS, servo({ channel: 0 }), true)).toEqual([]);
    expect(randomSpanProblems(SPAN_MS, servo({ channel: -1 }), true)).toEqual(
      oneProblemNaming('channel'),
    );
    expect(randomSpanProblems(SPAN_MS, servo({ channel: -1, isServo: false }), false)).toEqual(
      oneProblemNaming('channel'),
    );
  });

  it('a non-integer gap or span length is rejected for gpio spans too', () => {
    expect(randomSpanProblems(SPAN_MS, gpio({ minGapMs: 50.5 }), false)).toEqual(
      oneProblemNaming('minGapMs 50.5'),
    );
    expect(randomSpanProblems(SPAN_MS, gpio({ maxGapMs: 400.5 }), false)).toEqual(
      oneProblemNaming('maxGapMs 400.5'),
    );
    expect(randomSpanProblems(14000.5, gpio(), false)).toEqual(oneProblemNaming('spanMs 14000.5'));
  });

  it('isServo with a payload lacking the maestro fields fails closed', () => {
    const problems = randomSpanProblems(SPAN_MS, gpio(), true);
    expect(problems).toContainEqual(expect.stringMatching(/^channel undefined/));
    expect(problems).toContainEqual(expect.stringMatching(/^minPos undefined/));
  });

  it('digital maestro (isServo false) ignores the servo fields', () => {
    // A digital channel sends its seven servo fields (accel included) as 0, so
    // the payload's values are never checked; the gap floor is 20, not 100.
    const digital = servo({
      isServo: false,
      minGapMs: 20,
      minPos: 500,
      maxPos: 2.5,
      minMove: -3,
      maxMove: 999,
      minSpeed: 300,
      maxSpeed: 0.5,
    });
    expect(randomSpanProblems(SPAN_MS, digital, false)).toEqual([]);
  });
});
