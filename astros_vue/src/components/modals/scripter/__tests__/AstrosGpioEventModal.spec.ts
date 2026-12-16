import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createI18n } from 'vue-i18n';
import enUS from '@/locales/enUS.json';
import AstrosGpioEventModal from '../AstrosGpioEventModal.vue';
import { ModalMode, ModuleSubType, ModuleType } from '@/enums';
import type { RandomGpioEvent, RandomMaestroEvent, ScriptEvent } from '@/models';
import type { TimedEvent } from '@/utils/spanRules';

const gpioText = enUS.modals.gpio_event;

function createTestI18n() {
  return createI18n({
    legacy: false,
    locale: 'enUS',
    fallbackLocale: 'enUS',
    messages: { enUS },
  });
}

function gpioPoint(time = 12, id = 'evt-1'): ScriptEvent {
  return {
    id,
    scriptChannel: 'ch-1',
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
    time,
    endTime: null,
    event: { setHigh: true },
  };
}

function digitalPoint(time = 12, id = 'evt-1'): ScriptEvent {
  return {
    id,
    scriptChannel: 'ch-1',
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    time,
    endTime: null,
    event: { channel: 3, isServo: false, position: 2500, speed: 0, acceleration: 0 },
  };
}

function gpioSpan(time: number, endTime: number, payload: RandomGpioEvent): ScriptEvent {
  return { ...gpioPoint(time, 'span-1'), endTime, event: payload };
}

function digitalSpan(time: number, endTime: number): ScriptEvent {
  const payload: RandomMaestroEvent = {
    channel: 3,
    isServo: false,
    minGapMs: 40,
    maxGapMs: 400,
    minPos: 0,
    maxPos: 0,
    minMove: 0,
    maxMove: null,
    minSpeed: 0,
    maxSpeed: 0,
  };
  return { ...digitalPoint(time, 'span-1'), endTime, event: payload };
}

function span(id: string, time: number, endTime: number): TimedEvent {
  return { id, time, endTime };
}

function point(id: string, time: number): TimedEvent {
  return { id, time, endTime: null };
}

let wrapper: VueWrapper | null = null;

function mountGpio(
  scriptEvent: ScriptEvent,
  options: { mode?: ModalMode; channelEvents?: TimedEvent[] } = {},
) {
  wrapper = mount(AstrosGpioEventModal, {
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
  await w.find('#gpio-event-mode-random').setValue(true);
}

async function chooseSingle(w: VueWrapper) {
  await w.find('#gpio-event-mode-single').setValue(true);
}

describe('AstrosGpioEventModal — the Single / Random switch', () => {
  it('opens a point event in Single mode', () => {
    const w = mountGpio(gpioPoint());
    expect((w.find('#gpio-event-mode-single').element as HTMLInputElement).checked).toBe(true);
    expect(w.find('#time').exists()).toBe(true);
    expect(w.find('#span-start').exists()).toBe(false);
  });

  it('labels the switch as a radio group with a label for each option', () => {
    const w = mountGpio(gpioPoint());
    expect(w.find('fieldset legend').text()).toBe(gpioText.mode_label);
    expect(w.find('label[for="gpio-event-mode-single"]').text()).toBe(gpioText.mode_single);
    expect(w.find('label[for="gpio-event-mode-random"]').text()).toBe(gpioText.mode_random);
  });

  it('opens an existing ESP GPIO span in Random mode with its stored values', () => {
    const w = mountGpio(gpioSpan(10, 14, { minGapMs: 50, maxGapMs: 400 }), {
      mode: ModalMode.EDIT,
    });
    expect((w.find('#gpio-event-mode-random').element as HTMLInputElement).checked).toBe(true);
    expect(value(w, '#span-start')).toBe('10');
    expect(value(w, '#span-end')).toBe('14');
    expect(value(w, '#span-min-gap')).toBe('0.05');
    expect(value(w, '#span-max-gap')).toBe('0.4');
  });

  it('opens an existing Maestro digital span in Random mode with its stored values', () => {
    const w = mountGpio(digitalSpan(10, 14), { mode: ModalMode.EDIT });
    expect((w.find('#gpio-event-mode-random').element as HTMLInputElement).checked).toBe(true);
    expect(value(w, '#span-min-gap')).toBe('0.04');
    expect(value(w, '#span-max-gap')).toBe('0.4');
  });

  it('switching to Random fills the GPIO defaults, with no servo fields', async () => {
    const w = mountGpio(gpioPoint(12));
    await chooseRandom(w);
    expect(value(w, '#span-start')).toBe('12');
    expect(value(w, '#span-end')).toBe('17');
    expect(value(w, '#span-min-gap')).toBe('0.02');
    expect(value(w, '#span-max-gap')).toBe('1');
    expect(w.find('#span-min-pos').exists()).toBe(false);
    expect(w.find('#span-min-speed').exists()).toBe(false);
    expect(w.find('#span-max-speed').exists()).toBe(false);
    expect(allCodes(w)).toEqual([]);
  });

  it('cuts the default max gap to a span shorter than 1 s, so Random opens without an error', async () => {
    const w = mountGpio(digitalPoint(12), { channelEvents: [point('p', 12.3)] });
    await chooseRandom(w);
    expect(value(w, '#span-end')).toBe('12.3');
    expect(value(w, '#span-max-gap')).toBe('0.3');
    expect(allCodes(w)).toEqual([]);
    expect(saveButton(w).attributes('disabled')).toBeUndefined();
  });

  it('fits a one-step span before the next event, the GPIO floor rounded up to 0.1 s', async () => {
    const w = mountGpio(gpioPoint(12), { channelEvents: [point('p', 12.1)] });
    await chooseRandom(w);
    expect(value(w, '#span-end')).toBe('12.1');
    expect(value(w, '#span-min-gap')).toBe('0.02');
    expect(value(w, '#span-max-gap')).toBe('0.1');
    expect(allCodes(w)).toEqual([]);
  });

  it('switches an existing point to Random, though it sits on its own start', async () => {
    const w = mountGpio(digitalPoint(12, 'evt-1'), {
      mode: ModalMode.EDIT,
      channelEvents: [point('evt-1', 12)],
    });
    expect(w.find('#gpio-event-mode-random').attributes('disabled')).toBeUndefined();
    await chooseRandom(w);
    expect(value(w, '#span-end')).toBe('17');
  });

  it('opens an existing span with itself on the channel, without an overlap error', () => {
    const w = mountGpio(gpioSpan(10, 14, { minGapMs: 50, maxGapMs: 400 }), {
      mode: ModalMode.EDIT,
      channelEvents: [span('span-1', 10, 14)],
    });
    expect(allCodes(w)).toEqual([]);
    expect(saveButton(w).attributes('disabled')).toBeUndefined();
  });

  it('disables Random with no message under the switch when there is no room', () => {
    const w = mountGpio(gpioPoint(600));
    expect(w.find('#gpio-event-mode-random').attributes('disabled')).toBeDefined();
    const modeSwitch = w.find('.astros-event-mode-switch');
    expect(modeSwitch.exists()).toBe(true);
    // Its whole text is the legend and the two labels: no message anywhere.
    expect(modeSwitch.text()).toBe(
      `${gpioText.mode_label}${gpioText.mode_single}${gpioText.mode_random}`,
    );
    expect(w.find('#gpio-event-mode-single').attributes('aria-describedby')).toBeUndefined();
    expect(w.find('#gpio-event-mode-random').attributes('aria-describedby')).toBeUndefined();
  });

  it('Random → Single brings an edited start back to the time field', async () => {
    const scriptEvent = gpioPoint(12);
    const w = mountGpio(scriptEvent);
    await chooseRandom(w);
    await w.find('#span-start').setValue('14');
    await chooseSingle(w);
    expect(value(w, '#time')).toBe('14');

    await saveButton(w).trigger('click');
    expect(scriptEvent.time).toBe(14);
  });

  it('switching back to Random with the time unchanged restores it as it was', async () => {
    const w = mountGpio(gpioPoint(12));
    await chooseRandom(w);
    await w.find('#span-end').setValue('14');
    await w.find('#span-max-gap').setValue('0.5');
    await chooseSingle(w);
    await chooseRandom(w);
    expect(value(w, '#span-start')).toBe('12');
    expect(value(w, '#span-end')).toBe('14');
    expect(value(w, '#span-max-gap')).toBe('0.5');
  });

  it('switching back to Random after changing the time gives the defaults from the new time', async () => {
    const w = mountGpio(gpioPoint(12));
    await chooseRandom(w);
    await w.find('#span-end').setValue('14');
    await chooseSingle(w);
    await w.find('#time').setValue('13');
    await chooseRandom(w);
    expect(value(w, '#span-start')).toBe('13');
    expect(value(w, '#span-end')).toBe('18');
    expect(value(w, '#span-max-gap')).toBe('1');
  });

  it('clears the time error on switching modes', async () => {
    const w = mountGpio(gpioPoint(12));
    await w.find('#time').setValue('700');
    await saveButton(w).trigger('click');
    expect(w.text()).toContain('Event time cannot be larger than 600 seconds');

    await w.find('#time').setValue('12');
    await chooseRandom(w);
    expect(w.text()).not.toContain('Event time cannot be larger');
  });

  it('opens a span with no payload in Random, with errors instead of failing', () => {
    const w = mountGpio(gpioSpan(10, 15, null as never), { mode: ModalMode.EDIT });
    expect(value(w, '#span-start')).toBe('10');
    expect(allCodes(w)).toContain('MIN_GAP_BELOW_FLOOR');
    expect(saveButton(w).attributes('disabled')).toBeDefined();
  });

  it('Random → Single on an ESP GPIO span keeps the start and saves a point', async () => {
    const scriptEvent = gpioSpan(10, 14, { minGapMs: 50, maxGapMs: 400 });
    const w = mountGpio(scriptEvent, { mode: ModalMode.EDIT });
    await chooseSingle(w);
    expect(value(w, '#time')).toBe('10');

    await saveButton(w).trigger('click');

    expect(scriptEvent.time).toBe(10);
    expect(scriptEvent.endTime).toBeNull();
    expect(scriptEvent.event).toEqual({ setHigh: false });
    expect(w.emitted('save')).toEqual([[10]]);
  });

  it('Random → Single on a Maestro digital span saves a point', async () => {
    const scriptEvent = digitalSpan(10, 14);
    const w = mountGpio(scriptEvent, { mode: ModalMode.EDIT });
    await chooseSingle(w);
    await saveButton(w).trigger('click');

    expect(scriptEvent.endTime).toBeNull();
    expect(scriptEvent.event).toEqual({
      channel: -1,
      isServo: false,
      position: 500,
      speed: 0,
      acceleration: 0,
    });
  });

  it('moves focus to Start on switching to Random, and to the time field on switching back', async () => {
    const w = mountGpio(gpioPoint(12));
    await chooseRandom(w);
    await nextTick();
    expect(document.activeElement).toBe(w.find('#span-start').element);

    await chooseSingle(w);
    await nextTick();
    expect(document.activeElement).toBe(w.find('#time').element);
  });

  it('has no switch and no overlap check in TEST mode', () => {
    const w = mountGpio(gpioPoint(0), { mode: ModalMode.TEST, channelEvents: [span('s', 0, 5)] });
    expect(w.find('#gpio-event-mode-single').exists()).toBe(false);
    expect(saveButton(w).attributes('disabled')).toBeUndefined();
  });
});

describe("AstrosGpioEventModal — Single mode's overlap check", () => {
  it('refuses a time inside a span, with the OVERLAPS_EVENT message', () => {
    const w = mountGpio(gpioPoint(12), { channelEvents: [span('s', 10, 15)] });
    const error = w.find('#time-error');
    expect(error.attributes('role')).toBe('alert');
    expect(error.text()).toBe(gpioText.span_errors.overlaps_event);
    expect(w.find('#time').attributes('aria-invalid')).toBe('true');
    expect(w.find('#time').attributes('aria-describedby')).toBe('time-error');
    expect(saveButton(w).attributes('disabled')).toBeDefined();
  });

  it("allows a time on a span's end", () => {
    const w = mountGpio(gpioPoint(15), { channelEvents: [span('s', 10, 15)] });
    expect(w.find('#time-error').exists()).toBe(false);
    expect(saveButton(w).attributes('disabled')).toBeUndefined();
  });

  it('checks a typed time', async () => {
    const w = mountGpio(digitalPoint(5), { channelEvents: [span('s', 10, 15)] });
    await w.find('#time').setValue('10');
    expect(w.find('#time-error').exists()).toBe(true);
  });

  it('judges an emptied time as the 0 s Save writes', async () => {
    const w = mountGpio(gpioPoint(12), { channelEvents: [span('s', 0, 5)] });
    await w.find('#time').setValue('');
    expect(w.find('#time-error').exists()).toBe(true);
    expect(saveButton(w).attributes('disabled')).toBeDefined();
  });

  it('refuses a typed time past 600 s before snapping it, as before', async () => {
    const scriptEvent = gpioPoint(20);
    const w = mountGpio(scriptEvent);
    await w.find('#time').setValue('600.04');
    await saveButton(w).trigger('click');
    expect(w.text()).toContain('Event time cannot be larger than 600 seconds');
    expect(scriptEvent.time).toBe(20);
    expect(w.emitted('save')).toBeUndefined();
  });

  it('saves a typed time on the 0.1 s grid, as the check judges it', async () => {
    const scriptEvent = digitalPoint(20);
    const w = mountGpio(scriptEvent, { channelEvents: [span('s', 5, 10)] });
    await w.find('#time').setValue('9.96');
    expect(w.find('#time-error').exists()).toBe(false);
    await saveButton(w).trigger('click');
    expect(scriptEvent.time).toBe(10);
  });

  it('behaves as before on a channel with only points', async () => {
    const scriptEvent = gpioPoint(12);
    const w = mountGpio(scriptEvent, { channelEvents: [point('p', 12)] });
    expect(w.find('#time-error').exists()).toBe(false);
    await saveButton(w).trigger('click');
    expect(scriptEvent.event).toEqual({ setHigh: true });
    expect(scriptEvent.endTime).toBeNull();
  });

  it('ignores the edited span itself after switching it to Single', async () => {
    const w = mountGpio(digitalSpan(10, 15), {
      mode: ModalMode.EDIT,
      channelEvents: [span('span-1', 10, 15)],
    });
    await chooseSingle(w);
    expect(w.find('#time-error').exists()).toBe(false);
  });
});

describe('AstrosGpioEventModal — Random validation', () => {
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
      set: { '#span-min-gap': '0.01' },
      container: 'span-min-gap-errors',
    },
    {
      code: 'MAX_GAP_BELOW_MIN_GAP',
      set: { '#span-max-gap': '0.01' },
      container: 'span-max-gap-errors',
    },
    {
      code: 'MAX_GAP_LONGER_THAN_SPAN',
      set: { '#span-max-gap': '5.1' },
      container: 'span-max-gap-errors',
    },
    { code: 'OVERLAPS_EVENT', set: { '#span-end': '15' }, container: 'span-times-errors' },
  ];

  it.each(cases)(
    'shows $code under its field or row and disables Save',
    async ({ code, set, container }) => {
      const channelEvents = code === 'OVERLAPS_EVENT' ? [point('p', 14)] : [];
      const w = mountGpio(gpioPoint(12), { channelEvents });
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

  it("names the GPIO floor in the min gap's error", async () => {
    const w = mountGpio(gpioPoint(12));
    await chooseRandom(w);
    await w.find('#span-min-gap').setValue('0.01');
    expect(w.find('#span-min-gap-errors [data-code="MIN_GAP_BELOW_FLOOR"]').text()).toContain(
      '0.02',
    );
  });

  it('accepts the GPIO floor, below the servo one', async () => {
    const w = mountGpio(gpioPoint(12));
    await chooseRandom(w);
    await w.find('#span-min-gap').setValue('0.02');
    await w.find('#span-max-gap').setValue('0.05');
    expect(allCodes(w)).toEqual([]);
  });
});

describe('AstrosGpioEventModal — the hint line', () => {
  it('counts the changes, with no slow note', async () => {
    const w = mountGpio(gpioPoint(12));
    await chooseRandom(w);
    // 5 s: ceil(5 / 1) = 5 to ceil(5 / 0.02) = 250.
    expect(w.find('[data-testid="span-hint"]').text()).toBe('About 5–250 changes over 5 s.');
  });

  it('reads as one number when both counts are equal', async () => {
    const w = mountGpio(digitalPoint(12));
    await chooseRandom(w);
    await w.find('#span-min-gap').setValue('1');
    expect(w.find('[data-testid="span-hint"]').text()).toBe('About 5 changes over 5 s.');
  });
});

describe('AstrosGpioEventModal — Save in Random mode', () => {
  it('emits an ESP GPIO span: endTime and the gaps in whole ms, nothing else', async () => {
    const scriptEvent = gpioPoint(12);
    const w = mountGpio(scriptEvent);
    await chooseRandom(w);
    // 2.03 × 1000 is 2029.9999999999998: only rounding gives 2030.
    await w.find('#span-min-gap').setValue('0.07');
    await w.find('#span-max-gap').setValue('2.03');

    await saveButton(w).trigger('click');

    expect(scriptEvent.time).toBe(12);
    expect(scriptEvent.endTime).toBe(17);
    expect(scriptEvent.event).toEqual({ minGapMs: 70, maxGapMs: 2030 });
    expect(w.emitted('save')).toEqual([[12]]);
  });

  it('emits a Maestro digital span: isServo false, the gaps, the rest at 0 / null', async () => {
    const scriptEvent = digitalPoint(12);
    const w = mountGpio(scriptEvent);
    await chooseRandom(w);
    // 2.03 × 1000 is 2029.9999999999998: only rounding gives 2030.
    await w.find('#span-min-gap').setValue('0.07');
    await w.find('#span-max-gap').setValue('2.03');

    await saveButton(w).trigger('click');

    expect(scriptEvent.endTime).toBe(17);
    expect(scriptEvent.event).toEqual({
      channel: -1,
      isServo: false,
      minGapMs: 70,
      maxGapMs: 2030,
      minPos: 0,
      maxPos: 0,
      minMove: 0,
      maxMove: null,
      minSpeed: 0,
      maxSpeed: 0,
    });
  });

  it('snaps typed start and end to the 0.1 s grid', async () => {
    const scriptEvent = gpioPoint(12);
    const w = mountGpio(scriptEvent);
    await chooseRandom(w);
    await w.find('#span-start').setValue('12.04');
    await w.find('#span-end').setValue('17.06');
    await saveButton(w).trigger('click');
    expect(scriptEvent.time).toBe(12);
    expect(scriptEvent.endTime).toBe(17.1);
  });

  it('emits the original time when an edited span moves', async () => {
    const scriptEvent = digitalSpan(10, 14);
    const w = mountGpio(scriptEvent, { mode: ModalMode.EDIT });
    await w.find('#span-start').setValue('11');
    await saveButton(w).trigger('click');
    expect(scriptEvent.time).toBe(11);
    expect(w.emitted('save')).toEqual([[10]]);
  });

  it('does not save while an error stands', async () => {
    const scriptEvent = gpioPoint(12);
    const w = mountGpio(scriptEvent);
    await chooseRandom(w);
    await w.find('#span-min-gap').setValue('0.01');
    await saveButton(w).trigger('click');
    expect(w.emitted('save')).toBeUndefined();
    expect(scriptEvent.endTime).toBeNull();
  });

  it('writes nothing, and logs, for a sub-type with no span payload', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const scriptEvent: ScriptEvent = { ...gpioPoint(12), moduleSubType: ModuleSubType.PWM_BOARD };
    const w = mountGpio(scriptEvent);
    await chooseRandom(w);

    await saveButton(w).trigger('click');

    expect(scriptEvent.time).toBe(12);
    expect(scriptEvent.endTime).toBeNull();
    expect(scriptEvent.event).toEqual({ setHigh: true });
    expect(w.emitted('save')).toBeUndefined();
    expect(error).toHaveBeenCalledWith(expect.stringContaining('no span payload for sub-type 203'));
    error.mockRestore();
  });
});

describe('AstrosGpioEventModal — Close, labels and copy', () => {
  it('saves an unchanged ESP GPIO span with the payload it was loaded with', async () => {
    const scriptEvent = gpioSpan(10, 14, { minGapMs: 50, maxGapMs: 400 });
    const w = mountGpio(scriptEvent, { mode: ModalMode.EDIT });
    expect(saveButton(w).attributes('disabled')).toBeUndefined();

    await saveButton(w).trigger('click');

    expect(w.emitted('save')).toEqual([[10]]);
    expect(scriptEvent.time).toBe(10);
    expect(scriptEvent.endTime).toBe(14);
    expect(scriptEvent.event).toEqual({ minGapMs: 50, maxGapMs: 400 });
  });

  it('Close in edit mode leaves the edited span as it was', async () => {
    const scriptEvent = gpioSpan(10, 14, { minGapMs: 50, maxGapMs: 400 });
    const before = JSON.parse(JSON.stringify(scriptEvent));
    const w = mountGpio(scriptEvent, { mode: ModalMode.EDIT });
    await w.find('#span-end').setValue('13');
    await chooseSingle(w);

    await w
      .findAll('button')
      .find((b) => b.text() === enUS.close)!
      .trigger('click');

    expect(scriptEvent).toEqual(before);
    expect(w.emitted('close')).toHaveLength(1);
  });

  it('gives every Random input a label with text, and renders no raw key', async () => {
    const w = mountGpio(digitalSpan(10, 14), { mode: ModalMode.EDIT });
    const inputs = w.findAll('input:not([type="radio"])');
    expect(inputs).toHaveLength(4);
    for (const input of inputs) {
      const label = w.find(`label[for="${input.attributes('id')}"]`);
      expect(label.exists(), input.attributes('id')).toBe(true);
      expect(label.text(), input.attributes('id')).not.toBe('');
    }
    expect(w.text()).not.toMatch(/modals\.|span_errors/);
  });
});
