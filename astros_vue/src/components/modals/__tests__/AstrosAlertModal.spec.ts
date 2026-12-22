import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import enUS from '@/locales/enUS.json';
import AstrosAlertModal from '@/components/modals/AstrosAlertModal.vue';

function mountAlert(props: { message: string; details?: string[]; reason?: string }) {
  return mount(AstrosAlertModal, {
    props,
    global: {
      plugins: [
        createI18n({ legacy: false, locale: 'enUS', fallbackLocale: 'enUS', messages: { enUS } }),
      ],
    },
  });
}

describe('AstrosAlertModal — details', () => {
  it('lists each detail under the message, in order', () => {
    const wrapper = mountAlert({
      message: 'module_view.save_refused_release_ms',
      details: ['Body Module, Maestro A, channel 1: one', 'Core Module: two'],
    });

    expect(wrapper.text()).toContain(enUS.module_view.save_refused_release_ms);
    expect(wrapper.findAll('li').map((li) => li.text())).toEqual([
      'Body Module, Maestro A, channel 1: one',
      'Core Module: two',
    ]);
  });

  it('shows no list without details', () => {
    const wrapper = mountAlert({ message: 'module_view.save' });

    expect(wrapper.find('ul').exists()).toBe(false);
  });
});

describe('AstrosAlertModal — reason', () => {
  it('shows a raw reason under the message as given, in small monospace, not as a list', () => {
    const reason = "Channel 'x' isn't free for channel 'lane-gone'.";
    const wrapper = mountAlert({ message: 'scripter.repair.refused.message', reason });

    const line = wrapper.find('[data-testid="modal-reason"]');
    expect(line.text()).toBe(reason);
    expect(line.classes()).toEqual(expect.arrayContaining(['font-mono', 'text-xs']));
    expect(wrapper.find('ul').exists()).toBe(false);
  });

  it('shows no reason line without one', () => {
    const wrapper = mountAlert({ message: 'module_view.save' });

    expect(wrapper.find('[data-testid="modal-reason"]').exists()).toBe(false);
  });
});

describe('AstrosAlertModal — as a dialog', () => {
  // Over the repair wizard (itself aria-modal) it is aria-modal too, so a
  // browser that keeps the last aria-modal in the page (WebKit) reaches it; it
  // takes no focus yet (.docs/BACKLOG.md), so one that follows focus may not.
  it('is a modal alert dialog labelled by its title', () => {
    const wrapper = mountAlert({ message: 'module_view.save' });

    const dialog = wrapper.find('dialog');
    expect(dialog.attributes('role')).toBe('alertdialog');
    expect(dialog.attributes('aria-modal')).toBe('true');
    const title = wrapper.find(`#${dialog.attributes('aria-labelledby')}`);
    expect(title.exists()).toBe(true);
    expect(title.text()).toBe(enUS.modals.alert.title);
  });
});
