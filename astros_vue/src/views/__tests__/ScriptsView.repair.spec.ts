import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { createPinia } from 'pinia';

vi.mock('@/api/apiService', () => ({ default: { post: vi.fn(), get: vi.fn(), put: vi.fn() } }));
// Keep vue-router's real exports (AstrosLayout, through '@/components',
// imports '@/router'); only useRouter is stubbed.
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => ({ push: vi.fn() }),
}));

const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
vi.mock('@/composables/useToast', () => ({
  useToast: () => ({ ...toast, addToast: vi.fn(), removeToast: vi.fn(), toasts: { value: [] } }),
}));

import apiService from '@/api/apiService';
import ScriptsView from '../ScriptsView.vue';
import enUS from '@/locales/enUS.json';
import { SCRIPTS_ALL, SCRIPTS_RUN } from '@/api/endpoints';
import type { Script } from '@/models';

enableAutoUnmount(afterEach);

const apiGet = apiService.get as ReturnType<typeof vi.fn>;
const i18n = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': enUS } });
const RUN = `button[aria-label="${enUS.run}"]`;

function script(id: string, scriptName: string, needsRepair: boolean): Script {
  return {
    id,
    scriptName,
    description: '',
    lastSaved: new Date('2026-11-01T12:00:00.000Z'),
    durationDS: 15,
    playlistCount: 0,
    deploymentStatus: {},
    scriptChannels: [],
    needsRepair,
  };
}

// The rows' own specs set needsRepair by hand. Here the store loads the list,
// so the flag goes from the API's answer through the store and the view to
// the row it belongs to.
describe('ScriptsView: a script that needs repair', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiGet.mockReset();
    apiGet.mockImplementation(async (url: string) => {
      if (url === SCRIPTS_ALL) {
        return [script('s-ok', 'Wave', false), script('s-broken', 'Periscope', true)];
      }
      throw new Error(`unexpected GET ${url}`);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function mountView() {
    const wrapper = mount(ScriptsView, {
      global: {
        plugins: [createPinia(), i18n],
        stubs: {
          AstrosLayout: { template: '<div><slot name="main" /></div>' },
          'v-icon': true,
        },
      },
    });
    await flushPromises();
    return wrapper;
  }

  function row(wrapper: Awaited<ReturnType<typeof mountView>>, name: string) {
    const found = wrapper.findAll('tr').find((tr) => tr.text().includes(name));
    expect(found, `a row for ${name}`).toBeDefined();
    return found!;
  }

  it("badges only the flagged script's row, and disables only its Run", async () => {
    const wrapper = await mountView();
    const broken = row(wrapper, 'Periscope');
    const ok = row(wrapper, 'Wave');

    expect(broken.find('[data-testid="script-repair-badge"]').exists()).toBe(true);
    expect(broken.get(RUN).attributes('disabled')).toBeDefined();

    expect(ok.find('[data-testid="script-repair-badge"]').exists()).toBe(false);
    expect(ok.get(RUN).attributes('disabled')).toBeUndefined();
  });

  // Run's error used to say "Error requesting upload".
  it('says the script did not start when its Run fails', async () => {
    const wrapper = await mountView();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    apiGet.mockImplementation(async (url: string) => {
      if (url === SCRIPTS_RUN) throw new Error('Request failed with status code 500');
      throw new Error(`unexpected GET ${url}`);
    });

    await row(wrapper, 'Wave').get(RUN).trigger('click');
    await flushPromises();

    expect(apiGet).toHaveBeenCalledWith(SCRIPTS_RUN, { id: 's-ok' });
    expect(toast.error).toHaveBeenCalledWith(enUS.scripts_view.run_error);
    expect(enUS.scripts_view.run_error).not.toMatch(/upload/i);
  });
});
