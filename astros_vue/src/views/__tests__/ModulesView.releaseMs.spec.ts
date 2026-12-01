import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { createPinia, setActivePinia } from 'pinia';

vi.mock('@/api/apiService', () => ({ default: { post: vi.fn(), get: vi.fn(), put: vi.fn() } }));

const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
vi.mock('@/composables/useToast', () => ({
  useToast: () => ({ ...toast, addToast: vi.fn(), removeToast: vi.fn(), toasts: { value: [] } }),
}));

// Adding a module fails, to reach the page's other error alert.
vi.mock('@/composables/useModuleManagement', () => ({
  useModuleManagement: () => ({
    addModule: () => {
      throw new Error('add failed');
    },
    removeModule: vi.fn(),
  }),
}));

import apiService from '@/api/apiService';
import ModulesView from '../ModulesView.vue';
import AstrosAlertModal from '@/components/modals/AstrosAlertModal.vue';
import AstrosLoadingModal from '@/components/modals/modules/AstrosLoadingModal.vue';
import AstrosAddModuleModal from '@/components/modals/modules/AstrosAddModuleModal.vue';
import AstrosEspModule from '@/components/modules/AstrosEspModule.vue';
import { useLocationStore } from '@/stores/location';
import { reportInvalidField } from '@/composables/useInvalidFields';
import { ref } from 'vue';
import { Location, ModuleSubType, ModuleType } from '@/enums';
import type { ControllerLocation, MaestroChannel, MaestroModule } from '@/models';
import enUS from '@/locales/enUS.json';

const apiGet = apiService.get as ReturnType<typeof vi.fn>;
const apiPut = apiService.put as ReturnType<typeof vi.fn>;
const i18n = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': enUS } });

function channel(
  channelNumber: number,
  channelName: string,
  releaseMs: number,
  extra: Partial<MaestroChannel> = {},
): MaestroChannel {
  return {
    id: `ch-${channelNumber}`,
    parentId: 'board-1',
    channelNumber,
    channelName,
    enabled: true,
    isServo: true,
    inverted: false,
    minPos: 500,
    maxPos: 2500,
    homePos: 1500,
    releaseMs,
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    ...extra,
  };
}

// Body's Maestro: channels 1–3 hold values the server refuses. Channel 2 is
// digital and channel 3 is disabled and past the channel count, so neither
// shows the field.
function body(): ControllerLocation {
  return {
    id: 'body-id',
    locationName: Location.BODY,
    controller: { id: 'master-id', name: 'master', address: '00:00:00:00:00:00' },
    i2cModules: [],
    uartModules: [
      {
        idx: 1,
        id: 'mod-1',
        name: 'Maestro A',
        locationId: 'body-id',
        moduleType: ModuleType.UART,
        moduleSubType: ModuleSubType.MAESTRO,
        uartChannel: 2,
        baudRate: 115200,
        subModule: {
          boards: [
            {
              id: 'board-1',
              parentId: 'mod-1',
              boardId: 0,
              name: '',
              channelCount: 3,
              channels: [
                channel(0, 'Left Pan', 5000),
                channel(1, 'Right Pan', 200000),
                channel(2, '', 999, { isServo: false }),
                channel(3, 'Spare', 1500.5, { enabled: false }),
              ],
            },
          ],
        },
      },
    ],
  } as unknown as ControllerLocation;
}

// Stands in for the location modules, with one release field per location
// reporting `invalid`.
function fieldsReporting(invalid: boolean) {
  return {
    setup() {
      reportInvalidField(ref(invalid));
      return () => null;
    },
  };
}

function mountView(stubs: Record<string, unknown> = {}): VueWrapper {
  const pinia = createPinia();
  setActivePinia(pinia);
  useLocationStore().setLocation(Location.BODY, body());
  return mount(ModulesView, {
    shallow: true,
    global: {
      plugins: [pinia, i18n],
      stubs: {
        ...stubs,
        AstrosLayout: { template: '<div><slot name="main" /></div>' },
        AstrosWriteButton: {
          emits: ['click'],
          template: '<button @click="$emit(\'click\')"><slot /></button>',
        },
      },
    },
  });
}

function bodyChannels(): MaestroChannel[] {
  const module = useLocationStore().bodyLocation!.uartModules[0]!;
  return (module.subModule as MaestroModule).boards[0]!.channels;
}

const WARNING_MS = 10_000;

describe('ModulesView — a stored release time the server would refuse', () => {
  beforeEach(() => {
    Object.values(toast).forEach((m) => m.mockReset());
    apiGet.mockReset().mockResolvedValue({});
  });

  it('is set to 5.0 s once the locations load, with a warning naming each channel', async () => {
    const wrapper = mountView();

    wrapper.findComponent(AstrosLoadingModal).vm.$emit('loaded', true);
    await flushPromises();

    expect(bodyChannels().map((c) => c.releaseMs)).toEqual([5000, 5000, 5000, 5000]);
    expect(toast.warning.mock.calls).toEqual([
      [
        "Body Module, Maestro A, channel 1 (Right Pan): the stored release time wasn't valid, so it's now 5.0 s. Save to keep it.",
        WARNING_MS,
      ],
      [
        "Body Module, Maestro A, channel 2: the stored release time wasn't valid, so it's now 5.0 s. Save to keep it.",
        WARNING_MS,
      ],
      [
        "Body Module, Maestro A, channel 3 (Spare): the stored release time wasn't valid, so it's now 5.0 s. Save to keep it.",
        WARNING_MS,
      ],
    ]);
  });

  it('changes nothing after a failed load, whose data may be stale', async () => {
    const wrapper = mountView();

    wrapper.findComponent(AstrosLoadingModal).vm.$emit('loaded', false);
    await flushPromises();

    expect(bodyChannels().map((c) => c.releaseMs)).toEqual([5000, 200000, 999, 1500.5]);
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('sends the reset values with the next save', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      apiPut.mockReset().mockResolvedValue({ message: 'success' });
      const wrapper = mountView();
      wrapper.findComponent(AstrosLoadingModal).vm.$emit('loaded', true);
      await flushPromises();

      await wrapper.find('[data-testid="save_module_settings"]').trigger('click');
      await flushPromises();
      await vi.advanceTimersByTimeAsync(1000);
      await flushPromises();

      const body = apiPut.mock.calls[0]![1].bodyModule;
      const channels = body.uartModules[0].subModule.boards[0].channels;
      expect(channels.map((c: MaestroChannel) => c.releaseMs)).toEqual([5000, 5000, 5000, 5000]);
      expect(wrapper.findComponent(AstrosAlertModal).exists()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('warns about nothing when every stored value is accepted', async () => {
    const wrapper = mountView();
    bodyChannels().forEach((c) => (c.releaseMs = 5000));

    wrapper.findComponent(AstrosLoadingModal).vm.$emit('loaded', true);
    await flushPromises();

    expect(toast.warning).not.toHaveBeenCalled();
  });
});

describe('ModulesView — a refused save', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    apiGet.mockReset().mockResolvedValue({});
    apiPut.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function axiosError(status: number, data?: unknown) {
    return Object.assign(new Error(`Request failed with status code ${status}`), {
      isAxiosError: true,
      response: { status, data },
    });
  }

  async function clickSave(failure: Error, wrapper = mountView()) {
    apiPut.mockRejectedValue(failure);
    await flushPromises();
    await wrapper.find('[data-testid="save_module_settings"]').trigger('click');
    await flushPromises();
    await vi.advanceTimersByTimeAsync(1000);
    await flushPromises();
    return wrapper.findComponent(AstrosAlertModal);
  }

  it('lists one message per refused channel', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const position = { location: 'body', moduleIndex: 0, boardIndex: 0 };
    const alert = await clickSave(
      axiosError(400, {
        message: 'invalid_release_ms',
        problems: [
          { code: 'RELEASE_MS_OUT_OF_RANGE', ...position, channelIndex: 1 },
          { code: 'RELEASE_MS_NOT_INTEGER', ...position, channelIndex: 0 },
          { code: 'RELEASE_MS_OUT_OF_RANGE', ...position, channelIndex: 2 },
          { code: 'RELEASE_MS_OUT_OF_RANGE', ...position, channelIndex: 9 },
          {
            code: 'RELEASE_MS_SOMETHING_NEW',
            location: 'tail',
            moduleIndex: 0,
            boardIndex: 0,
            channelIndex: 0,
          },
          { code: 'constructor', ...position, channelIndex: 1 },
        ],
      }),
    );

    expect(alert.props('message')).toBe('module_view.save_refused_release_ms');
    expect(alert.props('details')).toEqual([
      'Body Module, Maestro A, channel 1 (Right Pan): must be from 1.0 to 120.0 s',
      'Body Module, Maestro A, channel 0 (Left Pan): must be a whole number of milliseconds',
      'Body Module, Maestro A, channel 2: must be from 1.0 to 120.0 s',
      // what the page can't fully name, it can't ask to be fixed: reload
      'Body Module: the server refused this release time. Reload the page, then try again.',
      'A Maestro channel: the server refused this release time. Reload the page, then try again.',
      'Body Module, Maestro A, channel 1 (Right Pan): the server refused this release time. Reload the page, then try again.',
    ]);
  });

  it.each([
    ['no problems list', { message: 'invalid_release_ms' }],
    ['no usable entries', { message: 'invalid_release_ms', problems: [null] }],
  ])('says what to do, with no empty list, for a refusal with %s', async (_label, reply) => {
    const alert = await clickSave(axiosError(400, reply));

    expect(alert.props('message')).toBe('module_view.save_refused_release_ms_unlisted');
    expect(alert.props('details')).toEqual([]);
  });

  it('keeps the axios error message for any other failure', async () => {
    const alert = await clickSave(axiosError(500, { message: 'error' }));

    expect(alert.props('message')).toBe('Request failed with status code 500');
    expect(alert.props('details') ?? []).toEqual([]);
  });

  it("doesn't carry the list into the page's next error alert", async () => {
    const wrapper = mountView();
    const refused = await clickSave(
      axiosError(400, {
        message: 'invalid_release_ms',
        problems: [
          {
            code: 'RELEASE_MS_OUT_OF_RANGE',
            location: 'body',
            moduleIndex: 0,
            boardIndex: 0,
            channelIndex: 1,
          },
        ],
      }),
      wrapper,
    );
    expect(refused.props('details')).toHaveLength(1);
    refused.vm.$emit('close');
    await flushPromises();

    wrapper
      .findComponent(AstrosEspModule)
      .vm.$emit('add-module', { locationId: Location.BODY, moduleType: ModuleType.UART });
    await flushPromises();
    wrapper.findComponent(AstrosAddModuleModal).vm.$emit('add', {
      locationId: Location.BODY,
      moduleType: ModuleType.UART,
      moduleSubType: ModuleSubType.MAESTRO,
    });
    await flushPromises();

    const alert = wrapper.findComponent(AstrosAlertModal);
    expect(alert.props('message')).toBe('add failed');
    expect(alert.props('details')).toEqual([]);
  });

  it('refuses to save while a release field shows an error', async () => {
    apiPut.mockResolvedValue({ message: 'success' });
    const wrapper = mountView({ AstrosEspModule: fieldsReporting(true) });
    await flushPromises();

    await wrapper.find('[data-testid="save_module_settings"]').trigger('click');
    await flushPromises();

    expect(apiPut).not.toHaveBeenCalled();
    expect(wrapper.findComponent(AstrosAlertModal).props('message')).toBe(
      'module_view.save_blocked_invalid_release_ms',
    );
  });

  it('saves when every release field is valid', async () => {
    apiPut.mockResolvedValue({ message: 'success' });
    const wrapper = mountView({ AstrosEspModule: fieldsReporting(false) });
    await flushPromises();

    await wrapper.find('[data-testid="save_module_settings"]').trigger('click');
    await flushPromises();
    await vi.advanceTimersByTimeAsync(1000);
    await flushPromises();

    expect(apiPut).toHaveBeenCalledTimes(1);
    expect(wrapper.findComponent(AstrosAlertModal).exists()).toBe(false);
  });
});
