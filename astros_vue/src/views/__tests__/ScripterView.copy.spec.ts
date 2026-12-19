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
import { useToast } from '@/composables/useToast';
import { ModuleSubType, ModuleType, ScriptChannelState, ScriptChannelType } from '@/enums';
import type { GpioChannel, MaestroChannel, Script, ScriptChannel, ScriptEvent } from '@/models';
import enUS from '@/locales/enUS.json';

const i18n = createI18n({ legacy: false, locale: 'enUS', messages: { enUS } });

// The timeline is Pixi; the view only calls these on it.
const pixi = {
  initializePixi: vi.fn(),
  // whether the lane has a row to draw the event on
  addEvent: vi.fn((_event: ScriptEvent, _type: ScriptChannelType): boolean => true),
  removeEvent: vi.fn(),
  updateEvent: vi.fn(),
};

const PixiViewStub = defineComponent({
  name: 'AstrosPixiView',
  emits: ['addEvent', 'editEvent', 'eventMenu'],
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

function gpioPoint(id: string, lane: string, time: number): ScriptEvent {
  return {
    id,
    scriptChannel: lane,
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
    time,
    endTime: null,
    event: { setHigh: true },
  };
}

function servoSpan(id: string, lane: string, time: number, endTime: number): ScriptEvent {
  return {
    id,
    scriptChannel: lane,
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    time,
    endTime,
    event: {
      channel: 1,
      isServo: true,
      minGapMs: 250,
      maxGapMs: 1500,
      minPos: 20,
      maxPos: 80,
      minMove: 5,
      maxMove: null,
      minSpeed: 20,
      maxSpeed: 60,
    },
  };
}

function servoLane(id: string, name: string, events: ScriptEvent[] = []): ScriptChannel {
  const moduleChannel: MaestroChannel = {
    id: `module-${id}`,
    parentId: 'board',
    channelNumber: 1,
    channelName: name,
    enabled: true,
    isServo: true,
    minPos: 500,
    maxPos: 2500,
    homePos: 1500,
    inverted: false,
    releaseMs: 0,
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
  };
  return {
    ...gpioLane(id, name, events),
    channelType: ScriptChannelType.SERVO,
    moduleChannelId: moduleChannel.id,
    moduleChannelType: 'MaestroChannel',
    moduleChannel,
  };
}

function gpioLane(id: string, name: string, events: ScriptEvent[] = []): ScriptChannel {
  const moduleChannel: GpioChannel = {
    id: `module-${id}`,
    parentId: 'gpio-module',
    channelNumber: 1,
    channelName: name,
    enabled: true,
    defaultHigh: false,
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
  };
  return {
    id,
    scriptId: 'script-1',
    channelType: ScriptChannelType.GPIO,
    parentModuleId: 'gpio-module',
    moduleChannelId: moduleChannel.id,
    moduleChannelType: 'GpioChannel',
    moduleChannel,
    maxDuration: 0,
    events: Object.fromEntries(events.map((e) => [e.id, e])),
    label: null,
    channelState: ScriptChannelState.Ok,
  };
}

function script(): Script {
  return {
    id: 'script-1',
    scriptName: 'Copy',
    description: '',
    lastSaved: new Date('2026-12-03T00:00:00Z'),
    deploymentStatus: {},
    scriptChannels: [
      gpioLane('l-1', 'Holo light', [gpioPoint('e', 'l-1', 12.5)]),
      gpioLane('l-2', 'Dome light'),
      gpioLane('l-3', 'Body light'),
      gpioLane('l-4', 'Core light', [gpioPoint('there', 'l-4', 12.5)]),
      gpioLane('l-5', 'Leg light'),
      servoLane('s-1', 'Pan', [servoSpan('span', 's-1', 10, 15)]),
      servoLane('s-2', 'Tilt'),
      servoLane('s-3', 'Roll', [{ ...servoSpan('in', 's-3', 14, 16) }]),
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
  return { view: wrapper, store };
}

async function rightClick(view: VueWrapper, event: ScriptEvent, at = { x: 300, y: 200 }) {
  view.findComponent(PixiViewStub).vm.$emit('eventMenu', event, at);
  await flushPromises();
}

const menu = (view: VueWrapper) => view.find('[role="menu"]');
const dialog = (view: VueWrapper) => view.find('[data-testid="copy-event-modal"]');

const press = (type: string) => document.body.dispatchEvent(new Event(type, { bubbles: true }));
const tick = () => new Promise((resolve) => setTimeout(resolve));
const editors = (view: VueWrapper) => view.findAll('dialog').length;

async function openDialog(laneId = 'l-1', eventId = 'e') {
  const { view, store } = await mountView();
  await rightClick(view, store.getChannel(laneId)!.events[eventId]!);
  await menu(view).get('[role="menuitem"]').trigger('click');
  return { view, store };
}

const { toasts } = useToast();

beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
  toasts.value = [];
  // jsdom has no modal dialogs
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
});

describe('ScripterView — copying an event to other channels (T-049)', () => {
  it('opens the event menu where the timeline says, and closes it without a dialog', async () => {
    const { view, store } = await mountView();
    expect(menu(view).exists()).toBe(false);

    await rightClick(view, store.script!.scriptChannels[0]!.events['e']!, { x: 300, y: 200 });
    expect(menu(view).attributes('style')).toContain('left: 300px; top: 200px;');

    await menu(view).trigger('keydown', { key: 'Escape' });
    expect(menu(view).exists()).toBe(false);
    expect(dialog(view).exists()).toBe(false);
  });

  // Pixi sends a click on the timeline from its pointerup listener.
  it('a click that closes the menu does only that, and the next one works', async () => {
    const { view, store } = await mountView();
    const event = store.script!.scriptChannels[0]!.events['e']!;
    const pixiView = view.findComponent(PixiViewStub).vm;
    const click = async (tap: () => void) => {
      press('pointerdown');
      await flushPromises();
      window.addEventListener('pointerup', tap, { once: true });
      press('pointerup');
      await tick();
    };

    await rightClick(view, event);
    await click(() => pixiView.$emit('addEvent', 'l-2', 5));
    expect(menu(view).exists()).toBe(false);
    expect(editors(view)).toBe(0);

    await rightClick(view, event);
    await click(() => pixiView.$emit('editEvent', event));
    expect(menu(view).exists()).toBe(false);
    expect(editors(view)).toBe(0);

    await click(() => pixiView.$emit('editEvent', event));
    expect(editors(view)).toBe(1);
  });

  // The browser's menu, or another window, can take the release; a touch can
  // be cancelled.
  it.each([
    ['whose release never came', () => press('pointerdown')],
    ['that was cancelled', () => press('pointercancel')],
  ])('a closing press %s doesn’t swallow the next click', async (_name, then) => {
    const { view, store } = await mountView();
    const event = store.script!.scriptChannels[0]!.events['e']!;
    await rightClick(view, event);
    press('pointerdown');
    await flushPromises();

    then();
    await tick();
    view.findComponent(PixiViewStub).vm.$emit('editEvent', event);
    await flushPromises();

    expect(editors(view)).toBe(1);
  });

  // Left by the keyboard or Back, with the release never seen.
  it('leaving the page ends a closing press, and its window listeners with it', async () => {
    const { view, store } = await mountView();
    await rightClick(view, store.script!.scriptChannels[0]!.events['e']!);
    const listen = vi.spyOn(window, 'addEventListener');
    press('pointerdown');
    await flushPromises();
    const held = listen.mock.calls.map(([type, , options]) => ({
      type,
      signal: (options as AddEventListenerOptions).signal!,
    }));
    expect(held.map(({ type }) => type)).toEqual(['pointerdown', 'pointerup', 'pointercancel']);
    expect(held.map(({ signal }) => signal.aborted)).toEqual([false, false, false]);

    view.unmount();

    expect(held.map(({ signal }) => signal.aborted)).toEqual([true, true, true]);
  });

  it('a menu closed with Escape doesn’t swallow the next click', async () => {
    const { view, store } = await mountView();
    const event = store.script!.scriptChannels[0]!.events['e']!;
    await rightClick(view, event);
    await menu(view).trigger('keydown', { key: 'Escape' });

    view.findComponent(PixiViewStub).vm.$emit('editEvent', event);
    await flushPromises();

    expect(editors(view)).toBe(1);
  });

  it('closes the menu when an alert opens over it, as a failed save does', async () => {
    const { view, store } = await mountView();
    vi.spyOn(store, 'saveScript').mockResolvedValue({ success: false, error: 'no' });
    await rightClick(view, store.script!.scriptChannels[0]!.events['e']!);

    await view.findAll('astros-write-button-stub')[0]!.trigger('click');
    await flushPromises();

    expect(view.find('[role="alertdialog"]').exists()).toBe(true);
    expect(menu(view).exists()).toBe(false);
  });

  it('moves the menu to a second event right-clicked', async () => {
    const { view, store } = await mountView();
    await rightClick(view, store.script!.scriptChannels[0]!.events['e']!);
    // the second press closes the first menu, and is still down
    press('pointerdown');
    await flushPromises();
    await rightClick(view, store.script!.scriptChannels[3]!.events['there']!, { x: 50, y: 60 });
    press('pointerup');
    await tick();

    expect(menu(view).attributes('style')).toContain('left: 50px; top: 60px;');
    await menu(view).get('[role="menuitem"]').trigger('click');
    expect(dialog(view).get('h2').text()).toContain('Core light');
  });

  it('Copy to… closes the menu and offers the script’s other channels of the type', async () => {
    const { view } = await openDialog();

    expect(menu(view).exists()).toBe(false);
    expect(dialog(view).get('h2').text()).toBe('Copy the event at 12.5 s on Holo light');
    expect(
      dialog(view)
        .findAll('[data-testid="copy-event-channel"]')
        .map((c) => c.text()),
    ).toEqual(['Dome light', 'Body light', 'Core light', 'Leg light']);
  });

  it('offers a span by its start and end, and draws its copy as its lane’s type', async () => {
    const { view } = await openDialog('s-1', 'span');

    expect(dialog(view).get('h2').text()).toBe('Copy the span at 10–15 s on Pan');
    expect(dialog(view).get('[data-testid="copy-event-reason"]').text()).toBe(
      'Overlaps a span, 14–16 s',
    );
    await dialog(view).findAll<HTMLInputElement>('input[type="checkbox"]')[0]!.setValue(true);
    await dialog(view).get('[data-testid="copy-event-copy"]').trigger('click');

    expect(pixi.addEvent).toHaveBeenCalledOnce();
    expect(pixi.addEvent.mock.calls[0]).toMatchObject([
      { scriptChannel: 's-2', time: 10, endTime: 15 },
      ScriptChannelType.SERVO,
    ]);
  });

  it('copies to the channels ticked, puts each copy on the timeline and says how many', async () => {
    const { view, store } = await openDialog();
    const checkboxes = dialog(view).findAll<HTMLInputElement>('input[type="checkbox"]');
    await checkboxes[0]!.setValue(true);
    await checkboxes[1]!.setValue(true);

    await dialog(view).get('[data-testid="copy-event-copy"]').trigger('click');
    await flushPromises();

    const copies = ['l-2', 'l-3'].map((id) => Object.values(store.getChannel(id)!.events)[0]!);
    expect(copies.map((c) => c.time)).toEqual([12.5, 12.5]);
    // the store's own objects: a drag writes the box's event
    expect(pixi.addEvent.mock.calls.map(([event]) => event)).toEqual(copies);
    expect(pixi.addEvent.mock.calls[0]![0]).toBe(copies[0]);
    expect(pixi.addEvent.mock.calls[1]![0]).toBe(copies[1]);
    expect(pixi.addEvent.mock.calls.map(([, type]) => type)).toEqual([
      ScriptChannelType.GPIO,
      ScriptChannelType.GPIO,
    ]);
    expect(dialog(view).exists()).toBe(false);
    expect(toasts.value).toMatchObject([{ type: 'success', message: 'Copied to 2 channels.' }]);
  });

  it('counts one channel as one', async () => {
    const { view } = await openDialog();
    await dialog(view).findAll<HTMLInputElement>('input[type="checkbox"]')[0]!.setValue(true);
    await dialog(view).get('[data-testid="copy-event-copy"]').trigger('click');

    expect(toasts.value).toMatchObject([{ message: 'Copied to 1 channel.' }]);
  });

  it('shows a refusal with its reason, and adds nothing to the timeline', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { view, store } = await openDialog();
    vi.spyOn(store, 'copyEvent').mockReturnValue({ success: false, error: 'no such luck' });
    await dialog(view).findAll<HTMLInputElement>('input[type="checkbox"]')[0]!.setValue(true);
    await dialog(view).get('[data-testid="copy-event-copy"]').trigger('click');
    await flushPromises();

    expect(dialog(view).exists()).toBe(false);
    expect(view.text()).toContain('The event wasn’t copied');
    expect(view.text()).toContain('no such luck');
    expect(pixi.addEvent).not.toHaveBeenCalled();
    expect(toasts.value).toEqual([]);
    expect(logged).toHaveBeenCalled();
  });

  // A copy in the script but not on the timeline could move the droid unseen.
  it.each([
    ['has no row for a copy', () => false],
    [
      'fails to draw one',
      () => {
        throw new Error('no texture');
      },
    ],
  ])('takes every copy back, and says so, when the timeline %s', async (_name, second) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { view, store } = await openDialog();
    const before = JSON.stringify(store.script);
    pixi.addEvent.mockImplementationOnce(() => true).mockImplementationOnce(second);
    const free = dialog(view).findAll<HTMLInputElement>('input:enabled');
    expect(free).toHaveLength(3); // the third is never reached
    for (const box of free) await box.setValue(true);

    await dialog(view).get('[data-testid="copy-event-copy"]').trigger('click');
    await flushPromises();

    expect(pixi.addEvent).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(store.script)).toBe(before);
    expect(pixi.removeEvent.mock.calls).toEqual(
      pixi.addEvent.mock.calls.map(([copy]) => [copy.scriptChannel, copy.id]),
    );
    expect(dialog(view).exists()).toBe(false);
    expect(view.text()).toContain('The event wasn’t copied');
    expect(toasts.value).toEqual([]);
    expect(logged).toHaveBeenCalled();
  });

  it('takes the other boxes off, and still says so, when one can’t be taken off', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { view, store } = await openDialog();
    const before = JSON.stringify(store.script);
    pixi.addEvent.mockImplementationOnce(() => true).mockImplementationOnce(() => false);
    pixi.removeEvent.mockImplementationOnce(() => {
      throw new Error('already gone');
    });
    for (const box of dialog(view).findAll<HTMLInputElement>('input:enabled')) {
      await box.setValue(true);
    }

    await dialog(view).get('[data-testid="copy-event-copy"]').trigger('click');
    await flushPromises();

    expect(pixi.removeEvent).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalledWith(
      expect.stringContaining('still drawn'),
      { copyId: pixi.removeEvent.mock.calls[0]![1] },
      expect.objectContaining({ message: 'already gone' }),
    );
    expect(JSON.stringify(store.script)).toBe(before);
    expect(view.text()).toContain('The event wasn’t copied');
  });

  it.each([
    [
      'the channels can’t be judged',
      (store: ReturnType<typeof useScripterStore>) => {
        store.getChannel('l-2')!.events['bad'] = gpioPoint('bad', 'l-2', NaN);
      },
    ],
    [
      'the event is no longer in the script',
      (store: ReturnType<typeof useScripterStore>) => {
        delete store.getChannel('l-1')!.events['e'];
      },
    ],
  ])('says so, and keeps the page, when %s', async (_name, spoil) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { view, store } = await mountView();
    await rightClick(view, store.script!.scriptChannels[0]!.events['e']!);
    spoil(store);

    await menu(view).get('[role="menuitem"]').trigger('click');
    await flushPromises();

    expect(view.findComponent(PixiViewStub).exists()).toBe(true);
    expect(view.text()).toContain('The event wasn’t copied');
    expect(dialog(view).exists()).toBe(false);
    expect(menu(view).exists()).toBe(false);
    expect(logged).toHaveBeenCalled();
  });

  it('Cancel copies nothing', async () => {
    const { view, store } = await openDialog();
    const before = JSON.stringify(store.script);

    await dialog(view).get('[data-testid="copy-event-cancel"]').trigger('click');

    expect(dialog(view).exists()).toBe(false);
    expect(JSON.stringify(store.script)).toBe(before);
  });
});
