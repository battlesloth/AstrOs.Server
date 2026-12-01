import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import enUS from '@/locales/enUS.json';
import AstrosAlertModal from '@/components/modals/AstrosAlertModal.vue';

function mountAlert(props: { message: string; details?: string[] }) {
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
