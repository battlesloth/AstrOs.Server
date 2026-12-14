import { describe, it, expect } from 'vitest';
import { ref } from 'vue';
import { useRandomSpanForm } from '../useRandomSpanForm';
import type { NumberInput } from '@/components/modals/scripter/randomSpanFields/types';
import { SpanFieldError, type TimedEvent } from '@/utils/spanRules';
import type { ScriptEvent } from '@/models';
import { ModuleType } from '@/enums/modules/ModuleType';
import { ModuleSubType } from '@/enums/modules/ModuleSubType';

// The dialogs' specs cover the form through the UI. This covers what the UI
// can't reach: a disabled Random radio fires no change, so only a direct call
// can show chooseRandom refusing when the radio would be disabled. It also
// pins the speed range's load, save and hint rules (T-032) at the source.

describe('useRandomSpanForm — switching back to Random', () => {
  it("can't switch back while there's no room, even with the time unchanged", () => {
    const events: TimedEvent[] = [{ id: 'p-27', time: 27, endTime: null }];
    // A ref, as the dialogs' time field is: the form's computeds track it.
    const singleTime = ref<NumberInput>(21);
    const form = useRandomSpanForm({
      kind: 'servo',
      events: () => events,
      eventId: () => 'span-1',
      singleTime: () => singleTime.value,
    });

    expect(form.chooseRandom()).toBe(true);
    form.form.value.start = 27; // on the point at 27 s
    singleTime.value = form.chooseSingle();
    expect(singleTime.value).toBe(27);

    expect(form.randomUnavailable.value).toBe(true);
    expect(form.chooseRandom()).toBe(false);
    expect(form.isRandom.value).toBe(false);
  });
});

describe('useRandomSpanForm — the speed range', () => {
  function servoForm() {
    return useRandomSpanForm({
      kind: 'servo',
      events: () => [],
      eventId: () => 'span-1',
      singleTime: () => 10,
    });
  }

  function servoSpan(payload: Record<string, unknown>): ScriptEvent {
    return {
      id: 'span-1',
      scriptChannel: 'ch-1',
      moduleType: ModuleType.UART,
      moduleSubType: ModuleSubType.MAESTRO,
      time: 10,
      endTime: 20,
      event: {
        channel: 3,
        isServo: true,
        minGapMs: 400,
        maxGapMs: 2000,
        minPos: 20,
        maxPos: 100,
        minMove: 15,
        maxMove: 60,
        ...payload,
      } as unknown as ScriptEvent['event'],
    };
  }

  it('starts a new span at speed 0 and 0', () => {
    const form = servoForm();
    expect(form.chooseRandom()).toBe(true);
    expect(form.form.value.minSpeed).toBe(0);
    expect(form.form.value.maxSpeed).toBe(0);
    expect(form.savedSpan()).toMatchObject({ minSpeed: 0, maxSpeed: 0 });
  });

  // Stray old keys beside the range (a hand edit) are dropped, not saved.
  it('loads a speed range and saves it back unchanged, without speed or acceleration', () => {
    const form = servoForm();
    form.loadSpan(servoSpan({ minSpeed: 20, maxSpeed: 60, speed: 30, acceleration: 5 }));
    expect(form.form.value.minSpeed).toBe(20);
    expect(form.form.value.maxSpeed).toBe(60);

    expect(form.savedSpan()).toEqual({
      time: 10,
      endTime: 20,
      minGapMs: 400,
      maxGapMs: 2000,
      minPos: 20,
      maxPos: 100,
      minMove: 15,
      maxMove: 60,
      minSpeed: 20,
      maxSpeed: 60,
    });
  });

  it('opens an old-shape span with blank speeds and the speed error, without throwing', () => {
    const form = servoForm();
    expect(() => form.loadSpan(servoSpan({ speed: 30, acceleration: 0 }))).not.toThrow();
    expect(form.form.value.minSpeed).toBe('');
    expect(form.form.value.maxSpeed).toBe('');
    expect(form.errors.value).toEqual([SpanFieldError.SpeedRangeInvalid]);
    expect(form.savedSpan()).toBeNull();
  });

  it.each<[string, number, number, boolean]>([
    ['off for speed 0 and 0', 0, 0, false],
    ['on for speed 20 and 60', 20, 60, true],
  ])('shows the slow note %s', (_case, minSpeed, maxSpeed, slow) => {
    const form = servoForm();
    form.loadSpan(servoSpan({ minSpeed, maxSpeed }));
    expect(form.hint.value?.slow).toBe(slow);
  });
});
