import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { createPinia, setActivePinia } from 'pinia';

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
import { SCRIPTS_ALL, SCRIPTS_UPLOAD } from '@/api/endpoints';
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
};

// Reasons are written out, not read from the enum: they are wire codes.
function skippedSpan(eventId: string, reason = 'SPAN_PARAMETERS_INVALID') {
  return { eventId, scriptChannelId: 'c1', reason };
}

const SCRIPT_TEXT = (count: number) =>
  `${count} random span(s) won't play: open the script to fix them`;
const CHANNEL_TEXT = (count: number) =>
  `${count} random span(s) won't play: their channel is disabled or missing. Check the Modules page`;

// `reply` is what the upload request resolves with; an Error makes it reject,
// as apiService does for any non-2xx answer.
async function clickUpload(reply: unknown) {
  apiGet.mockImplementation(async (url: string) => {
    if (url === SCRIPTS_ALL) return [SCRIPT];
    if (url === SCRIPTS_UPLOAD) {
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
          emits: ['upload'],
          template: '<button data-testid="upload" @click="$emit(\'upload\', script.id)" />',
        },
      },
    },
  });
  await flushPromises();
  await wrapper.get('[data-testid="upload"]').trigger('click');
  await flushPromises();
}

describe('ScriptsView upload', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    apiGet.mockReset();
    Object.values(toast).forEach((fn) => fn.mockReset());
  });

  it('warns with the count when the server skipped random spans', async () => {
    await clickUpload({ message: 'success', skipped: [skippedSpan('e1'), skippedSpan('e2')] });

    expect(toast.success).toHaveBeenCalledWith('Script upload started!');
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith(SCRIPT_TEXT(2), 10_000);
  });

  // Amendment (Jeff, 2026-12-01): a missing or disabled channel is fixed on
  // the Modules page, not in the script.
  it('warns separately, with its own count, for spans whose channel is missing', async () => {
    await clickUpload({
      message: 'success',
      skipped: [
        skippedSpan('e1'),
        skippedSpan('e2', 'SPAN_CHANNEL_NOT_FOUND'),
        skippedSpan('e3', 'SPAN_CHANNEL_NOT_FOUND'),
      ],
    });

    expect(toast.warning).toHaveBeenCalledTimes(2);
    expect(toast.warning).toHaveBeenCalledWith(SCRIPT_TEXT(1), 10_000);
    expect(toast.warning).toHaveBeenCalledWith(CHANNEL_TEXT(2), 10_000);
  });

  it('shows only the channel warning when every skip is a channel problem', async () => {
    await clickUpload({
      message: 'success',
      skipped: [skippedSpan('e1', 'SPAN_CHANNEL_NOT_FOUND')],
    });

    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith(CHANNEL_TEXT(1), 10_000);
  });

  it('gives a code it does not know the script warning', async () => {
    await clickUpload({
      message: 'success',
      skipped: [skippedSpan('e1', 'SPAN_FROM_A_NEWER_SERVER')],
    });

    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith(SCRIPT_TEXT(1), 10_000);
  });

  it('shows the upload error and no warning when the request fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await clickUpload(new Error('Request failed with status code 500'));

    expect(toast.error).toHaveBeenCalledWith('Error requesting upload. Check logs.');
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('does not warn when no span was skipped', async () => {
    await clickUpload({ message: 'success', skipped: [] });

    expect(toast.success).toHaveBeenCalledWith('Script upload started!');
    expect(toast.warning).not.toHaveBeenCalled();
  });
});
