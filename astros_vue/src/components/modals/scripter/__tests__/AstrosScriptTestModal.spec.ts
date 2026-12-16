import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia, type Pinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import enUS from '@/locales/enUS.json';

vi.mock('@/api/apiService', () => ({
  default: {
    get: vi.fn(),
    put: vi.fn(),
    post: vi.fn(),
  },
}));

const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
vi.mock('@/composables/useToast', () => ({
  useToast: () => ({ ...toast, addToast: vi.fn(), removeToast: vi.fn(), toasts: { value: [] } }),
}));

import apiService from '@/api/apiService';
import AstrosScriptTestModal from '../AstrosScriptTestModal.vue';
import { useScripterStore } from '@/stores/scripter';
import { useLocationStore } from '@/stores/location';
import { Location, UploadStatus } from '@/enums';
import { TransmissionStatus } from '@/enums/transmissionStatus';
import { SCRIPTS_RUN, SCRIPTS_UPLOAD } from '@/api/endpoints';
import { WebsocketMessageType } from '@/enums/WebsocketMessageType';
import type { ControllerLocation, Script, ScriptStatus } from '@/models';
import type { GpioModule } from '@/models/controllers/modules/gpio/gpioModule';

const apiGet = apiService.get as ReturnType<typeof vi.fn>;

function createTestI18n() {
  return createI18n({
    legacy: false,
    locale: 'enUS',
    fallbackLocale: 'enUS',
    messages: { enUS },
  });
}

const SCRIPT_ID = 's1';
const PRIOR_DEPLOY_DATE = new Date('2026-05-31T17:38:58.000Z');

function makeScript(deploymentStatus: Script['deploymentStatus']): Script {
  return {
    id: SCRIPT_ID,
    scriptName: 'Servo Test',
    description: '',
    lastSaved: PRIOR_DEPLOY_DATE,
    durationDS: 8,
    playlistCount: 0,
    needsRepair: false,
    deploymentStatus,
    scriptChannels: [],
  };
}

// A location with a controller address counts as "assigned" to the modal.
function makeLocation(name: Location, address: string): ControllerLocation {
  return {
    id: `${name}-location-id`,
    locationName: name,
    description: '',
    configFingerprint: '',
    controller: { id: `${name}-controller`, name: `${name} controller`, address, fingerprint: '' },
    // The modal reads only controller.address; the module trees are never touched.
    gpioModule: undefined as unknown as GpioModule,
    i2cModules: [],
    uartModules: [],
  };
}

// What the HTTP payload carries for a script that was uploaded on an earlier occasion.
function priorUpload() {
  return { value: UploadStatus.UPLOADED, date: PRIOR_DEPLOY_DATE };
}

// The map createNewScript() seeds: a NOT_UPLOADED entry for every Location member.
function newScriptMap(): Script['deploymentStatus'] {
  return {
    [Location.BODY]: { value: UploadStatus.NOT_UPLOADED, date: undefined },
    [Location.CORE]: { value: UploadStatus.NOT_UPLOADED, date: undefined },
    [Location.DOME]: { value: UploadStatus.NOT_UPLOADED, date: undefined },
    [Location.UNKNOWN]: { value: UploadStatus.NOT_UPLOADED, date: undefined },
  };
}

// Simulate the WS ScriptStatus message the server sends when a controller acks
// an upload. On the wire `status` carries the API's TransmissionStatus number
// (pinned contract, see T-002), so mirror that rather than an UploadStatus.
// `date` is a Date here; on the wire it is an ISO string, which nothing in the
// modal reads.
function ack(
  store: ReturnType<typeof useScripterStore>,
  location: Location,
  status: TransmissionStatus = TransmissionStatus.SUCCESS,
) {
  store.updateScriptStatus({
    type: WebsocketMessageType.SCRIPT,
    success: true,
    message: '',
    scriptId: SCRIPT_ID,
    locationId: location,
    status: status as unknown as UploadStatus,
    date: new Date(),
  } satisfies ScriptStatus);
}

describe('AstrosScriptTestModal', () => {
  let pinia: Pinia;
  let scripterStore: ReturnType<typeof useScripterStore>;
  let locationStore: ReturnType<typeof useLocationStore>;

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    apiGet.mockReset();
    apiGet.mockResolvedValue(undefined);
    Object.values(toast).forEach((fn) => fn.mockReset());

    scripterStore = useScripterStore();
    locationStore = useLocationStore();
    locationStore.bodyLocation = makeLocation(Location.BODY, '00:11:22:33:44:01');
    locationStore.coreLocation = makeLocation(Location.CORE, '00:11:22:33:44:02');
    // dome intentionally left unassigned (no controller)
  });

  function mountModal() {
    return mount(AstrosScriptTestModal, {
      props: { scriptId: SCRIPT_ID },
      global: { plugins: [createTestI18n(), pinia] },
    });
  }

  it('mounts when the loaded script already carries deployment entries', async () => {
    scripterStore.script = makeScript({
      [Location.BODY]: priorUpload(),
      [Location.CORE]: priorUpload(),
    });

    const wrapper = mountModal();
    await flushPromises();

    expect(wrapper.text()).toContain('Script Test');
  });

  it('keeps Run disabled until every assigned location acks, ignoring prior deployment entries', async () => {
    scripterStore.script = makeScript({
      [Location.BODY]: priorUpload(),
      [Location.CORE]: priorUpload(),
    });

    const wrapper = mountModal();
    await flushPromises();
    const runButton = () => wrapper.get('[data-testid="run-button"]');

    expect(runButton().attributes('disabled')).toBeDefined();
    expect(wrapper.text()).toContain('Body: Uploading');
    expect(wrapper.text()).toContain('Core: Uploading');

    ack(scripterStore, Location.BODY);
    await flushPromises();

    expect(wrapper.text()).toContain('Body: Success');
    expect(wrapper.text()).toContain('Core: Uploading');
    expect(runButton().attributes('disabled')).toBeDefined();

    ack(scripterStore, Location.CORE);
    await flushPromises();

    expect(wrapper.text()).toContain('Upload Complete.');
    expect(runButton().attributes('disabled')).toBeUndefined();
  });

  it('marks the assigned locations UPLOADING in the scripter store before requesting the upload', async () => {
    scripterStore.script = makeScript({
      [Location.BODY]: priorUpload(),
      [Location.CORE]: priorUpload(),
    });
    let statusAtUpload: Script['deploymentStatus'] | undefined;
    apiGet.mockImplementation(async () => {
      statusAtUpload = JSON.parse(JSON.stringify(scripterStore.script?.deploymentStatus));
    });

    mountModal();
    await flushPromises();

    expect(apiGet).toHaveBeenCalledWith(SCRIPTS_UPLOAD, { id: SCRIPT_ID });
    expect(statusAtUpload?.[Location.BODY]?.value).toBe(UploadStatus.UPLOADING);
    expect(statusAtUpload?.[Location.CORE]?.value).toBe(UploadStatus.UPLOADING);
    expect(statusAtUpload?.[Location.DOME]).toBeUndefined();
  });

  it('warns with the count when the server skipped random spans', async () => {
    scripterStore.script = makeScript({});
    apiGet.mockResolvedValue({
      message: 'success',
      skipped: [{ eventId: 'e1', scriptChannelId: 'c1', reason: 'SPAN_CHANNEL_NOT_FOUND' }],
    });

    mountModal();
    await flushPromises();

    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith(
      "1 random span(s) won't play: their channel is disabled or can't be found. Check the Modules page",
      10_000,
    );
  });

  // The store answers a failed request with { success: false } rather than
  // throwing (a 500 when serial is down, a 503, a 423 flash lock).
  it('shows Failed and no warning when the upload request fails', async () => {
    scripterStore.script = makeScript({});
    apiGet.mockRejectedValue(new Error('Request failed with status code 500'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const wrapper = mountModal();
    await flushPromises();

    expect(wrapper.text()).toContain('Body: Failed');
    expect(wrapper.text()).toContain('Core: Failed');
    // dome has no controller here: it was never uploading
    expect(wrapper.text()).toContain('Dome: Not Assigned');
    expect(wrapper.text()).not.toContain('Uploading');
    expect(wrapper.get('[data-testid="run-button"]').attributes('disabled')).toBeDefined();
    expect(toast.warning).not.toHaveBeenCalled();
    // the Failed captions say it; only a refusal adds an error (T-026)
    expect(toast.error).not.toHaveBeenCalled();
  });

  // T-026: the server refuses a script it can't fully convert, and posts
  // nothing, so no ack follows.
  it('shows Failed and the refusal error when the server refuses the script', async () => {
    scripterStore.script = makeScript({});
    apiGet.mockRejectedValue(
      Object.assign(new Error('Request failed with status code 422'), {
        isAxiosError: true,
        response: {
          status: 422,
          data: {
            message: 'script_not_converted',
            problems: [{ code: 'SCRIPT_EVENT_INVALID', eventId: 'e1', scriptChannelId: 'c1' }],
          },
        },
      }),
    );
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const wrapper = mountModal();
    await flushPromises();

    expect(wrapper.text()).toContain('Body: Failed');
    expect(wrapper.text()).toContain('Core: Failed');
    expect(wrapper.text()).toContain('Dome: Not Assigned');
    expect(wrapper.text()).not.toContain('Uploading');
    expect(wrapper.get('[data-testid="run-button"]').attributes('disabled')).toBeDefined();
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(
      'Script not uploaded: 1 event(s) are incomplete. Open the script to fix them',
      10_000,
    );
  });

  // T-037: from the scripter only a stale tab reaches it (the wizard repairs
  // every channel before Test), but the modal shows the refusal as the Scripts
  // page does.
  it('shows the repair error when the server refuses a script that needs repair', async () => {
    scripterStore.script = makeScript({});
    apiGet.mockRejectedValue(
      Object.assign(new Error('Request failed with status code 422'), {
        isAxiosError: true,
        response: {
          status: 422,
          data: {
            message: 'script_not_converted',
            problems: [
              { code: 'SCRIPT_CHANNEL_NEEDS_REPAIR', eventId: null, scriptChannelId: 'c1' },
            ],
          },
        },
      }),
    );
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const wrapper = mountModal();
    await flushPromises();

    expect(wrapper.text()).toContain('Body: Failed');
    expect(wrapper.get('[data-testid="run-button"]').attributes('disabled')).toBeDefined();
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(
      'Script not uploaded: 1 channel(s) were deleted or changed type. Open the script to fix it',
      10_000,
    );
  });

  // A late ack (from a cancelled earlier run, or a request that failed after
  // the server posted) must not turn a failed run into "Upload Complete." with
  // Run enabled: the sum check would count FAILED as done.
  it('keeps Failed and Run disabled when acks arrive after a failed upload', async () => {
    scripterStore.script = makeScript({});
    apiGet.mockRejectedValue(new Error('Request failed with status code 500'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const wrapper = mountModal();
    await flushPromises();
    ack(scripterStore, Location.BODY);
    ack(scripterStore, Location.CORE);
    await flushPromises();

    expect(wrapper.text()).toContain('Body: Failed');
    expect(wrapper.text()).toContain('Core: Failed');
    expect(wrapper.text()).not.toContain('Upload Complete.');
    expect(wrapper.get('[data-testid="run-button"]').attributes('disabled')).toBeDefined();
  });

  // The other order (PR #145 review): every assigned location acks while the
  // request is still pending, so the watcher has already enabled Run, and then
  // the request fails. Acks carry no run id, so a stale ack from a cancelled
  // earlier run can do this even when the server posted nothing.
  it('disables Run again when the upload fails after every assigned location acked', async () => {
    scripterStore.script = makeScript({});
    let rejectUpload!: (err: Error) => void;
    apiGet.mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectUpload = reject;
        }),
    );
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const wrapper = mountModal();
    await flushPromises();
    const runButton = () => wrapper.get('[data-testid="run-button"]');
    ack(scripterStore, Location.BODY);
    ack(scripterStore, Location.CORE);
    await flushPromises();
    // Precondition: the acks alone completed the run and enabled Run while the
    // request was pending.
    expect(wrapper.text()).toContain('Upload Complete.');
    expect(runButton().attributes('disabled')).toBeUndefined();

    rejectUpload(new Error('Request failed with status code 500'));
    await flushPromises();

    expect(wrapper.text()).toContain('Body: Failed');
    expect(wrapper.text()).toContain('Core: Failed');
    expect(wrapper.text()).not.toContain('Upload Complete.');
    expect(runButton().attributes('disabled')).toBeDefined();
  });

  it('does not warn when no span was skipped', async () => {
    scripterStore.script = makeScript({});
    apiGet.mockResolvedValue({ message: 'success', skipped: [] });

    mountModal();
    await flushPromises();

    expect(apiGet).toHaveBeenCalledWith(SCRIPTS_UPLOAD, { id: SCRIPT_ID });
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('shows Not Assigned for a location without a controller and does not wait for it', async () => {
    scripterStore.script = makeScript({});

    const wrapper = mountModal();
    await flushPromises();

    expect(wrapper.text()).toContain('Dome: Not Assigned');

    ack(scripterStore, Location.BODY);
    ack(scripterStore, Location.CORE);
    await flushPromises();

    expect(wrapper.text()).toContain('Upload Complete.');
    expect(wrapper.get('[data-testid="run-button"]').attributes('disabled')).toBeUndefined();
  });

  it('starts gated when every location carries an entry (new script map)', async () => {
    scripterStore.script = makeScript(newScriptMap());

    const wrapper = mountModal();
    await flushPromises();

    expect(wrapper.text()).toContain('Uploading script...');
    expect(wrapper.text()).not.toContain('Upload Complete.');
    expect(wrapper.text()).toContain('Body: Uploading');
    expect(wrapper.text()).toContain('Core: Uploading');
    expect(wrapper.text()).toContain('Dome: Not Assigned');
    expect(wrapper.get('[data-testid="run-button"]').attributes('disabled')).toBeDefined();
  });

  it('starts gated when all three locations were uploaded before and dome is unassigned', async () => {
    scripterStore.script = makeScript({
      [Location.BODY]: priorUpload(),
      [Location.CORE]: priorUpload(),
      [Location.DOME]: priorUpload(),
    });

    const wrapper = mountModal();
    await flushPromises();

    expect(wrapper.text()).toContain('Uploading script...');
    expect(wrapper.text()).toContain('Dome: Not Assigned');
    expect(wrapper.get('[data-testid="run-button"]').attributes('disabled')).toBeDefined();
  });

  it('waits for all three acks when dome is assigned too', async () => {
    locationStore.domeLocation = makeLocation(Location.DOME, '00:11:22:33:44:03');
    scripterStore.script = makeScript({
      [Location.BODY]: priorUpload(),
      [Location.CORE]: priorUpload(),
      [Location.DOME]: priorUpload(),
    });

    const wrapper = mountModal();
    await flushPromises();
    const runButton = () => wrapper.get('[data-testid="run-button"]');

    expect(runButton().attributes('disabled')).toBeDefined();
    expect(wrapper.text()).toContain('Dome: Uploading');

    ack(scripterStore, Location.BODY);
    ack(scripterStore, Location.CORE);
    await flushPromises();

    expect(wrapper.text()).toContain('Dome: Uploading');
    expect(runButton().attributes('disabled')).toBeDefined();

    ack(scripterStore, Location.DOME);
    await flushPromises();

    expect(wrapper.text()).toContain('Upload Complete.');
    expect(runButton().attributes('disabled')).toBeUndefined();
  });

  it('shows Failed for a location whose ack reports failure', async () => {
    scripterStore.script = makeScript({});

    const wrapper = mountModal();
    await flushPromises();

    ack(scripterStore, Location.BODY, TransmissionStatus.FAILED);
    await flushPromises();

    expect(wrapper.text()).toContain('Body: Failed');
  });

  it.todo(
    'keeps Run disabled when an assigned location fails (Backlog: sum-based completion check)',
  );

  it('reports Failed and requests no upload when no scriptId is given', async () => {
    scripterStore.script = makeScript({});

    const wrapper = mount(AstrosScriptTestModal, {
      props: { scriptId: undefined },
      global: { plugins: [createTestI18n(), pinia] },
    });
    await flushPromises();

    expect(wrapper.text()).toContain('Body: Failed');
    expect(wrapper.text()).toContain('Core: Failed');
    expect(wrapper.text()).not.toContain('Uploading');
    expect(apiGet).not.toHaveBeenCalled();
  });

  it('starts gated again on a second Test of the same script', async () => {
    scripterStore.script = makeScript({});

    const first = mountModal();
    await flushPromises();
    ack(scripterStore, Location.BODY);
    ack(scripterStore, Location.CORE);
    await flushPromises();
    expect(first.get('[data-testid="run-button"]').attributes('disabled')).toBeUndefined();
    first.unmount();

    const second = mountModal();
    await flushPromises();

    expect(second.text()).toContain('Uploading script...');
    expect(second.text()).toContain('Body: Uploading');
    expect(second.text()).toContain('Core: Uploading');
    expect(second.get('[data-testid="run-button"]').attributes('disabled')).toBeDefined();
    expect(apiGet).toHaveBeenCalledTimes(2);
  });

  // T-040: the server refuses an upload or run while a controller reports
  // firmware below the minimum, and sends nothing.
  describe('refused by the firmware gate', () => {
    // The reason is written out, not read from the enum: it is a wire code.
    const refusal = Object.assign(new Error('Request failed with status code 409'), {
      isAxiosError: true,
      response: {
        status: 409,
        data: {
          error: 'firmware_below_minimum',
          message: 'below',
          refused: [
            {
              location: 'core',
              controllerName: 'Ashoka',
              reason: 'firmware_below_minimum',
              firmwareVersion: '1.2.2',
              minimum: '1.3.0',
            },
          ],
        },
      },
    });
    const CORE_TEXT = 'Ashoka: firmware 1.2.2 is older than 1.3.0, update its firmware first';

    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('Upload shows Failed and warns once per refused controller', async () => {
      scripterStore.script = makeScript({});
      apiGet.mockRejectedValue(refusal);

      const wrapper = mountModal();
      await flushPromises();

      expect(wrapper.text()).toContain('Body: Failed');
      expect(wrapper.text()).toContain('Core: Failed');
      expect(wrapper.get('[data-testid="run-button"]').attributes('disabled')).toBeDefined();
      expect(toast.warning.mock.calls).toEqual([[CORE_TEXT, 10_000]]);
      expect(toast.error).not.toHaveBeenCalled();
    });

    // Upload, ack both assigned locations, then press Run with `runReply`.
    async function pressRun(runReply: Error) {
      scripterStore.script = makeScript({});
      apiGet.mockImplementation(async (url: string) => {
        if (url === SCRIPTS_RUN) throw runReply;
        return { message: 'success', skipped: [] };
      });
      const wrapper = mountModal();
      await flushPromises();
      ack(scripterStore, Location.BODY);
      ack(scripterStore, Location.CORE);
      await flushPromises();
      await wrapper.get('[data-testid="run-button"]').trigger('click');
      await flushPromises();
      return wrapper;
    }

    it('Run warns once per refused controller and closes', async () => {
      const wrapper = await pressRun(refusal);

      expect(apiGet).toHaveBeenCalledWith(SCRIPTS_RUN, { id: SCRIPT_ID });
      expect(toast.warning.mock.calls).toEqual([[CORE_TEXT, 10_000]]);
      expect(toast.error).not.toHaveBeenCalled();
      expect(wrapper.emitted('close')).toHaveLength(1);
    });

    // As before T-041: Run shows nothing for any other failure.
    it('Run still closes without a toast for any other failure', async () => {
      const wrapper = await pressRun(new Error('Request failed with status code 500'));

      expect(toast.warning).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
      expect(wrapper.emitted('close')).toHaveLength(1);
    });
  });
});
