import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { createPinia } from 'pinia';

vi.mock('@/api/apiService', () => ({ default: { post: vi.fn(), get: vi.fn(), put: vi.fn() } }));
// Keep vue-router's real exports, since AstrosLayout (imported through
// '@/components') imports '@/router', which calls createRouter on import. Only
// useRouter is stubbed.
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
import { SCRIPTS_ALL, SCRIPTS_RUN, SCRIPTS_UPLOAD } from '@/api/endpoints';
import type { Script } from '@/models';

const apiGet = apiService.get as ReturnType<typeof vi.fn>;
const i18n = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': enUS } });

const SCRIPT: Script = {
  id: 's1',
  scriptName: 'Wave',
  description: '',
  lastSaved: new Date('2026-11-01T12:00:00.000Z'),
  durationDS: 15,
  playlistCount: 0,
  deploymentStatus: {},
  scriptChannels: [],
  needsRepair: false,
};

// What apiService rethrows for a non-2xx answer.
function axiosError(status: number, data?: unknown) {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    isAxiosError: true,
    response: { status, data },
  });
}

// T-040's refusal, naming a padawan and the master. Reasons are written out,
// not read from the enum: they are wire codes.
const REFUSAL = axiosError(409, {
  error: 'firmware_below_minimum',
  message: 'Controller firmware is below the minimum 1.3.0: …',
  refused: [
    {
      location: 'dome',
      controllerName: 'Ashoka',
      reason: 'firmware_below_minimum',
      firmwareVersion: '1.2.2',
      minimum: '1.3.0',
    },
    {
      location: 'body',
      controllerName: 'master',
      reason: 'firmware_below_minimum',
      firmwareVersion: '1.2.0',
      minimum: '1.3.0',
    },
  ],
});
// ModulesView's Sync text for the same controllers (T-014).
const DOME_TEXT = 'Ashoka: firmware 1.2.2 is older than 1.3.0, update its firmware first';
const BODY_TEXT =
  'Master Controller: firmware 1.2.0 is older than 1.3.0, update its firmware first';

// `reply` is what the request to `endpoint` resolves with; an Error makes it
// reject, as apiService does for any non-2xx answer.
async function click(action: 'run' | 'upload', endpoint: string, reply: unknown) {
  apiGet.mockImplementation(async (url: string) => {
    if (url === SCRIPTS_ALL) return [SCRIPT];
    if (url === endpoint) {
      if (reply instanceof Error) throw reply;
      return reply;
    }
    throw new Error(`unexpected GET ${url}`);
  });
  const wrapper = mount(ScriptsView, {
    shallow: true,
    global: {
      plugins: [createPinia(), i18n],
      stubs: {
        AstrosLayout: { template: '<div><slot name="main" /></div>' },
        AstrosScriptRow: {
          props: ['script'],
          emits: ['run', 'upload'],
          template: `<div>
            <button data-testid="run" @click="$emit('run', script.id)" />
            <button data-testid="upload" @click="$emit('upload', script.id)" />
          </div>`,
        },
      },
    },
  });
  await flushPromises();
  await wrapper.get(`[data-testid="${action}"]`).trigger('click');
  await flushPromises();
}

describe('ScriptsView, refused by the firmware gate', () => {
  beforeEach(() => {
    apiGet.mockReset();
    Object.values(toast).forEach((fn) => fn.mockReset());
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('Run warns once per refused controller, with no error toast', async () => {
    await click('run', SCRIPTS_RUN, REFUSAL);

    expect(toast.warning.mock.calls).toEqual([
      [DOME_TEXT, 10_000],
      [BODY_TEXT, 10_000],
    ]);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('Run shows the success toast when the script runs', async () => {
    await click('run', SCRIPTS_RUN, { message: 'success' });

    expect(toast.success).toHaveBeenCalledWith(enUS.scripts_view.run_success);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('Run shows the generic error for any other failure', async () => {
    await click('run', SCRIPTS_RUN, axiosError(500, { message: 'Internal server error' }));

    expect(toast.error).toHaveBeenCalledWith(enUS.scripts_view.run_error);
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('Upload warns once per refused controller, with no error toast', async () => {
    await click('upload', SCRIPTS_UPLOAD, REFUSAL);

    expect(toast.warning.mock.calls).toEqual([
      [DOME_TEXT, 10_000],
      [BODY_TEXT, 10_000],
    ]);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });
});
