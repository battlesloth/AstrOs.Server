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

// Each location has a controller; the view reads only the reply's skip list.
function mountView() {
  const pinia = createPinia();
  setActivePinia(pinia);
  const store = useLocationStore();
  store.setLocation(Location.BODY, location(Location.BODY, 'master', '00:00:00:00:00:00'));
  store.setLocation(Location.DOME, location(Location.DOME, 'dome-ctl', 'AA:BB:CC:DD:EE:01'));
  store.setLocation(Location.CORE, location(Location.CORE, 'core-ctl', 'AA:BB:CC:DD:EE:02'));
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

// `reply` is what apiService.get resolves with; an Error makes it reject, as
// apiService does for any non-2xx answer.
async function clickSync(reply: unknown) {
  apiGet.mockImplementation(async (url: string) => {
    if (url !== SYNC_CONFIG) return {};
    if (reply instanceof Error) throw reply;
    return reply;
  });
  const wrapper = mountView();
  await flushPromises();
  const sync = wrapper.findAll('button').find((b) => b.text() === enUS.module_view.sync);
  if (!sync) throw new Error('Sync button not found');
  await sync.trigger('click');
  await flushPromises();
}

// Skip warnings stay up longer than the 3 s default: they're the only feedback.
const SKIP_WARNING_MS = 10_000;

const belowMinimum = {
  location: 'dome',
  controllerName: 'dome-ctl',
  reason: 'firmware_below_minimum',
  firmwareVersion: '1.2.2',
  minimum: '1.3.0',
};
const unknownVersion = {
  location: 'core',
  controllerName: 'core-ctl',
  reason: 'firmware_version_unknown',
  minimum: '1.3.0',
};
const DOME_BELOW = 'dome-ctl: firmware 1.2.2 is older than 1.3.0, update its firmware first';
const CORE_UNKNOWN =
  "core-ctl hasn't reported its firmware version. Check that it's connected, then try again.";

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
    expect(toast.warning).toHaveBeenCalledWith(DOME_BELOW, SKIP_WARNING_MS);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('warns once per skipped controller, by reason', async () => {
    await clickSync({ message: 'success', skipped: [belowMinimum, unknownVersion] });

    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledTimes(2);
    expect(toast.warning).toHaveBeenCalledWith(DOME_BELOW, SKIP_WARNING_MS);
    expect(toast.warning).toHaveBeenCalledWith(CORE_UNKNOWN, SKIP_WARNING_MS);
  });

  // The usual skip: a controller that's off, or a sync right after a restart.
  it('shows no success toast when the only skip is an unknown version', async () => {
    await clickSync({ message: 'success', skipped: [unknownVersion] });

    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith(CORE_UNKNOWN, SKIP_WARNING_MS);
    expect(toast.success).not.toHaveBeenCalled();
  });

  // Body's seeded controller is named 'master'; the page calls it "Master Controller".
  it("names body's controller as the Modules page does", async () => {
    await clickSync({
      message: 'success',
      skipped: [{ ...unknownVersion, location: 'body', controllerName: 'master' }],
    });

    expect(toast.warning).toHaveBeenCalledWith(
      `${enUS.module_view.master} hasn't reported its firmware version. Check that it's connected, then try again.`,
      SKIP_WARNING_MS,
    );
  });

  it("names body's controller in a below-minimum warning too", async () => {
    await clickSync({
      message: 'success',
      skipped: [{ ...belowMinimum, location: 'body', controllerName: 'master' }],
    });

    expect(toast.warning).toHaveBeenCalledWith(
      `${enUS.module_view.master}: firmware 1.2.2 is older than 1.3.0, update its firmware first`,
      SKIP_WARNING_MS,
    );
  });

  // The server's minimum, not the Vue copy (which only feeds the tooltips).
  it("shows the minimum from the server's reply", async () => {
    await clickSync({ message: 'success', skipped: [{ ...belowMinimum, minimum: '1.4.0' }] });

    expect(toast.warning).toHaveBeenCalledWith(
      'dome-ctl: firmware 1.2.2 is older than 1.4.0, update its firmware first',
      SKIP_WARNING_MS,
    );
  });

  // A newer server's reason this client doesn't know still gets a warning.
  it('warns with the version-unknown text for a reason it does not know', async () => {
    await clickSync({
      message: 'success',
      skipped: [{ ...unknownVersion, reason: 'firmware_variant_mismatch' }],
    });

    expect(toast.warning).toHaveBeenCalledWith(CORE_UNKNOWN, SKIP_WARNING_MS);
    expect(toast.success).not.toHaveBeenCalled();
  });

  // A server from before T-014 replies without `skipped`.
  it('treats a reply without skipped as all sent', async () => {
    await clickSync({ message: 'success' });

    expect(toast.success).toHaveBeenCalledWith(enUS.module_view.sync_successful);
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('ignores a skipped value that is not a list', async () => {
    await clickSync({ message: 'success', skipped: {} });

    expect(toast.success).toHaveBeenCalledWith(enUS.module_view.sync_successful);
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('shows the failure toast, and nothing else, for a reply that is not a success', async () => {
    await clickSync({ message: 'failed' });

    expect(toast.error).toHaveBeenCalledWith(enUS.module_view.sync_failed);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
  });

  function axiosError(status: number, data?: unknown) {
    return Object.assign(new Error(`Request failed with status code ${status}`), {
      isAxiosError: true,
      response: { status, data },
    });
  }

  // Without a response (a network failure), apiService rejects with a plain error.
  it('shows the failure toast when the request fails', async () => {
    await clickSync(new Error('Request failed with status code 500'));

    expect(toast.error).toHaveBeenCalledWith(enUS.module_view.sync_failed);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
  });

  // apiService rethrows the AxiosError for a 500 or a 503 "serial unavailable".
  it.each([
    ['a 500', axiosError(500, { message: 'Internal server error' })],
    ['a 503 without a reasonCode', axiosError(503, { message: 'Serial services unavailable' })],
  ])('shows the failure toast for %s', async (_label, failure) => {
    await clickSync(failure);

    expect(toast.error).toHaveBeenCalledWith(enUS.module_view.sync_failed);
    expect(toast.success).not.toHaveBeenCalled();
  });

  // Interceptors surface these: the read-only 503 (a toast, or App.vue's
  // notice page for DB_NEWER_THAN_SERVER) and the 401 (logout and /auth).
  it.each([
    ['a read-only 503', axiosError(503, { message: 'read only', reasonCode: 'BACKUP_FAILED' })],
    ['a 401', axiosError(401, { message: 'Unauthorized' })],
  ])('adds no toast of its own for %s', async (_label, failure) => {
    await clickSync(failure);

    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
  });
});
