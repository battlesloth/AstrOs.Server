import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { createPinia, setActivePinia } from 'pinia';
import { defineComponent, h } from 'vue';

vi.mock('@/api/apiService', () => ({ default: { post: vi.fn(), get: vi.fn(), put: vi.fn() } }));
// the route ScripterView reads; a test can open a new script ('0')
const route = vi.hoisted(() => ({ params: { id: 'script-1' } }));
vi.mock('vue-router', () => ({
  useRoute: () => route,
  onBeforeRouteLeave: vi.fn(),
}));
vi.mock('@/router', () => ({ default: { push: vi.fn() } }));

import ScripterView from '../ScripterView.vue';
import router from '@/router';
import apiService from '@/api/apiService';
import { onBeforeRouteLeave } from 'vue-router';
import { useScripterStore } from '@/stores/scripter';
import { useLocationStore } from '@/stores/location';
import {
  Location,
  ModuleSubType,
  ModuleType,
  ScriptChannelState,
  ScriptChannelType,
  UploadStatus,
} from '@/enums';
import type {
  BaseChannel,
  ControllerLocation,
  GpioChannel,
  LocationCollection,
  Script,
  ScriptChannel,
} from '@/models';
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
    // A copy, as the API sends: the shared lanes below stay as written when a
    // test's repair rewrites the store's.
    scriptChannels: JSON.parse(JSON.stringify(channels)),
    durationDS: 10,
    playlistCount: 0,
    // as the API sends it
    needsRepair: channels.some((ch) => ch.channelState !== ScriptChannelState.Ok),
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
const loading = (w: VueWrapper) => w.find('[data-testid="loading-modal"]');
const alertModal = (w: VueWrapper) => w.findComponent({ name: 'AstrosAlertModal' });

async function click(w: VueWrapper, testId: string) {
  await w.find(`[data-testid="${testId}"]`).trigger('click');
  await flushPromises();
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
  // clearAllMocks keeps queued Once values: a test that fails before using
  // one would hand it to the next
  for (const fn of Object.values(pixi)) fn.mockReset();
  vi.mocked(apiService.get).mockReset();
  route.params.id = 'script-1';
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
    expect(wrapper.find('[data-testid="repair-wizard"] h2').text()).toBe('Fix “Greeting”');
    expect(wrapper.find('[data-testid="repair-step-heading"]').text()).toBe('Holo light · dome');
    expect(pixi.initializePixi).not.toHaveBeenCalled();
    expect(wrapper.findAllComponents(WriteButtonStub)).toHaveLength(0);
    // the loading modal is gone
    expect(wrapper.findComponent({ name: 'AstrosInterruptModal' }).exists()).toBe(false);
  });

  it('shows the loading modal while the repaired timeline is built, then closes it', async () => {
    const { wrapper } = await mountView([healthy, gone]);
    let finish!: () => void;
    pixi.initializePixi.mockReturnValueOnce(new Promise<void>((r) => (finish = r)));

    await click(wrapper, 'repair-remove');
    await click(wrapper, 'repair-apply');
    expect(loading(wrapper).exists()).toBe(true);
    expect(wrapper.findComponent({ name: 'AstrosInterruptModal' }).props('message')).toBe(
      'scripter_view.initializing',
    );

    finish();
    await flushPromises();
    expect(loading(wrapper).exists()).toBe(false);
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

    const alert = alertModal(wrapper);
    expect(alert.exists()).toBe(true);
    expect(alert.props('title')).toBe('scripter.repair.refused.title');
    expect(alert.props('message')).toBe('scripter.repair.refused.message');
    expect(alert.find('h2').text()).toBe(text.refused.title);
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
    // every choice kept, and Apply off until the summary is entered again
    expect(wrapper.find('[data-testid="repair-summary-choice"]').text()).toBe('Remove, 1 event');
    expect(wrapper.find('[data-testid="repair-apply"]').attributes('disabled')).toBeDefined();
    await click(wrapper, 'repair-back');
    expect(wrapper.find('[data-testid="repair-chosen"]').text()).toBe(
      'Your choice: Remove, 1 event',
    );
  });

  it('logs a refused Apply with every choice and broken channel, for a bug report', async () => {
    const { wrapper, store } = await mountView([healthy, gone]);
    vi.spyOn(store, 'applyRepairs').mockReturnValue({ success: false, error: 'nope' });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    await click(wrapper, 'repair-remove');
    await click(wrapper, 'repair-apply');

    expect(logged).toHaveBeenCalledWith(
      'ScripterView: applyRepairs refused',
      {
        scriptId: 'script-1',
        choices: [{ scriptChannelId: 'lane-gone', action: 'remove' }],
        broken: ['lane-gone'],
      },
      'nope',
    );
    logged.mockRestore();
  });

  it('when the timeline can’t be built after Apply, says so over the repaired script, Save in reach', async () => {
    const { wrapper } = await mountView([healthy, gone]);
    pixi.initializePixi.mockRejectedValueOnce(new Error('webgl lost'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    await click(wrapper, 'repair-remove');
    await click(wrapper, 'repair-apply');

    expect(wizard(wrapper).exists()).toBe(false);
    expect(loading(wrapper).exists()).toBe(false);
    const alert = alertModal(wrapper);
    expect(alert.props('message')).toBe('scripter_view.timeline_failed');
    expect(alert.props('reason')).toBe('webgl lost');
    expect(alert.text()).toContain(enUS.scripter_view.timeline_failed);
    expect(logged).toHaveBeenCalledWith(
      'ScripterView: the timeline could not be built',
      { scriptId: 'script-1' },
      expect.objectContaining({ message: 'webgl lost' }),
    );
    logged.mockRestore();

    // closing it leaves the header, so Save is in reach; a later error
    // doesn't carry this one's reason (every alert sets its own, through showError)
    await click(wrapper, 'modal-close');
    expect(wrapper.findAllComponents(WriteButtonStub)).toHaveLength(2);
    const store = useScripterStore();
    vi.spyOn(store, 'saveScript').mockResolvedValue({ success: false, error: 'boom' });
    await wrapper.findAllComponents(WriteButtonStub)[0]!.trigger('click');
    await flushPromises();
    expect(alertModal(wrapper).props('reason')).toBeUndefined();
    expect(alertModal(wrapper).text()).not.toContain('webgl lost');
  });

  it('a save that fails while the timeline alert is still open shows its own message, without that reason', async () => {
    const { wrapper, store } = await mountView([healthy, gone]);
    pixi.initializePixi.mockRejectedValueOnce(new Error('webgl lost'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await click(wrapper, 'repair-remove');
    await click(wrapper, 'repair-apply');
    expect(alertModal(wrapper).props('reason')).toBe('webgl lost');

    // the alert doesn't trap focus: Save, behind it, can still be pressed
    vi.spyOn(store, 'saveScript').mockResolvedValue({ success: false, error: 'boom' });
    await wrapper.findAllComponents(WriteButtonStub)[0]!.trigger('click');
    await flushPromises();

    expect(alertModal(wrapper).props('message')).toBe('Failed to save script: boom');
    expect(alertModal(wrapper).props('reason')).toBeUndefined();
    // no title of its own: the alert's default
    expect(alertModal(wrapper).props('title')).toBe('modals.alert.title');
  });

  it('when a new script’s timeline can’t be built, says so instead of a loading modal that never closes', async () => {
    route.params.id = '0';
    const store = useScripterStore();
    // a script still in the store, though createNewScript (mocked here) would
    // have let go of it
    store.script = script([healthy]);
    vi.spyOn(store, 'createNewScript').mockResolvedValue({ success: true });
    pixi.initializePixi.mockRejectedValueOnce(new Error('webgl lost'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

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

    // a new script's timeline is empty, whatever script the store still holds
    expect(pixi.initializePixi).toHaveBeenCalledWith([]);
    expect(loading(wrapper).exists()).toBe(false);
    expect(alertModal(wrapper).props('message')).toBe('scripter_view.timeline_failed');
    expect(alertModal(wrapper).props('reason')).toBe('webgl lost');
  });

  it('when the timeline can’t be built on load, says so instead of a loading modal that never closes', async () => {
    pixi.initializePixi.mockRejectedValueOnce(new Error('webgl lost'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { wrapper } = await mountView([healthy]);

    expect(loading(wrapper).exists()).toBe(false);
    expect(alertModal(wrapper).props('message')).toBe('scripter_view.timeline_failed');
    expect(alertModal(wrapper).props('reason')).toBe('webgl lost');
    logged.mockRestore();
  });

  // Every alert sets its own title and reason (showError), so the refused
  // one's can't reach the save failure here, however it was dismissed; the
  // tests after it reach a later error with an earlier alert still open.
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

  it('on Cancel from the summary, goes to /scripts without applying the recorded choices', async () => {
    const { wrapper, store } = await mountView([healthy, gone]);
    const before = JSON.stringify(store.script);
    const applied = vi.spyOn(store, 'applyRepairs');

    await click(wrapper, 'repair-remove');
    await click(wrapper, 'repair-cancel');

    expect(router.push).toHaveBeenCalledWith('/scripts');
    expect(applied).not.toHaveBeenCalled();
    expect(JSON.stringify(store.script)).toBe(before);
  });

  it('on Cancel, goes to /scripts with nothing changed', async () => {
    const { wrapper, store } = await mountView([healthy, gone]);

    await click(wrapper, 'repair-cancel');

    expect(router.push).toHaveBeenCalledWith('/scripts');
    expect(store.script!.scriptChannels.map((c) => c.id)).toEqual(['lane-ok', 'lane-gone']);
    expect(pixi.initializePixi).not.toHaveBeenCalled();
  });

  it('keeps Save and Test out of reach of a broken script a Cancel left in the store, while the next load runs', async () => {
    const store = useScripterStore();
    // Cancel leaves the broken script in the store. The next visit's load
    // (mocked here) lets go of it first; the header's gate holds without that.
    // The loading modal blocks the mouse, not the keyboard. Two broken lanes,
    // so the gate counts any, not exactly one.
    store.script = script([
      healthy,
      gone,
      gpioLane(
        'lane-off',
        ScriptChannelState.Disabled,
        {
          ...lightGpio,
          id: 'gpio-logic',
          channelNumber: 3,
          channelName: 'Logic light',
          enabled: false,
        },
        'Logic light',
      ),
    ]);
    vi.spyOn(store, 'loadScripterData').mockReturnValue(new Promise(() => {}));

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

    expect(loading(wrapper).exists()).toBe(true);
    expect(wrapper.findAllComponents(WriteButtonStub)).toHaveLength(0);
  });

  it('keeps Save and Test out of reach of a broken script still in the store while a new script is created', async () => {
    route.params.id = '0';
    const store = useScripterStore();
    // createNewScript (mocked here) lets go of the earlier script first; the
    // header's gate holds without that. The empty timeline closes the loading
    // modal, so the mouse could reach Save too.
    store.script = script([healthy, gone]);
    vi.spyOn(store, 'createNewScript').mockReturnValue(new Promise(() => {}));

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

    expect(pixi.initializePixi).toHaveBeenCalledWith([]);
    expect(loading(wrapper).exists()).toBe(false);
    expect(wrapper.findAllComponents(WriteButtonStub)).toHaveLength(0);
  });
});

// Loaded through the store's own loadScripterData (the API and locations
// mocked), so the resources and the saved snapshot are real: the wizard's
// targets come from repairTargets, and isDirty drives the leave guard.
describe('ScripterView — the repair wizard, on a real load (T-036)', () => {
  const spare: GpioChannel = {
    ...lightGpio,
    id: 'gpio-spare',
    channelNumber: 2,
    channelName: 'Spare',
  };

  function controllerLocation(id: string, name: Location, gpio: GpioChannel[]): ControllerLocation {
    return {
      id,
      locationName: name,
      description: '',
      configFingerprint: '',
      controller: { id: `ctl-${name}`, name, address: '', fingerprint: '' },
      gpioModule: {
        idx: 0,
        id: `gpio-${name}`,
        name: 'GPIO',
        locationId: id,
        moduleType: ModuleType.GPIO,
        moduleSubType: ModuleSubType.GENERIC_GPIO,
        channels: gpio,
      },
      i2cModules: [],
      uartModules: [],
    } as unknown as ControllerLocation;
  }

  async function mountLoaded(channels: ScriptChannel[]) {
    const collection = {
      bodyModule: controllerLocation('loc-body', Location.BODY, []),
      coreModule: controllerLocation('loc-core', Location.CORE, []),
      domeModule: controllerLocation('loc-dome', Location.DOME, [
        { ...lightGpio, parentId: 'loc-dome' },
        { ...spare, parentId: 'loc-dome' },
      ]),
    } as unknown as LocationCollection;
    const locationStore = useLocationStore();
    vi.spyOn(locationStore, 'loadLocationsFromApi').mockResolvedValue({
      success: true,
      data: collection,
    });
    vi.spyOn(locationStore, 'getLocationCollection').mockReturnValue(collection);
    vi.mocked(apiService.get).mockResolvedValue(JSON.parse(JSON.stringify(script(channels))));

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
    return wrapper;
  }

  // the guard ScripterView registered on this mount
  function leave() {
    const calls = vi.mocked(onBeforeRouteLeave).mock.calls;
    const guard = calls[calls.length - 1]![0] as (
      to: unknown,
      from: unknown,
      next: (v?: boolean) => void,
    ) => void;
    const next = vi.fn();
    guard({}, {}, next);
    return next;
  }

  it('offers the free channel by name and location, and Apply moves the events onto it', async () => {
    const w = await mountLoaded([healthy, gone]);

    const options = w
      .findAll('[data-testid="repair-target-select"] option')
      .filter((o) => o.attributes('value') !== '')
      .map((o) => o.text());
    expect(options).toEqual(['Spare (dome)']);

    await w.find('[data-testid="repair-target-select"]').setValue('gpio-spare');
    await click(w, 'repair-reassign');
    await click(w, 'repair-apply');

    expect(wizard(w).exists()).toBe(false);
    const built = pixi.initializePixi.mock.calls[0]![0] as {
      id: string;
      name: string;
      channelType: ScriptChannelType;
      events: unknown[];
    }[];
    expect(built.find((c) => c.id === 'lane-gone')).toMatchObject({
      name: 'Spare',
      channelType: ScriptChannelType.GPIO,
      events: [expect.objectContaining({ id: 'lane-gone-ev', time: 1 })],
    });
  });

  it('asks before leaving once Apply has changed the script', async () => {
    const w = await mountLoaded([healthy, gone]);
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);

    await click(w, 'repair-remove');
    await click(w, 'repair-apply');
    const next = leave();

    expect(ask).toHaveBeenCalledWith(enUS.scripter_view.unsaved_changes);
    expect(next).toHaveBeenCalledWith(false);
    ask.mockRestore();
  });

  it('leaves without asking from the wizard, before Apply', async () => {
    const w = await mountLoaded([healthy, gone]);
    const ask = vi.spyOn(window, 'confirm');

    await click(w, 'repair-remove');
    await click(w, 'repair-cancel');
    const next = leave();

    expect(router.push).toHaveBeenCalledWith('/scripts');
    expect(ask).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith();
    ask.mockRestore();
  });
});
