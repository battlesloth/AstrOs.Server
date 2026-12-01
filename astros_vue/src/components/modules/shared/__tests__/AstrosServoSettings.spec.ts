import { describe, it, expect } from 'vitest';
import { ref } from 'vue';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import enUS from '@/locales/enUS.json';
import AstrosServoSettings from '@/components/modules/shared/AstrosServoSettings.vue';
import { provideInvalidFields, type InvalidFields } from '@/composables/useInvalidFields';

function mountSettings(props: Record<string, unknown> = {}): VueWrapper {
  return mount(AstrosServoSettings, {
    props: { testId: 'ch1', enabled: true, isServo: true, releaseMs: 5000, ...props },
    global: {
      plugins: [
        createI18n({ legacy: false, locale: 'enUS', fallbackLocale: 'enUS', messages: { enUS } }),
      ],
    },
  });
}

const field = (wrapper: VueWrapper) => wrapper.find('[data-testid="ch1-releaseMs"]');
const error = (wrapper: VueWrapper) => wrapper.find('[data-testid="ch1-releaseMs-error"]');
const emitted = (wrapper: VueWrapper) => wrapper.emitted('update:releaseMs') ?? [];

// One keystroke: an `input` event with no `change` (setValue fires both).
async function keystroke(wrapper: VueWrapper, text: string) {
  (field(wrapper).element as HTMLInputElement).value = text;
  await field(wrapper).trigger('input');
}

describe('AstrosServoSettings — release time', () => {
  it('hides the field on a digital channel', () => {
    expect(field(mountSettings({ isServo: false })).exists()).toBe(false);
  });

  it('shows the field on a servo channel, labelled and described', () => {
    const wrapper = mountSettings();
    const input = field(wrapper);

    expect(input.exists()).toBe(true);
    const label = wrapper.find(`label[for="${input.attributes('id')}"]`);
    expect(label.text()).toBe(enUS.servo.release_after);
    const help = wrapper.find(`#${input.attributes('aria-describedby')}`);
    expect(help.text()).toBe(enUS.servo.release_help);
    // On screen it's the browser's tooltip over the label and field; the
    // described-by copy is for screen readers.
    expect(help.classes()).toContain('sr-only');
    for (const el of [label.element, input.element]) {
      expect(el.closest('[title]')?.getAttribute('title')).toBe(enUS.servo.release_help);
    }
  });

  it('shows a loaded 15000 ms as 15.0', () => {
    expect((field(mountSettings({ releaseMs: 15000 })).element as HTMLInputElement).value).toBe(
      '15.0',
    );
  });

  it.each([
    ['7.5', 7500],
    ['1.25', 1250],
    ['1', 1000],
    ['120', 120000],
  ])('typing %s emits %d ms', async (text, ms) => {
    const wrapper = mountSettings();

    await field(wrapper).setValue(text);

    expect(emitted(wrapper)).toEqual([[ms]]);
    expect(error(wrapper).exists()).toBe(false);
  });

  it.each(['0.9', '120.1', ''])(
    'typing %j emits nothing and shows the range error',
    async (text) => {
      const wrapper = mountSettings();

      await field(wrapper).setValue(text);

      expect(emitted(wrapper)).toEqual([]);
      expect(error(wrapper).attributes('role')).toBe('alert');
      // The range comes from constants/maestro.ts, interpolated into the text.
      expect(error(wrapper).text()).toContain('1.0');
      expect(error(wrapper).text()).toContain('120.0');
      expect(field(wrapper).attributes('aria-invalid')).toBe('true');
      expect(field(wrapper).classes()).toContain('input-error');
    },
  );

  it('clears the error once a value in range is typed', async () => {
    const wrapper = mountSettings();

    await field(wrapper).setValue('0.9');
    await field(wrapper).setValue('2.5');

    expect(emitted(wrapper)).toEqual([[2500]]);
    expect(error(wrapper).exists()).toBe(false);
    expect(field(wrapper).attributes('aria-invalid')).toBe('false');
  });

  it('keeps the typed text when the parent echoes the emitted value back', async () => {
    const wrapper = mountSettings();

    await field(wrapper).setValue('1.25');
    await wrapper.setProps({ releaseMs: 1250 });

    expect((field(wrapper).element as HTMLInputElement).value).toBe('1.25');
  });

  it('shows an outside change back to the value last typed', async () => {
    const wrapper = mountSettings();

    await field(wrapper).setValue('1.25');
    await wrapper.setProps({ releaseMs: 1250 });
    await wrapper.setProps({ releaseMs: 5000 });
    await wrapper.setProps({ releaseMs: 1250 });

    expect((field(wrapper).element as HTMLInputElement).value).toBe('1.3');
  });

  it('shows a value changed from outside, and drops a pending error', async () => {
    const wrapper = mountSettings();

    await field(wrapper).setValue('0.9');
    await wrapper.setProps({ releaseMs: 12000 });

    expect((field(wrapper).element as HTMLInputElement).value).toBe('12.0');
    expect(error(wrapper).exists()).toBe(false);
  });

  it('leaves the model alone when an edit ends out of range, whatever its prefixes', async () => {
    const wrapper = mountSettings();

    for (const text of ['1', '12', '120', '120.1']) await keystroke(wrapper, text);
    await field(wrapper).trigger('change');

    expect(emitted(wrapper)).toEqual([]);
    expect(error(wrapper).exists()).toBe(true);
  });

  it('shows the error once the edit is committed, and clears it as soon as the text is valid', async () => {
    const wrapper = mountSettings();

    await keystroke(wrapper, '0.9');
    expect(error(wrapper).exists()).toBe(false);
    await field(wrapper).trigger('change');
    expect(error(wrapper).exists()).toBe(true);

    await keystroke(wrapper, '2');
    expect(error(wrapper).exists()).toBe(false);
    expect(emitted(wrapper)).toEqual([]);
    await field(wrapper).trigger('change');
    expect(emitted(wrapper)).toEqual([[2000]]);
  });

  it('describes the field by its error while it shows', async () => {
    const wrapper = mountSettings();

    await field(wrapper).setValue('0.9');

    const describedBy = field(wrapper).attributes('aria-describedby')!.split(' ');
    expect(describedBy).toContain(error(wrapper).attributes('id'));
  });

  // Two Maestros in one location give their channels the same testId.
  it('gives each field its own ids, even with the same testId', () => {
    const page = mount(
      {
        components: { AstrosServoSettings },
        template: `<div>
          <AstrosServoSettings test-id="ch1" enabled is-servo :release-ms="5000" />
          <AstrosServoSettings test-id="ch1" enabled is-servo :release-ms="5000" />
        </div>`,
      },
      {
        global: {
          plugins: [
            createI18n({
              legacy: false,
              locale: 'enUS',
              fallbackLocale: 'enUS',
              messages: { enUS },
            }),
          ],
        },
      },
    );

    const ids = page.findAll('[data-testid="ch1-releaseMs"]').map((f) => f.attributes('id'));
    const labelFors = page.findAll('label[for]').map((l) => l.attributes('for'));
    expect(new Set(ids).size).toBe(2);
    expect(labelFors).toEqual(ids);
  });

  it.each([
    ['digital', { isServo: false }, { isServo: true }],
    ['disabled', { enabled: false }, { enabled: true }],
  ])(
    'drops invalid text when the channel is switched to %s and back',
    async (_label, hide, show) => {
      const wrapper = mountSettings({ releaseMs: 15000 });

      await field(wrapper).setValue('0.9');
      await wrapper.setProps(hide);
      await wrapper.setProps(show);

      expect((field(wrapper).element as HTMLInputElement).value).toBe('15.0');
      expect(error(wrapper).exists()).toBe(false);
    },
  );

  // Editing back to the text the field had on focus fires no `change` on blur.
  it('shows the error again on blur when the text is edited back to an invalid commit', async () => {
    const wrapper = mountSettings();

    await keystroke(wrapper, '0.9');
    await field(wrapper).trigger('change');
    await keystroke(wrapper, '2');
    await keystroke(wrapper, '0.9');
    await field(wrapper).trigger('blur');

    expect(error(wrapper).exists()).toBe(true);
    expect(emitted(wrapper)).toEqual([]);
  });

  it('emits nothing when the field is left without a change', async () => {
    const wrapper = mountSettings({ releaseMs: 15000 });

    await field(wrapper).trigger('blur');
    await field(wrapper).setValue('15');

    expect(emitted(wrapper)).toEqual([]);
  });

  // The field shows one decimal; re-reading that text would round the value.
  it.each([1250, 15050, 1040])(
    'leaves a stored %d alone when the field is left unedited',
    async (ms) => {
      const wrapper = mountSettings({ releaseMs: ms });

      await field(wrapper).trigger('blur');
      await field(wrapper).trigger('change');

      expect(emitted(wrapper)).toEqual([]);
    },
  );

  it('leaves a typed 1.25 alone after the field is hidden and shown again', async () => {
    const wrapper = mountSettings();
    await field(wrapper).setValue('1.25');
    await wrapper.setProps({ releaseMs: 1250 });

    await wrapper.setProps({ isServo: false });
    await wrapper.setProps({ isServo: true });
    await field(wrapper).trigger('blur');

    expect(emitted(wrapper)).toEqual([[1250]]);
  });

  it('keeps the error while the text is still out of range', async () => {
    const wrapper = mountSettings();

    await keystroke(wrapper, '0.9');
    await field(wrapper).trigger('change');
    await keystroke(wrapper, '0.95');

    expect(error(wrapper).exists()).toBe(true);
  });

  it.each([
    ['0.9996', 1000],
    ['120.0004', 120000],
  ])('judges the range on the rounded ms: %s emits %d', async (text, ms) => {
    const wrapper = mountSettings();

    await field(wrapper).setValue(text);

    expect(emitted(wrapper)).toEqual([[ms]]);
  });

  it('refuses 0.9994, which rounds to 999 ms', async () => {
    const wrapper = mountSettings();

    await field(wrapper).setValue('0.9994');

    expect(emitted(wrapper)).toEqual([]);
    expect(error(wrapper).exists()).toBe(true);
  });

  it('reports its error to the page, so the page can block Save', async () => {
    let page!: InvalidFields;
    const wrapper = mount(
      {
        components: { AstrosServoSettings },
        setup() {
          page = provideInvalidFields();
          return { isServo: ref(true) };
        },
        template:
          '<AstrosServoSettings test-id="ch1" enabled :is-servo="isServo" :release-ms="5000" />',
      },
      {
        global: {
          plugins: [
            createI18n({
              legacy: false,
              locale: 'enUS',
              fallbackLocale: 'enUS',
              messages: { enUS },
            }),
          ],
        },
      },
    );
    const input = wrapper.find('[data-testid="ch1-releaseMs"]');

    await input.setValue('150');
    expect(page.count).toBe(1);
    await input.setValue('2.5');
    expect(page.count).toBe(0);
    await input.setValue('0.5');
    (wrapper.vm as unknown as { isServo: boolean }).isServo = false;
    await wrapper.vm.$nextTick();
    expect(page.count).toBe(0);
  });

  it('drops an uncommitted edit when the value changes from outside', async () => {
    const wrapper = mountSettings();

    await keystroke(wrapper, '7');
    await wrapper.setProps({ releaseMs: 1250 });
    await field(wrapper).trigger('blur');

    expect((field(wrapper).element as HTMLInputElement).value).toBe('1.3');
    expect(emitted(wrapper)).toEqual([]);
  });
});
