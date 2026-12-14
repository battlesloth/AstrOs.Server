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
import { Location, UploadStatus } from '@/enums';
import { ScriptUploadProblem } from '@/enums/scriptUploadProblem';
import { useScriptsStore } from '@/stores/scripts';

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

// SCRIPT, last uploaded to body. A copy per test: the view changes the status
// in place.
function uploadedScript(): Script {
  return {
    ...SCRIPT,
    deploymentStatus: {
      [Location.BODY]: { value: UploadStatus.UPLOADED, date: new Date('2026-11-02T12:00:00.000Z') },
    },
  };
}

function bodyStatus(): UploadStatus | undefined {
  return useScriptsStore().scripts[0]?.deploymentStatus[Location.BODY]?.value;
}

// Reasons are written out, not read from the enum: they are wire codes.
function skippedSpan(eventId: string, reason = 'SPAN_PARAMETERS_INVALID') {
  return { eventId, scriptChannelId: 'c1', reason };
}

const SCRIPT_TEXT = (count: number) =>
  `${count} random span(s) won't play: open the script to fix them`;
const CHANNEL_TEXT = (count: number) =>
  `${count} random span(s) won't play: their channel is disabled or can't be found. Check the Modules page`;

// What apiService rethrows for a non-2xx answer.
function axiosError(status: number, data?: unknown) {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    isAxiosError: true,
    response: { status, data },
  });
}

// `reply` is what the upload request resolves with; an Error makes it reject,
// as apiService does for any non-2xx answer. Mounting makes the view's pinia
// the active one, so useScriptsStore() then reads the view's store.
async function clickUpload(reply: unknown, script: Script = SCRIPT) {
  apiGet.mockImplementation(async (url: string) => {
    if (url === SCRIPTS_ALL) return [script];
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

  it('marks the script uploading when the upload starts', async () => {
    await clickUpload({ message: 'success', skipped: [] }, uploadedScript());

    expect(bodyStatus()).toBe(UploadStatus.UPLOADING);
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

    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith('Error requesting upload. Check logs.');
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
  });

  // T-026: the server refuses a script it can't fully convert.
  describe('a refused upload', () => {
    const CHANNEL_REFUSED = (count: number) =>
      `Script not uploaded: ${count} event(s) use a channel that is disabled or can't be found. Check the Modules page`;
    const EVENT_REFUSED = (count: number) =>
      `Script not uploaded: ${count} event(s) are incomplete. Open the script to fix them`;
    const FAILED_REFUSED = "Script not uploaded: it couldn't be prepared. Check the server log";
    const REPAIR_REFUSED = (count: number) =>
      `Script not uploaded: ${count} channel(s) were deleted or changed type. Open the script to fix it`;

    // Codes are written out, not read from the enum: they are wire codes.
    function refusal(...codes: string[]) {
      return axiosError(422, {
        message: 'script_not_converted',
        problems: codes.map((code, i) => ({ code, eventId: `e${i}`, scriptChannelId: 'c1' })),
      });
    }

    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('shows one error per group, with its count, instead of the upload error', async () => {
      await clickUpload(
        refusal('SCRIPT_CHANNEL_UNAVAILABLE', 'SCRIPT_CHANNEL_UNAVAILABLE', 'SCRIPT_EVENT_INVALID'),
      );

      expect(toast.error).toHaveBeenCalledTimes(2);
      expect(toast.error).toHaveBeenCalledWith(CHANNEL_REFUSED(2), 10_000);
      expect(toast.error).toHaveBeenCalledWith(EVENT_REFUSED(1), 10_000);
      expect(toast.success).not.toHaveBeenCalled();
      expect(toast.warning).not.toHaveBeenCalled();
    });

    it('shows only the group that has problems', async () => {
      await clickUpload(refusal('SCRIPT_EVENT_INVALID'));

      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(toast.error).toHaveBeenCalledWith(EVENT_REFUSED(1), 10_000);
    });

    it('shows the server-log error once, without a count', async () => {
      await clickUpload(refusal('SCRIPT_CONVERSION_FAILED', 'SCRIPT_CONVERSION_FAILED'));

      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(toast.error).toHaveBeenCalledWith(FAILED_REFUSED, 10_000);
    });

    // T-037: one per channel, deleted or switched between servo and digital
    it('shows the repair error, with its count, for channels that need repair', async () => {
      await clickUpload(refusal('SCRIPT_CHANNEL_NEEDS_REPAIR', 'SCRIPT_CHANNEL_NEEDS_REPAIR'));

      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(toast.error).toHaveBeenCalledWith(REPAIR_REFUSED(2), 10_000);
    });

    it('shows the repair error beside the other groups', async () => {
      await clickUpload(
        refusal(
          'SCRIPT_CHANNEL_NEEDS_REPAIR',
          'SCRIPT_CHANNEL_UNAVAILABLE',
          'SCRIPT_EVENT_INVALID',
          'SCRIPT_CONVERSION_FAILED',
        ),
      );

      expect(toast.error).toHaveBeenCalledTimes(4);
      expect(toast.error).toHaveBeenCalledWith(REPAIR_REFUSED(1), 10_000);
      expect(toast.error).toHaveBeenCalledWith(CHANNEL_REFUSED(1), 10_000);
      expect(toast.error).toHaveBeenCalledWith(EVENT_REFUSED(1), 10_000);
      expect(toast.error).toHaveBeenCalledWith(FAILED_REFUSED, 10_000);
    });

    // A code added to the enum without its own group would fall into the
    // server-log error and point the user the wrong way. This test reads the
    // enum on purpose: it checks the groups cover it.
    it.each(
      Object.values(ScriptUploadProblem).filter(
        (code) => code !== ScriptUploadProblem.ConversionFailed,
      ),
    )('gives %s one error, not the server-log one', async (code) => {
      await clickUpload(refusal(code));

      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(toast.error).not.toHaveBeenCalledWith(FAILED_REFUSED, 10_000);
    });

    it('gives a code it does not know the server-log error', async () => {
      await clickUpload(refusal('SCRIPT_FROM_A_NEWER_SERVER', 'SCRIPT_EVENT_INVALID'));

      expect(toast.error).toHaveBeenCalledTimes(2);
      expect(toast.error).toHaveBeenCalledWith(EVENT_REFUSED(1), 10_000);
      expect(toast.error).toHaveBeenCalledWith(FAILED_REFUSED, 10_000);
    });

    // Nothing was sent, so the controllers keep their copy and no ack comes.
    it("leaves the script's upload status alone", async () => {
      await clickUpload(refusal('SCRIPT_EVENT_INVALID'), uploadedScript());

      expect(toast.error).toHaveBeenCalledWith(EVENT_REFUSED(1), 10_000);
      expect(bodyStatus()).toBe(UploadStatus.UPLOADED);
    });

    it('shows the upload error for a refusal with no readable problem', async () => {
      await clickUpload(axiosError(422, { message: 'script_not_converted', problems: [] }));

      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(toast.error).toHaveBeenCalledWith('Error requesting upload. Check logs.');
    });
  });

  it('does not warn when no span was skipped', async () => {
    await clickUpload({ message: 'success', skipped: [] });

    expect(toast.success).toHaveBeenCalledWith('Script upload started!');
    expect(toast.warning).not.toHaveBeenCalled();
  });
});
