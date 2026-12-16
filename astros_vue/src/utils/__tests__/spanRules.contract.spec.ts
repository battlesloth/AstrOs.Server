// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SpanFieldError, validateSpan, type SpanFields } from '@/utils/spanRules';

// validateSpan copies the limits of the server's converter (randomSpanProblems,
// astros_api/src/scripting/random_span_validation.ts): the gap floors and the
// speed maximum (MAX_MOTION). If they drift, the dialog could accept a span the
// upload refuses. The API can't be imported here, so the constants are read
// from its source; the comparisons themselves are pinned by spanRules.spec.ts.
function apiConstant(name: string): number {
  const source = readFileSync(
    fileURLToPath(
      new URL('../../../../astros_api/src/scripting/random_span_validation.ts', import.meta.url),
    ),
    'utf8',
  );
  const match = source.match(new RegExp(`const ${name} = (\\d+);`));
  if (!match) throw new Error(`${name} not found in the API's random_span_validation.ts`);
  return Number(match[1]);
}

const GPIO: SpanFields = { start: 10, end: 15, minGapS: 0.05, maxGapS: 2 };
const SERVO: SpanFields = {
  ...GPIO,
  minGapS: 0.4,
  minPos: 0,
  maxPos: 100,
  minMove: 10,
  maxMove: null,
  minSpeed: 0,
  maxSpeed: 0,
};

describe('validateSpan, against the server converter', () => {
  it("refuses a GPIO min gap below the API's MIN_GAP_MS, and accepts one at it", () => {
    const floorS = apiConstant('MIN_GAP_MS') / 1000;
    expect(validateSpan({ ...GPIO, minGapS: floorS }, 'gpio', [])).toEqual([]);
    expect(validateSpan({ ...GPIO, minGapS: floorS - 0.001 }, 'gpio', [])).toEqual([
      SpanFieldError.MinGapBelowFloor,
    ]);
  });

  it("refuses a servo min gap below the API's MIN_SERVO_GAP_MS, and accepts one at it", () => {
    const floorS = apiConstant('MIN_SERVO_GAP_MS') / 1000;
    expect(validateSpan({ ...SERVO, minGapS: floorS }, 'servo', [])).toEqual([]);
    expect(validateSpan({ ...SERVO, minGapS: floorS - 0.001 }, 'servo', [])).toEqual([
      SpanFieldError.MinGapBelowFloor,
    ]);
  });

  it("refuses a max speed past the API's MAX_MOTION, and accepts one at it", () => {
    const max = apiConstant('MAX_MOTION');
    expect(validateSpan({ ...SERVO, minSpeed: 1, maxSpeed: max }, 'servo', [])).toEqual([]);
    expect(validateSpan({ ...SERVO, minSpeed: 1, maxSpeed: max + 1 }, 'servo', [])).toEqual([
      SpanFieldError.SpeedRangeInvalid,
    ]);
  });
});
