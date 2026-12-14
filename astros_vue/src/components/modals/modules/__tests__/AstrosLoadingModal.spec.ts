import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createI18n } from 'vue-i18n';

vi.mock('@/api/apiService', () => ({ default: { get: vi.fn() } }));

import apiService from '@/api/apiService';
import AstrosLoadingModal from '@/components/modals/modules/AstrosLoadingModal.vue';
import { LOCATIONS_LOAD } from '@/api/endpoints';
import enUS from '@/locales/enUS.json';

const apiGet = apiService.get as ReturnType<typeof vi.fn>;

async function mountAndContinue() {
  const wrapper = mount(AstrosLoadingModal, {
    global: {
      plugins: [
        createPinia(),
        createI18n({ legacy: false, locale: 'enUS', fallbackLocale: 'enUS', messages: { enUS } }),
      ],
    },
  });
  await flushPromises();
  await wrapper.find('[data-testid="loading-modal-close"]').trigger('click');
  return wrapper.emitted('loaded');
}

describe('AstrosLoadingModal — continuing past an error', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    apiGet.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('says the locations did not load when their request failed', async () => {
    apiGet.mockRejectedValue(new Error('Network Error'));

    expect(await mountAndContinue()).toEqual([[false]]);
  });

  it('says the locations loaded when only the controller sync failed', async () => {
    apiGet.mockImplementation(async (url: string) => {
      if (url === LOCATIONS_LOAD) return {};
      throw new Error('Network Error');
    });

    expect(await mountAndContinue()).toEqual([[true]]);
  });
});
