import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { createPinia, setActivePinia } from 'pinia';

vi.mock('@/api/apiService', () => ({ default: { post: vi.fn(), get: vi.fn(), put: vi.fn() } }));

const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
vi.mock('@/composables/useToast', () => ({
  useToast: () => ({ ...toast, addToast: vi.fn(), removeToast: vi.fn(), toasts: { value: [] } }),
}));

import apiService from '@/api/apiService';
import ModulesView from '../ModulesView.vue';
import { useLocationStore } from '@/stores/location';
import { Location } from '@/enums';
import type { ControllerLocation } from '@/models';
import enUS from '@/locales/enUS.json';
import { SYNC_CONFIG } from '@/api/endpoints';

const apiGet = apiService.get as ReturnType<typeof vi.fn>;
const i18n = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': enUS } });

function location(name: Location, controllerName: string, address: string): ControllerLocation {
  return {
    id: `${name}-id`,
    locationName: name,
    controller: { id: `${controllerName}-id`, name: controllerName, address },
    uartModules: [],
    i2cModules: [],
  } as unknown as ControllerLocation;
}

// body and dome have controllers; core has none, so a sync can reach at most two.
function mountView() {
  const pinia = createPinia();
  setActivePinia(pinia);
  const store = useLocationStore();
  store.setLocation(Location.BODY, location(Location.BODY, 'master', '00:00:00:00:00:00'));
  store.setLocation(Location.DOME, location(Location.DOME, 'dome-ctl', 'AA:BB:CC:DD:EE:01'));
  store.setLocation(Location.CORE, location(Location.CORE, '', ''));
  return mount(ModulesView, {
    shallow: true,
    global: {
      plugins: [pinia, i18n],
      stubs: {
        AstrosLayout: { template: '<div><slot name="main" /></div>' },
        AstrosWriteButton: {
          // emits declared, or the parent's @click also falls through to the
          // native <button> and one click runs the handler twice.
          emits: ['click'],
          template: '<button @click="$emit(\'click\')"><slot /></button>',
        },
      },
    },
  });
}

async function clickSync(reply: unknown) {
  apiGet.mockImplementation(async (url: string) => (url === SYNC_CONFIG ? reply : {}));
  const wrapper = mountView();
  await flushPromises();
  const sync = wrapper.findAll('button').find((b) => b.text() === enUS.module_view.sync);
  if (!sync) throw new Error('Sync button not found');
  await sync.trigger('click');
  await flushPromises();
}

const belowMinimum = {
  location: 'dome',
  controllerName: 'dome-ctl',
  reason: 'firmware_below_minimum',
  firmwareVersion: '1.2.2',
  minimum: '1.3.0',
};
const unknownVersion = {
  location: 'body',
  controllerName: 'master',
  reason: 'firmware_version_unknown',
  minimum: '1.3.0',
};

describe('ModulesView sync', () => {
  beforeEach(() => {
    Object.values(toast).forEach((m) => m.mockReset());
    apiGet.mockReset();
  });

  it('shows the success toast when no controller was skipped', async () => {
    await clickSync({ message: 'success', skipped: [] });

    expect(toast.success).toHaveBeenCalledWith(enUS.module_view.sync_successful);
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('warns once for a skipped controller, with no success toast', async () => {
    await clickSync({ message: 'success', skipped: [belowMinimum] });

    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith(
      'dome-ctl: firmware 1.2.2 is older than 1.3.0, update its firmware first',
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('warns once per skipped controller, by reason', async () => {
    await clickSync({ message: 'success', skipped: [belowMinimum, unknownVersion] });

    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledTimes(2);
    expect(toast.warning).toHaveBeenCalledWith(
      'dome-ctl: firmware 1.2.2 is older than 1.3.0, update its firmware first',
    );
    expect(toast.warning).toHaveBeenCalledWith(
      "master hasn't reported its firmware version. Check that it's connected, then try again.",
    );
  });

  // A server from before T-014 replies without `skipped`.
  it('treats a reply without skipped as all sent', async () => {
    await clickSync({ message: 'success' });

    expect(toast.success).toHaveBeenCalledWith(enUS.module_view.sync_successful);
  });

  it('keeps the failure toast for a reply that is not a success', async () => {
    await clickSync({ message: 'failed' });

    expect(toast.error).toHaveBeenCalledWith(enUS.module_view.sync_failed);
  });
});
