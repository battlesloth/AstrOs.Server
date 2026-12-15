import { describe, it, expect, afterEach } from 'vitest';
import { mount, enableAutoUnmount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import AstrosScriptRow from './AstrosScriptRow.vue';
import { Location } from '@/enums';
import enUS from '@/locales/enUS.json';

enableAutoUnmount(afterEach);

const i18n = createI18n({
  legacy: false,
  locale: 'en-US',
  messages: { 'en-US': enUS },
});

const HINT = 'Open the script to fix its channels';

function mountRow(needsRepair: boolean) {
  return mount(AstrosScriptRow, {
    props: {
      script: {
        id: 's-1',
        scriptName: 'Wave',
        description: 'Dome wave',
        deploymentStatus: {},
        needsRepair,
      },
      locations: [Location.BODY],
      playlistCount: 0,
    },
    global: { plugins: [i18n], stubs: { 'v-icon': true } },
  });
}

function button(wrapper: ReturnType<typeof mountRow>, label: string) {
  return wrapper.get(`button[aria-label="${label}"]`);
}

// T-038: a script that needs repair (a channel the wizard would open for).
describe('AstrosScriptRow: needs repair', () => {
  it('shows a badge with its text and the hint as its title', () => {
    const badge = mountRow(true).get('[data-testid="script-repair-badge"]');

    expect(badge.text()).toBe('Needs repair');
    expect(badge.attributes('title')).toBe(HINT);
  });

  it('disables Run, with the hint as its title and its tooltip', () => {
    const wrapper = mountRow(true);
    const run = button(wrapper, 'Run');

    expect(run.attributes('disabled')).toBeDefined();
    expect(run.attributes('title')).toBe(HINT);
    // A disabled DaisyUI button takes no pointer events, so its own title
    // never shows on hover: the wrapper's tooltip does, and DaisyUI shows
    // data-tip only on an element with the tooltip class.
    const tooltip = wrapper.get('[data-testid="script-run-tooltip"]');
    expect(tooltip.classes()).toContain('tooltip');
    // Left of the button: centred above it, the bubble ran past the list's
    // right edge and gave the Scripts list a horizontal scrollbar.
    expect(tooltip.classes()).toContain('tooltip-left');
    expect(tooltip.attributes('data-tip')).toBe(HINT);
  });

  it('leaves Upload, Copy and Delete enabled, and they still emit', async () => {
    const wrapper = mountRow(true);

    for (const label of ['Upload', 'Copy', 'Delete']) {
      expect(button(wrapper, label).attributes('disabled')).toBeUndefined();
      await button(wrapper, label).trigger('click');
    }

    expect(wrapper.emitted('upload')).toEqual([['s-1']]);
    expect(wrapper.emitted('copy')).toEqual([['s-1']]);
    expect(wrapper.emitted('delete')).toEqual([['s-1', 'Wave']]);
  });

  it('opens the script from the badge, as from the rest of its name', async () => {
    const wrapper = mountRow(true);

    await wrapper.get('[data-testid="script-repair-badge"]').trigger('click');

    expect(wrapper.emitted('edit')).toEqual([['s-1']]);
  });

  it('shows no badge, and an enabled Run, for a script that needs no repair', async () => {
    const wrapper = mountRow(false);
    const run = button(wrapper, 'Run');

    expect(wrapper.find('[data-testid="script-repair-badge"]').exists()).toBe(false);
    expect(run.attributes('disabled')).toBeUndefined();
    expect(run.attributes('title')).toBe('Run');
    const tooltip = wrapper.get('[data-testid="script-run-tooltip"]');
    expect(tooltip.classes()).not.toContain('tooltip');
    expect(tooltip.classes()).not.toContain('tooltip-left');
    expect(tooltip.attributes('data-tip')).toBeUndefined();
    await run.trigger('click');
    expect(wrapper.emitted('run')).toEqual([['s-1']]);
  });
});
