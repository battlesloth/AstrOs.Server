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
import { useScripterStore } from '@/stores/scripter';
import {
  Location,
  ModuleSubType,
  ModuleType,
  ScriptChannelState,
  ScriptChannelType,
  UploadStatus,
} from '@/enums';
import type {
  GpioChannel,
  MaestroChannel,
  RandomMaestroEvent,
  Script,
  ScriptEvent,
} from '@/models';
import enUS from '@/locales/enUS.json';

const i18n = createI18n({ legacy: false, locale: 'enUS', messages: { enUS } });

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

const servoChannel: MaestroChannel = {
  id: 'module-channel-1',
  parentId: 'board-1',
  channelNumber: 3,
  channelName: 'Pie panel',
  enabled: true,
  isServo: true,
  inverted: false,
  minPos: 500,
  maxPos: 2500,
  homePos: 1500,
  releaseMs: 5000,
  moduleType: ModuleType.UART,
  moduleSubType: ModuleSubType.MAESTRO,
};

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

function storedGpioSpan(): ScriptEvent {
  return {
    id: 'span-2',
    scriptChannel: 'ch-2',
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
    time: 30,
    endTime: 35,
    event: { minGapMs: 50, maxGapMs: 400 },
  };
}

function spanPayload(): RandomMaestroEvent {
  return {
    channel: 3,
    isServo: true,
    minGapMs: 250,
    maxGapMs: 1500,
    minPos: 20,
    maxPos: 80,
    minMove: 5,
    maxMove: null,
    minSpeed: 0,
    maxSpeed: 0,
  };
}

function storedSpan(): ScriptEvent {
  return {
    id: 'span-1',
    scriptChannel: 'ch-1',
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    time: 10,
    endTime: 15,
    event: spanPayload(),
  };
}

function script(): Script {
  const status = { date: undefined, value: UploadStatus.NOT_UPLOADED };
  return {
    id: 'script-1',
    scriptName: 'Spans',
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
        id: 'ch-1',
        scriptId: 'script-1',
        channelType: ScriptChannelType.SERVO,
        parentModuleId: 'module-1',
        moduleChannelId: servoChannel.id,
        moduleChannelType: 'MaestroChannel',
        moduleChannel: servoChannel,
        maxDuration: 0,
        events: { 'span-1': storedSpan() },
        label: null,
        channelState: ScriptChannelState.Ok,
      },
      {
        id: 'ch-2',
        scriptId: 'script-1',
        channelType: ScriptChannelType.GPIO,
        parentModuleId: 'gpio-module',
        moduleChannelId: gpioChannel.id,
        moduleChannelType: 'GpioChannel',
        moduleChannel: gpioChannel,
        maxDuration: 0,
        events: { 'span-2': storedGpioSpan() },
        label: null,
        channelState: ScriptChannelState.Ok,
      },
    ],
    durationDS: 150,
    playlistCount: 0,
    needsRepair: false,
  };
}

let wrapper: VueWrapper | null = null;

async function mountView() {
  const store = useScripterStore();
  vi.spyOn(store, 'loadScripterData').mockImplementation(async () => {
    store.script = script();
    return { success: true };
  });

  wrapper = mount(ScripterView, {
    attachTo: document.body,
    global: {
      plugins: [i18n],
      stubs: { AstrosLayout: LayoutStub, AstrosPixiView: PixiViewStub, AstrosWriteButton: true },
    },
  });
  await flushPromises();
  return { wrapper, store };
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe('ScripterView — spans through the servo dialog', () => {
  it("checks a new point against the channel's spans", async () => {
    const { wrapper } = await mountView();
    wrapper.findComponent(PixiViewStub).vm.$emit('addEvent', 'ch-1', 12);
    await flushPromises();

    expect(wrapper.find('#time-error').exists()).toBe(true);
    expect(wrapper.find('[data-testid="save-button"]').attributes('disabled')).toBeDefined();
  });

  it('opens an existing span in Random mode', async () => {
    const { wrapper, store } = await mountView();
    const span = store.script!.scriptChannels[0]!.events['span-1']!;
    wrapper.findComponent(PixiViewStub).vm.$emit('editEvent', span);
    await flushPromises();

    expect((wrapper.find('#servo-event-mode-random').element as HTMLInputElement).checked).toBe(
      true,
    );
    expect((wrapper.find('#span-end').element as HTMLInputElement).value).toBe('15');
    // The span is on its channel too: the checks skip it.
    expect(wrapper.findAll('[role="alert"]')).toHaveLength(0);
  });

  it('adds a new span to the store and the timeline like a point event', async () => {
    const { wrapper, store } = await mountView();
    wrapper.findComponent(PixiViewStub).vm.$emit('addEvent', 'ch-1', 20);
    await flushPromises();

    await wrapper.find('#servo-event-mode-random').setValue(true);
    await wrapper.find('[data-testid="save-button"]').trigger('click');
    await flushPromises();

    const events = Object.values(store.script!.scriptChannels[0]!.events);
    const added = events.find((e) => e.id !== 'span-1')!;
    expect(added.time).toBe(20);
    expect(added.endTime).toBe(25);
    expect((added.event as RandomMaestroEvent).minGapMs).toBe(100);
    expect(pixi.addEvent).toHaveBeenCalledWith(added, ScriptChannelType.SERVO);
    expect(wrapper.find('#span-start').exists()).toBe(false);
  });

  it('saves an edited span into the store and redraws its box', async () => {
    const { wrapper, store } = await mountView();
    const span = store.script!.scriptChannels[0]!.events['span-1']!;
    wrapper.findComponent(PixiViewStub).vm.$emit('editEvent', span);
    await flushPromises();

    await wrapper.find('#span-end').setValue('13');
    await wrapper.find('[data-testid="save-button"]').trigger('click');
    await flushPromises();

    const stored = store.script!.scriptChannels[0]!.events['span-1']!;
    expect(stored.time).toBe(10);
    expect(stored.endTime).toBe(13);
    expect(stored.event).toEqual({ ...spanPayload(), channel: -1 });
    expect(pixi.updateEvent).toHaveBeenCalledWith('ch-1', 'span-1');
  });

  it('Close leaves the stored span as it was', async () => {
    const { wrapper, store } = await mountView();
    const span = store.script!.scriptChannels[0]!.events['span-1']!;
    wrapper.findComponent(PixiViewStub).vm.$emit('editEvent', span);
    await flushPromises();
    await wrapper.find('#span-end').setValue('13');

    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Close')!
      .trigger('click');
    await flushPromises();

    const stored = store.script!.scriptChannels[0]!.events['span-1']!;
    expect(stored.endTime).toBe(15);
    expect(stored.event).toEqual(spanPayload());
    expect(wrapper.find('#span-start').exists()).toBe(false);
  });
});

describe('ScripterView — spans through the GPIO dialog', () => {
  it("checks a new point against the channel's spans", async () => {
    const { wrapper } = await mountView();
    wrapper.findComponent(PixiViewStub).vm.$emit('addEvent', 'ch-2', 32);
    await flushPromises();

    expect(wrapper.find('#time-error').exists()).toBe(true);
  });

  it("doesn't check a point against another channel's spans", async () => {
    const { wrapper } = await mountView();
    wrapper.findComponent(PixiViewStub).vm.$emit('addEvent', 'ch-2', 12);
    await flushPromises();

    expect(wrapper.find('#time-error').exists()).toBe(false);
  });
});
