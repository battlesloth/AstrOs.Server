import { describe, it, expect, afterEach } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createI18n } from 'vue-i18n';
import enUS from '@/locales/enUS.json';
import AstrosServoEventModal from '../AstrosServoEventModal.vue';
import { ModalMode, ModuleSubType, ModuleType } from '@/enums';
import type { RandomMaestroEvent, ScriptEvent } from '@/models';
import type { TimedEvent } from '@/utils/spanRules';

const servoText = enUS.modals.servo_event;

function createTestI18n() {
  return createI18n({
    legacy: false,
    locale: 'enUS',
    fallbackLocale: 'enUS',
    messages: { enUS },
  });
}

function servoPoint(time = 12, id = 'evt-1'): ScriptEvent {
  return {
    id,
    scriptChannel: 'ch-1',
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    time,
    endTime: null,
    event: { channel: 3, isServo: true, position: 40, speed: 5, acceleration: 2 },
  };
}

function servoSpan(
  time: number,
  endTime: number,
  overrides: Partial<RandomMaestroEvent> = {},
  id = 'span-1',
): ScriptEvent {
  return {
    id,
    scriptChannel: 'ch-1',
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    time,
    endTime,
    event: {
      channel: 3,
      isServo: true,
      minGapMs: 250,
      maxGapMs: 1500,
      minPos: 20,
      maxPos: 80,
      minMove: 5,
      maxMove: null,
      minSpeed: 10,
      maxSpeed: 20,
      ...overrides,
    },
  };
}

function span(id: string, time: number, endTime: number): TimedEvent {
  return { id, time, endTime };
}

function point(id: string, time: number): TimedEvent {
  return { id, time, endTime: null };
}

let wrapper: VueWrapper | null = null;

function mountServo(
  scriptEvent: ScriptEvent,
  options: { mode?: ModalMode; channelEvents?: TimedEvent[] } = {},
) {
  wrapper = mount(AstrosServoEventModal, {
    attachTo: document.body,
    props: {
      scriptEvent,
      mode: options.mode ?? ModalMode.ADD,
      channelEvents: options.channelEvents ?? [],
    },
    global: { plugins: [createTestI18n()] },
  });
  return wrapper;
}

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

function value(w: VueWrapper, selector: string): string {
  return (w.find(selector).element as HTMLInputElement).value;
}

function codes(w: VueWrapper, containerId: string): string[] {
  return w.findAll(`#${containerId} [role="alert"]`).map((e) => e.attributes('data-code')!);
}

function allCodes(w: VueWrapper): string[] {
  return w.findAll('[role="alert"][data-code]').map((e) => e.attributes('data-code')!);
}

function saveButton(w: VueWrapper) {
  return w.find('[data-testid="save-button"]');
}

async function chooseRandom(w: VueWrapper) {
  await w.find('#servo-event-mode-random').setValue(true);
}

async function chooseSingle(w: VueWrapper) {
  await w.find('#servo-event-mode-single').setValue(true);
}

describe('AstrosServoEventModal — the Single / Random switch', () => {
  it('opens a point event in Single mode', () => {
    const w = mountServo(servoPoint());
    expect((w.find('#servo-event-mode-single').element as HTMLInputElement).checked).toBe(true);
    expect(w.find('#time').exists()).toBe(true);
    expect(w.find('#span-start').exists()).toBe(false);
  });

  it('labels the switch as a radio group with a label for each option', () => {
    const w = mountServo(servoPoint());
    expect(w.find('fieldset legend').text()).toBe(servoText.mode_label);
    expect(w.find('label[for="servo-event-mode-single"]').text()).toBe(servoText.mode_single);
    expect(w.find('label[for="servo-event-mode-random"]').text()).toBe(servoText.mode_random);
  });

  it('opens an existing span in Random mode with its stored values', () => {
    const w = mountServo(servoSpan(10, 14), { mode: ModalMode.EDIT });
    expect((w.find('#servo-event-mode-random').element as HTMLInputElement).checked).toBe(true);
    expect(value(w, '#span-start')).toBe('10');
    expect(value(w, '#span-end')).toBe('14');
    expect(value(w, '#span-min-gap')).toBe('0.25');
    expect(value(w, '#span-max-gap')).toBe('1.5');
    expect(value(w, '#span-min-pos')).toBe('20');
    expect(value(w, '#span-max-pos')).toBe('80');
    expect(value(w, '#span-min-move')).toBe('5');
    expect(value(w, '#span-max-move')).toBe('');
    expect(value(w, '#span-min-speed')).toBe('10');
    expect(value(w, '#span-max-speed')).toBe('20');
    expect(w.find('#span-acceleration').exists()).toBe(false);
  });

  it('switching to Random fills the defaults, starting at the Single time', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    expect(value(w, '#span-start')).toBe('12');
    expect(value(w, '#span-end')).toBe('17');
    expect(value(w, '#span-min-gap')).toBe('0.1');
    expect(value(w, '#span-max-gap')).toBe('1');
    expect(value(w, '#span-min-pos')).toBe('0');
    expect(value(w, '#span-max-pos')).toBe('100');
    expect(value(w, '#span-min-move')).toBe('10');
    expect(value(w, '#span-max-move')).toBe('');
    expect(value(w, '#span-min-speed')).toBe('0');
    expect(value(w, '#span-max-speed')).toBe('0');
    expect(allCodes(w)).toEqual([]);
  });

  it('takes the start from a time typed in Single mode', async () => {
    const w = mountServo(servoPoint(12));
    await w.find('#time').setValue('30');
    await chooseRandom(w);
    expect(value(w, '#span-start')).toBe('30');
    expect(value(w, '#span-end')).toBe('35');
  });

  it("cuts the default end at the channel's next event", async () => {
    const w = mountServo(servoPoint(12), { channelEvents: [point('p', 14.5)] });
    await chooseRandom(w);
    expect(value(w, '#span-end')).toBe('14.5');
    expect(value(w, '#span-max-gap')).toBe('1');
  });

  it('cuts the default max gap to a span shorter than 1 s, so Random opens without an error', async () => {
    const w = mountServo(servoPoint(12), { channelEvents: [point('p', 12.3)] });
    await chooseRandom(w);
    expect(value(w, '#span-end')).toBe('12.3');
    expect(value(w, '#span-max-gap')).toBe('0.3');
    expect(allCodes(w)).toEqual([]);
    expect(saveButton(w).attributes('disabled')).toBeUndefined();
  });

  it('cuts the default max gap to the length as stored when the start is off the grid', async () => {
    // 12.06 is stored as 12.1, so the span is 0.1 s, not 0.14 s.
    const w = mountServo(servoPoint(12.06), { channelEvents: [point('p', 12.2)] });
    await chooseRandom(w);
    expect(value(w, '#span-start')).toBe('12.1');
    expect(value(w, '#span-end')).toBe('12.2');
    expect(value(w, '#span-max-gap')).toBe('0.1');
    expect(allCodes(w)).toEqual([]);
  });

  it('switches an existing point to Random, though it sits on its own start', async () => {
    const w = mountServo(servoPoint(12, 'evt-1'), {
      mode: ModalMode.EDIT,
      channelEvents: [point('evt-1', 12), point('p', 20)],
    });
    expect(w.find('#servo-event-mode-random').attributes('disabled')).toBeUndefined();
    await chooseRandom(w);
    expect(value(w, '#span-end')).toBe('17');
  });

  it('opens an existing span with itself on the channel, without an overlap error', () => {
    const w = mountServo(servoSpan(10, 14), {
      mode: ModalMode.EDIT,
      channelEvents: [span('span-1', 10, 14)],
    });
    expect(allCodes(w)).toEqual([]);
    expect(saveButton(w).attributes('disabled')).toBeUndefined();
  });

  // The switch shows no message of its own (Jeff, 2026-12-03): inside a span,
  // Single mode's overlap error under Event Time is the one explanation.
  function expectNoSwitchMessage(w: VueWrapper) {
    const modeSwitch = w.find('.astros-event-mode-switch');
    expect(modeSwitch.exists()).toBe(true);
    // Its whole text is the legend and the two labels, so no message hides in
    // any element.
    expect(modeSwitch.text()).toBe(
      `${servoText.mode_label}${servoText.mode_single}${servoText.mode_random}`,
    );
    expect(w.find('#servo-event-mode-single').attributes('aria-describedby')).toBeUndefined();
    expect(w.find('#servo-event-mode-random').attributes('aria-describedby')).toBeUndefined();
  }

  it('disables Random with no message under the switch when there is no room', () => {
    const w = mountServo(servoPoint(12), { channelEvents: [span('s', 10, 15)] });
    expect(w.find('#servo-event-mode-random').attributes('disabled')).toBeDefined();
    expectNoSwitchMessage(w);
    expect(w.find('#time-error').text()).toBe(servoText.span_errors.overlaps_event);
  });

  it('counts an emptied time as no room', async () => {
    const w = mountServo(servoPoint(12));
    await w.find('#time').setValue('');
    expect(w.find('#servo-event-mode-random').attributes('disabled')).toBeDefined();
    expectNoSwitchMessage(w);
  });

  it('enables Random when there is room', () => {
    const w = mountServo(servoPoint(12), { channelEvents: [span('s', 10, 11)] });
    expect(w.find('#servo-event-mode-random').attributes('disabled')).toBeUndefined();
    expectNoSwitchMessage(w);
  });

  it('Random → Single keeps the start and saves a point: no endTime, no random values', async () => {
    const scriptEvent = servoSpan(10, 14);
    const w = mountServo(scriptEvent, { mode: ModalMode.EDIT });
    await chooseSingle(w);
    expect(value(w, '#time')).toBe('10');
    expect(w.find('#span-start').exists()).toBe(false);

    await saveButton(w).trigger('click');

    expect(scriptEvent.time).toBe(10);
    expect(scriptEvent.endTime).toBeNull();
    expect(scriptEvent.event).toEqual({
      channel: -1,
      isServo: true,
      position: 0,
      speed: 0,
      acceleration: 0,
    });
    expect(w.emitted('save')).toEqual([[10]]);
  });

  it('Random → Single brings an edited start back to the time field', async () => {
    const scriptEvent = servoPoint(12);
    const w = mountServo(scriptEvent);
    await chooseRandom(w);
    await w.find('#span-start').setValue('14');
    await chooseSingle(w);
    expect(value(w, '#time')).toBe('14');

    await saveButton(w).trigger('click');
    expect(scriptEvent.time).toBe(14);
  });

  it('clears the time error on switching modes', async () => {
    const w = mountServo(servoPoint(12));
    await w.find('#time').setValue('700');
    await saveButton(w).trigger('click');
    expect(w.text()).toContain('Event time cannot be larger than 600 seconds');

    await w.find('#time').setValue('12');
    await chooseRandom(w);
    expect(w.text()).not.toContain('Event time cannot be larger');
  });

  it('opens a span with no payload in Random, with errors instead of failing', () => {
    const scriptEvent: ScriptEvent = { ...servoSpan(10, 15), event: null as never };
    const w = mountServo(scriptEvent, { mode: ModalMode.EDIT });
    expect(value(w, '#span-start')).toBe('10');
    expect(allCodes(w)).toContain('MIN_GAP_BELOW_FLOOR');
    expect(saveButton(w).attributes('disabled')).toBeDefined();
  });

  it('switching back to Random with the time unchanged restores it as it was', async () => {
    const scriptEvent = servoSpan(21, 25, { maxMove: 40, maxSpeed: 30 });
    const w = mountServo(scriptEvent, { mode: ModalMode.EDIT });
    await w.find('#span-min-move').setValue('7');
    await chooseSingle(w);
    await chooseRandom(w);
    expect(value(w, '#span-start')).toBe('21');
    expect(value(w, '#span-end')).toBe('25');
    expect(value(w, '#span-min-move')).toBe('7');
    expect(value(w, '#span-max-move')).toBe('40');
    expect(value(w, '#span-max-speed')).toBe('30');

    await saveButton(w).trigger('click');
    expect(scriptEvent.endTime).toBe(25);
    expect(scriptEvent.event).toMatchObject({ minMove: 7, maxMove: 40, maxSpeed: 30 });
  });

  it('switching back to Random restores it when the time was changed and typed back', async () => {
    const w = mountServo(servoSpan(21, 25, { maxMove: 40, maxSpeed: 30 }), {
      mode: ModalMode.EDIT,
    });
    await chooseSingle(w);
    await w.find('#time').setValue('22');
    await w.find('#time').setValue('21');
    await chooseRandom(w);
    expect(value(w, '#span-end')).toBe('25');
    expect(value(w, '#span-max-move')).toBe('40');
  });

  it('switching back to Random after changing the time gives the defaults from the new time', async () => {
    const w = mountServo(servoSpan(21, 25, { maxMove: 40, maxSpeed: 30 }), {
      mode: ModalMode.EDIT,
    });
    await chooseSingle(w);
    await w.find('#time').setValue('22');
    await chooseRandom(w);
    expect(value(w, '#span-start')).toBe('22');
    expect(value(w, '#span-end')).toBe('27');
    expect(value(w, '#span-min-gap')).toBe('0.1');
    expect(value(w, '#span-max-move')).toBe('');
    expect(value(w, '#span-max-speed')).toBe('0');
  });

  it('keeps the Single fields across a round trip to Random', async () => {
    const w = mountServo(servoPoint(12));
    await w.find('#position').setValue('55');
    await chooseRandom(w);
    await chooseSingle(w);
    expect(value(w, '#position')).toBe('55');
  });

  it('moves focus to Start on switching to Random, and to the time field on switching back', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    await nextTick();
    expect(document.activeElement).toBe(w.find('#span-start').element);

    await chooseSingle(w);
    await nextTick();
    expect(document.activeElement).toBe(w.find('#time').element);
  });

  it('has no switch and no overlap check in TEST mode', () => {
    const w = mountServo(servoPoint(0), {
      mode: ModalMode.TEST,
      channelEvents: [span('s', 0, 5)],
    });
    expect(w.find('#servo-event-mode-single').exists()).toBe(false);
    expect(saveButton(w).attributes('disabled')).toBeUndefined();
  });
});

describe("AstrosServoEventModal — Single mode's overlap check", () => {
  it("refuses a time on a span's start, with the OVERLAPS_EVENT message", () => {
    const w = mountServo(servoPoint(10), { channelEvents: [span('s', 10, 15)] });
    const error = w.find('#time-error');
    expect(error.attributes('role')).toBe('alert');
    expect(error.text()).toBe(servoText.span_errors.overlaps_event);
    expect(w.find('#time').attributes('aria-invalid')).toBe('true');
    expect(w.find('#time').attributes('aria-describedby')).toBe('time-error');
    expect(saveButton(w).attributes('disabled')).toBeDefined();
  });

  it('refuses a time inside a span', () => {
    const w = mountServo(servoPoint(12), { channelEvents: [span('s', 10, 15)] });
    expect(w.find('#time-error').exists()).toBe(true);
    expect(saveButton(w).attributes('disabled')).toBeDefined();
  });

  it("allows a time on a span's end", () => {
    const w = mountServo(servoPoint(15), { channelEvents: [span('s', 10, 15)] });
    expect(w.find('#time-error').exists()).toBe(false);
    expect(saveButton(w).attributes('disabled')).toBeUndefined();
  });

  it('checks a typed time', async () => {
    const w = mountServo(servoPoint(5), { channelEvents: [span('s', 10, 15)] });
    expect(w.find('#time-error').exists()).toBe(false);
    await w.find('#time').setValue('11');
    expect(w.find('#time-error').exists()).toBe(true);
  });

  it('judges an emptied time as the 0 s Save writes', async () => {
    const w = mountServo(servoPoint(12), { channelEvents: [span('s', 0, 5)] });
    await w.find('#time').setValue('');
    expect(w.find('#time-error').exists()).toBe(true);
    expect(saveButton(w).attributes('disabled')).toBeDefined();
  });

  it('saves an emptied time as 0 s when nothing is there, as before', async () => {
    const scriptEvent = servoPoint(20);
    const w = mountServo(scriptEvent, { channelEvents: [span('s', 10, 15)] });
    await w.find('#time').setValue('');
    await saveButton(w).trigger('click');
    expect(scriptEvent.time).toBe(0);
  });

  it('refuses a start emptied in Random once it is back in Single', async () => {
    const w = mountServo(servoPoint(12), { channelEvents: [span('s', 0, 5)] });
    await chooseRandom(w);
    await w.find('#span-start').setValue('');
    await chooseSingle(w);
    expect(w.find('#time-error').exists()).toBe(true);
    expect(saveButton(w).attributes('disabled')).toBeDefined();
  });

  it('refuses a typed time past 600 s before snapping it, as before', async () => {
    const scriptEvent = servoPoint(20);
    const w = mountServo(scriptEvent);
    await w.find('#time').setValue('600.04');
    await saveButton(w).trigger('click');
    expect(w.text()).toContain('Event time cannot be larger than 600 seconds');
    expect(scriptEvent.time).toBe(20);
    expect(w.emitted('save')).toBeUndefined();
  });

  it('saves a typed time on the 0.1 s grid, as the check judges it', async () => {
    const scriptEvent = servoPoint(20);
    const w = mountServo(scriptEvent, { channelEvents: [span('s', 5, 10)] });
    await w.find('#time').setValue('9.96');
    expect(w.find('#time-error').exists()).toBe(false);
    await saveButton(w).trigger('click');
    expect(scriptEvent.time).toBe(10);
  });

  it('behaves as before on a channel with only points, even one at the same time', async () => {
    const scriptEvent = servoPoint(12);
    const w = mountServo(scriptEvent, { channelEvents: [point('p', 12)] });
    expect(w.find('#time-error').exists()).toBe(false);
    await saveButton(w).trigger('click');
    expect(scriptEvent.event).toEqual({
      channel: -1,
      isServo: true,
      position: 40,
      speed: 5,
      acceleration: 2,
    });
    expect(w.emitted('save')).toEqual([[12]]);
  });

  it('ignores the edited span itself after switching it to Single', async () => {
    const scriptEvent = servoSpan(10, 15);
    const w = mountServo(scriptEvent, {
      mode: ModalMode.EDIT,
      channelEvents: [span('span-1', 10, 15)],
    });
    await chooseSingle(w);
    expect(w.find('#time-error').exists()).toBe(false);
  });
});

describe('AstrosServoEventModal — Random validation', () => {
  // One row per code: the input(s) to change from the defaults (start 12,
  // end 17), and the container its error appears in.
  const cases: Array<{ code: string; set: Record<string, string>; container: string }> = [
    { code: 'START_OUT_OF_RANGE', set: { '#span-start': '-1' }, container: 'span-start-errors' },
    { code: 'END_NOT_AFTER_START', set: { '#span-end': '12' }, container: 'span-end-errors' },
    { code: 'END_OUT_OF_RANGE', set: { '#span-end': '601' }, container: 'span-end-errors' },
    {
      code: 'SPAN_SHORTER_THAN_MIN_GAP',
      set: { '#span-min-gap': '0.5', '#span-max-gap': '0.5', '#span-end': '12.3' },
      container: 'span-min-gap-errors',
    },
    {
      code: 'MIN_GAP_BELOW_FLOOR',
      set: { '#span-min-gap': '0.09' },
      container: 'span-min-gap-errors',
    },
    {
      code: 'MAX_GAP_BELOW_MIN_GAP',
      set: { '#span-max-gap': '0.05' },
      container: 'span-max-gap-errors',
    },
    {
      code: 'MAX_GAP_LONGER_THAN_SPAN',
      set: { '#span-max-gap': '5.1' },
      container: 'span-max-gap-errors',
    },
    {
      code: 'POSITION_RANGE_INVALID',
      set: { '#span-min-pos': '80', '#span-max-pos': '20' },
      container: 'span-position-errors',
    },
    {
      code: 'MIN_MOVE_INVALID',
      // past the 60-point range, though below the inputs' 100
      set: { '#span-min-pos': '20', '#span-max-pos': '80', '#span-min-move': '61' },
      container: 'span-min-move-errors',
    },
    { code: 'MAX_MOVE_INVALID', set: { '#span-max-move': '5' }, container: 'span-max-move-errors' },
    {
      code: 'SPEED_RANGE_INVALID',
      set: { '#span-min-speed': '60', '#span-max-speed': '20' },
      container: 'span-speed-errors',
    },
    { code: 'OVERLAPS_EVENT', set: { '#span-end': '15' }, container: 'span-times-errors' },
  ];

  it.each(cases)(
    'shows $code under its field or row and disables Save',
    async ({ code, set, container }) => {
      const channelEvents = code === 'OVERLAPS_EVENT' ? [point('p', 14)] : [];
      const w = mountServo(servoPoint(12), { channelEvents });
      await chooseRandom(w);
      for (const [selector, text] of Object.entries(set)) {
        await w.find(selector).setValue(text);
      }

      expect(codes(w, container)).toContain(code);
      expect(saveButton(w).attributes('disabled')).toBeDefined();
      const message = w.find(`#${container} [data-code="${code}"]`);
      expect(message.text()).not.toBe('');
      expect(message.text()).not.toContain('modals.');
    },
  );

  it("points the input's aria-describedby at its error and marks it invalid", async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    await w.find('#span-max-gap').setValue('5.1');

    const input = w.find('#span-max-gap');
    const error = w.find('#span-max-gap-errors [data-code="MAX_GAP_LONGER_THAN_SPAN"]');
    expect(input.attributes('aria-invalid')).toBe('true');
    expect(input.attributes('aria-describedby')?.split(' ')).toContain(error.attributes('id'));
    expect(error.text()).toBe(servoText.span_errors.max_gap_longer_than_span);
  });

  it('points both times at an overlap error', async () => {
    const w = mountServo(servoPoint(12), { channelEvents: [point('p', 14)] });
    await chooseRandom(w);
    await w.find('#span-end').setValue('15');
    const errorId = w.find('#span-times-errors [data-code="OVERLAPS_EVENT"]').attributes('id');
    expect(w.find('#span-start').attributes('aria-describedby')?.split(' ')).toContain(errorId);
    expect(w.find('#span-end').attributes('aria-describedby')?.split(' ')).toContain(errorId);
  });

  it("names the servo floor in the min gap's error", async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    await w.find('#span-min-gap').setValue('0.09');
    expect(w.find('#span-min-gap-errors [data-code="MIN_GAP_BELOW_FLOOR"]').text()).toContain(
      '0.1',
    );
  });

  it('reads an emptied max move as blank, not an error', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    await w.find('#span-max-move').setValue('20');
    await w.find('#span-max-move').setValue('');
    expect(allCodes(w)).toEqual([]);
  });

  it('reads an emptied required field as an error', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    await w.find('#span-min-move').setValue('');
    expect(codes(w, 'span-min-move-errors')).toEqual(['MIN_MOVE_INVALID']);
  });

  it('shows no input as invalid while the form is valid', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    expect(w.findAll('[aria-invalid="true"]')).toHaveLength(0);
  });
});

describe('AstrosServoEventModal — the hint line', () => {
  function hint(w: VueWrapper) {
    return w.find('[data-testid="span-hint"]');
  }

  it('counts the moves from the span length and the gap range', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    // 5 s: ceil(5 / 1) = 5 to ceil(5 / 0.1) = 50.
    expect(hint(w).text()).toBe('About 5–50 moves over 5 s.');
  });

  it('reads as one number when both counts are equal', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    await w.find('#span-min-gap').setValue('1');
    expect(hint(w).text()).toBe('About 5 moves over 5 s.');
  });

  it('uses the length as stored, on the 0.1 s grid', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    // Stored as 12.0 and 17.1: 5.1 s, so ceil(5.1 / 1) = 6 to ceil(5.1 / 0.1) = 51.
    await w.find('#span-start').setValue('12.04');
    await w.find('#span-end').setValue('17.06');
    expect(hint(w).text()).toBe('About 6–51 moves over 5.1 s.');
  });

  it('adds the slow note for a speed range', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    await w.find('#span-min-speed').setValue('10');
    await w.find('#span-max-speed').setValue('20');
    expect(hint(w).text()).toBe('About 5–50 moves over 5 s. Fewer if the servo is slow.');
  });

  // Each alone breaks the speed rule, which leaves the hint up.
  it.each([
    ['the min speed', '#span-min-speed'],
    ['the max speed', '#span-max-speed'],
  ])('adds the slow note when only %s is non-zero', async (_name, selector) => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    await w.find(selector).setValue('10');
    expect(hint(w).text()).toContain('Fewer if the servo is slow.');
  });

  it('is hidden while a gap error stands', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    await w.find('#span-min-gap').setValue('');
    expect(hint(w).exists()).toBe(false);
  });

  it('is hidden while a time error stands', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    await w.find('#span-end').setValue('11');
    expect(hint(w).exists()).toBe(false);
  });

  it('stays while only a servo field is wrong', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    await w.find('#span-min-move').setValue('0');
    expect(hint(w).exists()).toBe(true);
  });

  // Without the gate, spanHintRange gets a NaN length or gap ("About NaN–NaN"),
  // a 0 ms gap ("About Infinity–…"), or counts for a span that can't be saved.
  it.each([
    ['an emptied start', '#span-start', ''],
    ['an emptied end', '#span-end', ''],
    ['an end past 600 s', '#span-end', '601'],
    ['a max gap of 0', '#span-max-gap', '0'],
    ['an emptied max gap', '#span-max-gap', ''],
    ['a max gap longer than the span', '#span-max-gap', '5.1'],
  ])('is hidden for %s', async (_name, selector, input) => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    await w.find(selector).setValue(input);
    expect(hint(w).exists()).toBe(false);
  });

  it.each([
    ['a position range error', '#span-min-pos', '100'],
    ['a max move error', '#span-max-move', '5'],
    ['a speed error', '#span-max-speed', '256'],
  ])('stays for %s, which the count does not use', async (_name, selector, input) => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    await w.find(selector).setValue(input);
    expect(allCodes(w)).toHaveLength(1);
    expect(hint(w).exists()).toBe(true);
  });

  it('stays for an overlap, which the count does not use', async () => {
    const w = mountServo(servoPoint(12), { channelEvents: [point('p', 14)] });
    await chooseRandom(w);
    await w.find('#span-end').setValue('15');
    expect(allCodes(w)).toEqual(['OVERLAPS_EVENT']);
    expect(hint(w).exists()).toBe(true);
  });

  it('reads in the singular for one move', async () => {
    // The point at 13 s cuts the default span to 1 s: one move at a 1 s gap.
    const w = mountServo(servoPoint(12), { channelEvents: [point('p', 13)] });
    await chooseRandom(w);
    await w.find('#span-min-gap').setValue('1');
    expect(hint(w).text()).toBe('About 1 move over 1 s.');
  });
});

describe('AstrosServoEventModal — stored values and Close', () => {
  function closeButton(w: VueWrapper) {
    return w.findAll('button').find((b) => b.text() === enUS.close)!;
  }

  it('saves an unchanged span with the payload it was loaded with, max move included', async () => {
    const scriptEvent = servoSpan(10, 14, { maxMove: 30 });
    const w = mountServo(scriptEvent, { mode: ModalMode.EDIT });
    expect(value(w, '#span-max-move')).toBe('30');

    await saveButton(w).trigger('click');

    expect(scriptEvent.time).toBe(10);
    expect(scriptEvent.endTime).toBe(14);
    expect(scriptEvent.event).toEqual({
      channel: -1,
      isServo: true,
      minGapMs: 250,
      maxGapMs: 1500,
      minPos: 20,
      maxPos: 80,
      minMove: 5,
      maxMove: 30,
      minSpeed: 10,
      maxSpeed: 20,
    });
  });

  it('opens a span missing servo fields with errors, not with zeros that would save', () => {
    const scriptEvent = servoSpan(10, 14);
    const payload = scriptEvent.event as Partial<RandomMaestroEvent>;
    delete payload.minPos;
    delete payload.minSpeed;
    delete payload.maxSpeed;

    const w = mountServo(scriptEvent, { mode: ModalMode.EDIT });

    expect(value(w, '#span-min-pos')).toBe('');
    expect(value(w, '#span-min-speed')).toBe('');
    expect(value(w, '#span-max-speed')).toBe('');
    expect(allCodes(w)).toEqual(
      expect.arrayContaining(['POSITION_RANGE_INVALID', 'SPEED_RANGE_INVALID']),
    );
    expect(saveButton(w).attributes('disabled')).toBeDefined();
  });

  // A tab opened before the upgrade, or a row planted by hand in the old shape.
  it('opens a span in the shape before T-032 with blank speeds and the speed error', () => {
    const scriptEvent = servoSpan(10, 14);
    const payload = scriptEvent.event as unknown as Record<string, unknown>;
    delete payload.minSpeed;
    delete payload.maxSpeed;
    payload.speed = 30;
    payload.acceleration = 0;

    const w = mountServo(scriptEvent, { mode: ModalMode.EDIT });

    expect(value(w, '#span-min-speed')).toBe('');
    expect(value(w, '#span-max-speed')).toBe('');
    expect(allCodes(w)).toEqual(['SPEED_RANGE_INVALID']);
    expect(saveButton(w).attributes('disabled')).toBeDefined();
  });

  it('opens a span with no max move key as no maximum, and saves null', async () => {
    const scriptEvent = servoSpan(10, 14);
    delete (scriptEvent.event as Partial<RandomMaestroEvent>).maxMove;
    const w = mountServo(scriptEvent, { mode: ModalMode.EDIT });
    expect(value(w, '#span-max-move')).toBe('');
    expect(allCodes(w)).toEqual([]);

    await saveButton(w).trigger('click');
    expect((scriptEvent.event as RandomMaestroEvent).maxMove).toBeNull();
  });

  it('opens a stored max move that is not a number with its error', () => {
    const scriptEvent = servoSpan(10, 14, { maxMove: 'abc' as never });
    const w = mountServo(scriptEvent, { mode: ModalMode.EDIT });
    expect(codes(w, 'span-max-move-errors')).toEqual(['MAX_MOVE_INVALID']);
    expect(saveButton(w).attributes('disabled')).toBeDefined();
  });

  it('Close in edit mode leaves the edited span as it was', async () => {
    const scriptEvent = servoSpan(10, 14);
    const before = JSON.parse(JSON.stringify(scriptEvent));
    const w = mountServo(scriptEvent, { mode: ModalMode.EDIT });
    await w.find('#span-end').setValue('13');
    await w.find('#span-max-move').setValue('20');

    await closeButton(w).trigger('click');

    expect(scriptEvent).toEqual(before);
    expect(w.emitted('close')).toHaveLength(1);
    expect(w.emitted('save')).toBeUndefined();
  });
});

describe('AstrosServoEventModal — labels, copy and steps', () => {
  it('gives every Random input a label with text, and renders no raw key', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    const inputs = w.findAll('input:not([type="radio"])');
    expect(inputs).toHaveLength(10);
    for (const input of inputs) {
      const label = w.find(`label[for="${input.attributes('id')}"]`);
      expect(label.exists(), input.attributes('id')).toBe(true);
      expect(label.text(), input.attributes('id')).not.toBe('');
    }
    expect(w.text()).not.toMatch(/modals\.|span_errors/);
  });

  it('steps the times by 0.1 s and the gaps by 0.01 s', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    expect(w.find('#span-start').attributes('step')).toBe('0.1');
    expect(w.find('#span-end').attributes('step')).toBe('0.1');
    expect(w.find('#span-min-gap').attributes('step')).toBe('0.01');
    expect(w.find('#span-max-gap').attributes('step')).toBe('0.01');
  });

  it('labels the speed inputs Min then Max', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    expect(w.find('label[for="span-min-speed"]').text()).toBe(servoText.min);
    expect(w.find('label[for="span-max-speed"]').text()).toBe(servoText.max);
  });

  it('names the speed row and its error with their own copy', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    const legend = w.find('#span-min-speed').element.closest('fieldset')?.querySelector('legend');
    expect(legend?.textContent?.trim()).toBe(servoText.speed_legend);
    await w.find('#span-min-speed').setValue('60');
    await w.find('#span-max-speed').setValue('20');
    expect(w.find('#span-speed-errors [data-code="SPEED_RANGE_INVALID"]').text()).toBe(
      servoText.span_errors.speed_range_invalid,
    );
  });

  it('limits both speed inputs to whole numbers from 0 to 255', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    for (const id of ['#span-min-speed', '#span-max-speed']) {
      const input = w.find(id);
      expect(input.attributes('step'), id).toBe('1');
      expect(input.attributes('min'), id).toBe('0');
      expect(input.attributes('max'), id).toBe('255');
    }
  });

  it('names the 600 s timeline end in the range messages', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    await w.find('#span-end').setValue('601');
    expect(w.find('[data-code="END_OUT_OF_RANGE"]').text()).toBe(
      'End must be from 0 to 600 seconds.',
    );
  });

  it('marks both inputs of a row invalid for a code about the row', async () => {
    const w = mountServo(servoPoint(12));
    await chooseRandom(w);
    await w.find('#span-min-pos').setValue('80');
    await w.find('#span-max-pos').setValue('20');
    expect(w.find('#span-min-pos').attributes('aria-invalid')).toBe('true');
    expect(w.find('#span-max-pos').attributes('aria-invalid')).toBe('true');
  });

  it('shows a row code once, under the row', async () => {
    const w = mountServo(servoPoint(12), { channelEvents: [point('p', 14)] });
    await chooseRandom(w);
    await w.find('#span-end').setValue('15');
    expect(w.findAll('[data-code="OVERLAPS_EVENT"]')).toHaveLength(1);
  });
});

describe('AstrosServoEventModal — Save in Random mode', () => {
  it('emits a span with endTime and the servo payload, gaps in whole ms', async () => {
    const scriptEvent = servoPoint(12);
    const w = mountServo(scriptEvent);
    await chooseRandom(w);
    // 2.01 × 1000 is 2009.9999999999998: only rounding gives 2010.
    await w.find('#span-min-gap').setValue('0.29');
    await w.find('#span-max-gap').setValue('2.01');
    await w.find('#span-min-pos').setValue('20');
    await w.find('#span-max-pos').setValue('80');
    await w.find('#span-min-move').setValue('5');
    await w.find('#span-max-move').setValue('30');
    await w.find('#span-min-speed').setValue('10');
    await w.find('#span-max-speed').setValue('30');

    await saveButton(w).trigger('click');

    expect(scriptEvent.time).toBe(12);
    expect(scriptEvent.endTime).toBe(17);
    expect(scriptEvent.event).toEqual({
      channel: -1,
      isServo: true,
      minGapMs: 290,
      maxGapMs: 2010,
      minPos: 20,
      maxPos: 80,
      minMove: 5,
      maxMove: 30,
      minSpeed: 10,
      maxSpeed: 30,
    });
    expect(w.emitted('save')).toEqual([[12]]);
  });

  it('saves a min move past half the position range with no error', async () => {
    const scriptEvent = servoPoint(12);
    const w = mountServo(scriptEvent);
    await chooseRandom(w);
    await w.find('#span-min-move').setValue('70');

    expect(allCodes(w)).toEqual([]);
    await saveButton(w).trigger('click');

    expect(scriptEvent.event).toMatchObject({ minPos: 0, maxPos: 100, minMove: 70, maxMove: null });
    expect(w.emitted('save')).toEqual([[12]]);
  });

  it('saves a blank max move as null, never 0', async () => {
    const scriptEvent = servoPoint(12);
    const w = mountServo(scriptEvent);
    await chooseRandom(w);
    await saveButton(w).trigger('click');
    expect((scriptEvent.event as RandomMaestroEvent).maxMove).toBeNull();
  });

  it('snaps typed start and end to the 0.1 s grid', async () => {
    const scriptEvent = servoPoint(12);
    const w = mountServo(scriptEvent);
    await chooseRandom(w);
    await w.find('#span-start').setValue('12.04');
    await w.find('#span-end').setValue('17.06');
    await saveButton(w).trigger('click');
    expect(scriptEvent.time).toBe(12);
    expect(scriptEvent.endTime).toBe(17.1);
  });

  it('emits the original time when an edited span moves', async () => {
    const scriptEvent = servoSpan(10, 14);
    const w = mountServo(scriptEvent, { mode: ModalMode.EDIT });
    await w.find('#span-start').setValue('11');
    await saveButton(w).trigger('click');
    expect(scriptEvent.time).toBe(11);
    expect(w.emitted('save')).toEqual([[10]]);
  });

  it('does not save while an error stands', async () => {
    const scriptEvent = servoPoint(12);
    const w = mountServo(scriptEvent);
    await chooseRandom(w);
    await w.find('#span-end').setValue('11');
    await saveButton(w).trigger('click');
    expect(w.emitted('save')).toBeUndefined();
    expect(scriptEvent.endTime).toBeNull();
  });
});
