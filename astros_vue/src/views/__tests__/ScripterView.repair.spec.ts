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

import ScripterView from '../ScripterView.vue';
import router from '@/router';
import { useScripterStore } from '@/stores/scripter';
import {
  Location,
  ModuleSubType,
  ModuleType,
  ScriptChannelState,
  ScriptChannelType,
  UploadStatus,
} from '@/enums';
import type { BaseChannel, GpioChannel, Script, ScriptChannel } from '@/models';
import enUS from '@/locales/enUS.json';

const i18n = createI18n({ legacy: false, locale: 'enUS', messages: { enUS } });
const text = enUS.scripter.repair;

// The timeline is Pixi; the view only calls these on it.
const pixi = {
  initializePixi: vi.fn(),
  addChannel: vi.fn(),
  removeChannel: vi.fn(),
  swapChannel: vi.fn(),
  addEvent: vi.fn(),
  updateEvent: vi.fn(),
  removeEvent: vi.fn(),
};

const PixiViewStub = defineComponent({
  name: 'AstrosPixiView',
  emits: [
    'addChannel',
    'removeChannel',
    'swapChannel',
    'testChannel',
    'addEvent',
    'removeEvent',
    'editEvent',
  ],
  setup(_, { expose }) {
    expose(pixi);
    return () => h('div');
  },
});

const LayoutStub = defineComponent({
  name: 'AstrosLayout',
  setup(_, { slots }) {
    return () => h('div', slots.main?.());
  },
});

const WriteButtonStub = defineComponent({
  name: 'AstrosWriteButton',
  setup(_, { slots }) {
    return () => h('button', slots.default?.());
  },
});

const PLACEHOLDER: BaseChannel = {
  id: '',
  parentId: '',
  channelName: '',
  enabled: false,
  moduleType: ModuleType.NONE,
  moduleSubType: ModuleSubType.NONE,
};

const lightGpio: GpioChannel = {
  id: 'gpio-light',
  parentId: 'gpio-module',
  channelNumber: 1,
  channelName: 'Dome light',
  enabled: true,
  defaultHigh: false,
  moduleType: ModuleType.GPIO,
  moduleSubType: ModuleSubType.GENERIC_GPIO,
};

function gpioLane(
  id: string,
  channelState: ScriptChannelState,
  moduleChannel: GpioChannel | BaseChannel,
  name: string,
): ScriptChannel {
  return {
    id,
    scriptId: 'script-1',
    channelType: ScriptChannelType.GPIO,
    parentModuleId: 'gpio-module',
    moduleChannelId: moduleChannel.id,
    moduleChannelType: 'GpioChannel',
    moduleChannel,
    maxDuration: 0,
    events: {
      [`${id}-ev`]: {
        id: `${id}-ev`,
        scriptChannel: id,
        moduleType: ModuleType.GPIO,
        moduleSubType: ModuleSubType.GENERIC_GPIO,
        time: 1,
        endTime: null,
        event: { setHigh: true },
      },
    },
    label: { channelName: name, locationName: Location.DOME, moduleName: null },
    channelState,
  };
}

function script(channels: ScriptChannel[]): Script {
  const status = { date: undefined, value: UploadStatus.NOT_UPLOADED };
  return {
    id: 'script-1',
    scriptName: 'Greeting',
    description: '',
    lastSaved: new Date('2026-12-13T00:00:00Z'),
    deploymentStatus: {
      [Location.BODY]: status,
      [Location.CORE]: status,
      [Location.DOME]: status,
      [Location.UNKNOWN]: status,
    },
    scriptChannels: channels,
    durationDS: 10,
    playlistCount: 0,
  };
}

const healthy = gpioLane('lane-ok', ScriptChannelState.Ok, lightGpio, 'Dome light');
const gone = gpioLane('lane-gone', ScriptChannelState.Missing, PLACEHOLDER, 'Holo light');

let wrapper: VueWrapper | null = null;

async function mountView(channels: ScriptChannel[]) {
  const store = useScripterStore();
  vi.spyOn(store, 'loadScripterData').mockImplementation(async () => {
    store.script = script(channels);
    return { success: true };
  });

  wrapper = mount(ScripterView, {
    attachTo: document.body,
    global: {
      plugins: [i18n],
      stubs: {
        AstrosLayout: LayoutStub,
        AstrosPixiView: PixiViewStub,
        AstrosWriteButton: WriteButtonStub,
      },
    },
  });
  await flushPromises();
  return { wrapper, store };
}

const wizard = (w: VueWrapper) => w.find('[data-testid="repair-wizard"]');

async function click(w: VueWrapper, testId: string) {
  await w.find(`[data-testid="${testId}"]`).trigger('click');
  await flushPromises();
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe('ScripterView — the repair wizard (T-036)', () => {
  it('opens a script with no broken channels as before: no wizard, the timeline built', async () => {
    const { wrapper } = await mountView([healthy]);

    expect(wizard(wrapper).exists()).toBe(false);
    expect(pixi.initializePixi).toHaveBeenCalledTimes(1);
    expect(pixi.initializePixi.mock.calls[0]![0].map((c: { id: string }) => c.id)).toEqual([
      'lane-ok',
    ]);
  });

  it('shows the wizard instead of the timeline, with Save and Test out of reach', async () => {
    const { wrapper } = await mountView([healthy, gone]);

    expect(wizard(wrapper).exists()).toBe(true);
    expect(wrapper.find('[data-testid="repair-step-heading"]').text()).toBe('Holo light · dome');
    expect(pixi.initializePixi).not.toHaveBeenCalled();
    expect(wrapper.findAllComponents(WriteButtonStub)).toHaveLength(0);
    // the loading modal is gone
    expect(wrapper.findComponent({ name: 'AstrosInterruptModal' }).exists()).toBe(false);
  });

  it('applies the choices, then builds the timeline from the repaired script', async () => {
    const { wrapper, store } = await mountView([healthy, gone]);

    await click(wrapper, 'repair-remove');
    await click(wrapper, 'repair-apply');

    expect(wizard(wrapper).exists()).toBe(false);
    expect(store.script!.scriptChannels.map((c) => c.id)).toEqual(['lane-ok']);
    expect(pixi.initializePixi).toHaveBeenCalledTimes(1);
    expect(pixi.initializePixi.mock.calls[0]![0].map((c: { id: string }) => c.id)).toEqual([
      'lane-ok',
    ]);
    expect(wrapper.findAllComponents(WriteButtonStub)).toHaveLength(2);
  });

  it('on a refused Apply, shows the message with the store’s reason, and closing it returns to the summary', async () => {
    const { wrapper, store } = await mountView([healthy, gone]);
    const reason = "Channel 'x' isn't free for channel 'lane-gone'.";
    vi.spyOn(store, 'applyRepairs').mockReturnValue({ success: false, error: reason });

    await click(wrapper, 'repair-remove');
    await click(wrapper, 'repair-apply');

    const alert = wrapper.findComponent({ name: 'AstrosAlertModal' });
    expect(alert.exists()).toBe(true);
    expect(alert.text()).toContain(text.refused.title);
    expect(alert.text()).toContain(text.refused.message);
    // the raw reason, kept for bug reports, as the alert's reason line
    expect(alert.props('reason')).toBe(reason);
    expect(alert.text()).toContain(reason);

    await click(wrapper, 'modal-close');

    expect(wrapper.findComponent({ name: 'AstrosAlertModal' }).exists()).toBe(false);
    expect(wizard(wrapper).exists()).toBe(true);
    expect(wrapper.find('[data-testid="repair-step-heading"]').text()).toBe(text.summary.heading);
    expect(router.push).not.toHaveBeenCalled();
    expect(pixi.initializePixi).not.toHaveBeenCalled();
    expect(wrapper.findAllComponents(WriteButtonStub)).toHaveLength(0);
  });

  it('a later error after a refused Apply shows its own title, without the repair’s reason', async () => {
    const { wrapper, store } = await mountView([healthy, gone]);
    const reason = 'refused once';
    // refused once, then the store's own applyRepairs
    vi.spyOn(store, 'applyRepairs').mockReturnValueOnce({ success: false, error: reason });

    await click(wrapper, 'repair-remove');
    await click(wrapper, 'repair-apply');
    await click(wrapper, 'modal-close');
    await click(wrapper, 'repair-back');
    await click(wrapper, 'repair-remove');
    await click(wrapper, 'repair-apply');
    expect(wizard(wrapper).exists()).toBe(false);

    vi.spyOn(store, 'saveScript').mockResolvedValue({ success: false, error: 'boom' });
    await wrapper.findAllComponents(WriteButtonStub)[0]!.trigger('click');
    await flushPromises();

    const alert = wrapper.findComponent({ name: 'AstrosAlertModal' });
    expect(alert.text()).toContain(enUS.modals.alert.title);
    expect(alert.text()).not.toContain(text.refused.title);
    expect(alert.text()).not.toContain(reason);
  });

  it('an Apply that works while the refused alert is still open leaves a later error without the repair’s title or reason', async () => {
    const { wrapper, store } = await mountView([healthy, gone]);
    const reason = 'refused once';
    vi.spyOn(store, 'applyRepairs').mockReturnValueOnce({ success: false, error: reason });

    await click(wrapper, 'repair-remove');
    await click(wrapper, 'repair-apply');
    expect(wrapper.findComponent({ name: 'AstrosAlertModal' }).exists()).toBe(true);
    // the alert doesn't trap focus: the wizard behind it can still apply
    wrapper
      .findComponent({ name: 'AstrosScriptRepairWizard' })
      .vm.$emit('apply', [{ scriptChannelId: 'lane-gone', action: 'remove' }]);
    await flushPromises();
    expect(wizard(wrapper).exists()).toBe(false);

    vi.spyOn(store, 'saveScript').mockResolvedValue({ success: false, error: 'boom' });
    await wrapper.findAllComponents(WriteButtonStub)[0]!.trigger('click');
    await flushPromises();

    const alert = wrapper.findComponent({ name: 'AstrosAlertModal' });
    expect(alert.text()).toContain(enUS.modals.alert.title);
    expect(alert.text()).not.toContain(text.refused.title);
    expect(alert.text()).not.toContain(reason);
  });

  it('on Cancel, goes to /scripts with nothing changed', async () => {
    const { wrapper, store } = await mountView([healthy, gone]);

    await click(wrapper, 'repair-cancel');

    expect(router.push).toHaveBeenCalledWith('/scripts');
    expect(store.script!.scriptChannels.map((c) => c.id)).toEqual(['lane-ok', 'lane-gone']);
    expect(pixi.initializePixi).not.toHaveBeenCalled();
  });
});
