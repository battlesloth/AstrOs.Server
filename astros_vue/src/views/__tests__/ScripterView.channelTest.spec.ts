import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { createPinia, setActivePinia } from 'pinia';
import { defineComponent, h } from 'vue';

vi.mock('@/api/apiService', () => ({ default: { post: vi.fn(), get: vi.fn(), put: vi.fn() } }));
vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { id: 'script-1' } }),
  onBeforeRouteLeave: vi.fn(),
}));
vi.mock('@/router', () => ({ default: { push: vi.fn() } }));

const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
vi.mock('@/composables/useToast', () => ({
  useToast: () => ({ ...toast, addToast: vi.fn(), removeToast: vi.fn(), toasts: { value: [] } }),
}));

import apiService from '@/api/apiService';
import ScripterView from '../ScripterView.vue';
import { useScripterStore } from '@/stores/scripter';
import {
  Location,
  ModuleSubType,
  ModuleType,
  ScriptChannelState,
  ScriptChannelType,
  UploadStatus,
} from '@/enums';
import type { GpioChannel, Script } from '@/models';
import { SCRIPTS_TEST_CHANNEL } from '@/api/endpoints';
import enUS from '@/locales/enUS.json';

const apiPost = apiService.post as ReturnType<typeof vi.fn>;
const i18n = createI18n({ legacy: false, locale: 'enUS', messages: { enUS } });

// The timeline is Pixi; the view only calls these on it.
const PixiViewStub = defineComponent({
  name: 'AstrosPixiView',
  emits: ['addChannel', 'removeChannel', 'swapChannel', 'testChannel', 'addEvent', 'editEvent'],
  setup(_, { expose }) {
    expose({ initializePixi: vi.fn(), addChannel: vi.fn(), addEvent: vi.fn() });
    return () => h('div');
  },
});

const LayoutStub = defineComponent({
  name: 'AstrosLayout',
  setup(_, { slots }) {
    return () => h('div', slots.main?.());
  },
});

const gpioChannel: GpioChannel = {
  id: 'module-channel-2',
  parentId: 'gpio-module',
  channelNumber: 4,
  channelName: 'Dome light',
  enabled: true,
  defaultHigh: false,
  moduleType: ModuleType.GPIO,
  moduleSubType: ModuleSubType.GENERIC_GPIO,
};

function script(): Script {
  const status = { date: undefined, value: UploadStatus.NOT_UPLOADED };
  return {
    id: 'script-1',
    scriptName: 'Lights',
    description: '',
    lastSaved: new Date('2026-12-03T00:00:00Z'),
    deploymentStatus: {
      [Location.BODY]: status,
      [Location.CORE]: status,
      [Location.DOME]: status,
      [Location.UNKNOWN]: status,
    },
    scriptChannels: [
      {
        id: 'ch-2',
        scriptId: 'script-1',
        channelType: ScriptChannelType.GPIO,
        parentModuleId: 'gpio-module',
        moduleChannelId: gpioChannel.id,
        moduleChannelType: 'GpioChannel',
        moduleChannel: gpioChannel,
        maxDuration: 0,
        events: {},
        label: null,
        channelState: ScriptChannelState.Ok,
      },
    ],
    durationDS: 0,
    playlistCount: 0,
    needsRepair: false,
  };
}

// What apiService rethrows for a non-2xx answer.
function axiosError(status: number, data?: unknown) {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    isAxiosError: true,
    response: { status, data },
  });
}

let wrapper: VueWrapper | null = null;

// Open the channel's Test dialog and press its Test button, with the direct
// command answering `reply` (an Error rejects, as apiService does for a non-2xx).
async function testChannel(reply: unknown) {
  apiPost.mockImplementation(async (url: string) => {
    if (url !== SCRIPTS_TEST_CHANNEL) throw new Error(`unexpected POST ${url}`);
    if (reply instanceof Error) throw reply;
    return reply;
  });
  const store = useScripterStore();
  vi.spyOn(store, 'loadScripterData').mockImplementation(async () => {
    store.script = script();
    return { success: true };
  });
  // The channel's resource lookup needs the Modules data, which isn't loaded here.
  vi.spyOn(store, 'getChannelTestValue').mockReturnValue({
    locationId: 'dome-location-id',
    moduleId: 'gpio-module',
    moduleChannel: gpioChannel,
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
    channelId: gpioChannel.id,
    channelType: ScriptChannelType.GPIO,
  });

  wrapper = mount(ScripterView, {
    attachTo: document.body,
    global: {
      plugins: [i18n],
      stubs: { AstrosLayout: LayoutStub, AstrosPixiView: PixiViewStub, AstrosWriteButton: true },
    },
  });
  await flushPromises();
  wrapper.findComponent(PixiViewStub).vm.$emit('testChannel', 'ch-2');
  await flushPromises();
  await wrapper.get('[data-testid="save-button"]').trigger('click');
  await flushPromises();
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe('ScripterView channel Test, refused by the firmware gate', () => {
  it('warns once per refused controller, with no error toast', async () => {
    // The reason is written out, not read from the enum: it is a wire code.
    await testChannel(
      axiosError(409, {
        error: 'firmware_below_minimum',
        message: 'below',
        refused: [
          {
            location: 'dome',
            controllerName: 'Ashoka',
            reason: 'firmware_below_minimum',
            firmwareVersion: '1.2.2',
            minimum: '1.3.0',
          },
        ],
      }),
    );

    expect(apiPost).toHaveBeenCalledWith(
      SCRIPTS_TEST_CHANNEL,
      expect.objectContaining({ locationId: 'dome-location-id', channelId: gpioChannel.id }),
    );
    expect(toast.warning.mock.calls).toEqual([
      ['Ashoka: firmware 1.2.2 is older than 1.3.0, update its firmware first', 10_000],
    ]);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('shows the generic error for any other failure', async () => {
    await testChannel(axiosError(500, { message: 'Internal server error' }));

    expect(toast.error).toHaveBeenCalledWith('Failed to send test command.');
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('shows the success toast when the command is sent', async () => {
    await testChannel({ message: 'success' });

    expect(toast.success).toHaveBeenCalledWith('Test command sent successfully.');
    expect(toast.warning).not.toHaveBeenCalled();
  });
});
