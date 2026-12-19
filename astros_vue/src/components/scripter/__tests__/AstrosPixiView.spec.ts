import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { ModuleSubType, ModuleType, ScriptChannelType } from '@/enums';
import type { ScriptEvent } from '@/models';
import enUS from '@/locales/enUS.json';

// The parts of the Pixi app the view's right-click handling reads. Nothing is
// drawn, and each test says what a hit test finds.
const fake = vi.hoisted(() => ({
  stage: null as unknown as import('pixi.js').Container,
  app: null as unknown as { renderer: unknown },
  hitTest: vi.fn(),
  boundary: { rootTarget: {} as unknown, hitTest: (x: number, y: number) => fake.hitTest(x, y) },
}));

vi.mock('pixi.js', async (original) => {
  const pixi = await original<typeof import('pixi.js')>();
  class Application {
    stage = (fake.stage = new pixi.Container());
    screen = { width: 800, height: 600 };
    canvas = document.createElement('canvas');
    ticker = { add: vi.fn(), remove: vi.fn(), addOnce: vi.fn() };
    renderer = {
      resolution: 1,
      events: {
        rootBoundary: fake.boundary,
        // as if the canvas were 30 px in and 40 px down
        mapPositionToPoint: (point: { x: number; y: number }, x: number, y: number) => {
          point.x = x - 30;
          point.y = y - 40;
        },
      },
    };
    constructor() {
      fake.app = this;
    }
    init = async () => {};
    destroy = () => {};
  }
  return { ...pixi, Application };
});
vi.mock('@/pixiComponents/assets/assetLoader', () => ({ loadAssets: async () => {} }));
vi.mock('@/pixiComponents/helpers', async () => {
  const { Container } = await import('pixi.js');
  const text = () => new Container();
  return { wrapText: (t: string) => t, getText: text, getTruncatedText: text };
});

import { Assets, CanvasTextMetrics, Container } from 'pixi.js';
import AstrosPixiView from '../AstrosPixiView.vue';

const i18n = createI18n({ legacy: false, locale: 'enUS', messages: { enUS } });

const gpioPoint = (id: string, lane: string, time: number): ScriptEvent => ({
  id,
  scriptChannel: lane,
  moduleType: ModuleType.GPIO,
  moduleSubType: ModuleSubType.GENERIC_GPIO,
  time,
  endTime: null,
  event: { setHigh: true },
});

type View = {
  initializePixi(channels: unknown[]): Promise<void>;
  addEvent(event: ScriptEvent, type: ScriptChannelType): boolean;
};

let wrapper: VueWrapper;
const view = () => wrapper.vm as unknown as View;

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  // The channel list centres a label in an animation frame, which measures text
  // and can come after a test has put the real measuring back.
  vi.stubGlobal('requestAnimationFrame', vi.fn());
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(Assets, 'load').mockImplementation((() => new Promise(() => {})) as never);
  vi.spyOn(CanvasTextMetrics, 'measureText').mockReturnValue({ width: 10, height: 10 } as never);
  fake.hitTest = vi.fn();
  fake.boundary.rootTarget = {};
  wrapper = mount(AstrosPixiView, { global: { plugins: [i18n] }, attachTo: document.body });
});

afterEach(() => {
  wrapper.unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const event = gpioPoint('e', 'c', 10);

const start = () =>
  view().initializePixi([
    { id: 'c', name: 'C', channelType: ScriptChannelType.GPIO, events: [event] },
  ]);

type Node = Container & { scriptEvent?: ScriptEvent };

function boxOf(eventId: string, node: Node = fake.stage): Node | undefined {
  if (node.scriptEvent?.id === eventId) return node;
  for (const child of node.children) {
    const found = boxOf(eventId, child as Node);
    if (found) return found;
  }
  return undefined;
}

function rightClick(): MouseEvent {
  const e = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: 300,
    clientY: 200,
  });
  wrapper.get('#scripter > div').element.dispatchEvent(e);
  return e;
}

// Hands a listener what Pixi would.
function emit(target: Container, type: string, props = {}) {
  (target.emit as (type: string, event: unknown) => void)(type, {
    button: 0,
    ctrlKey: false,
    global: { x: 100, y: 10 },
    stopPropagation: vi.fn(),
    ...props,
  });
}

describe('AstrosPixiView — right-click (T-049)', () => {
  it('never shows the browser’s menu, even with no timeline started', () => {
    expect(rightClick().defaultPrevented).toBe(true);
    expect(wrapper.emitted('eventMenu')).toBeUndefined();
  });

  it('emits the event hit in canvas pixels, placed in client pixels', async () => {
    await start();
    fake.hitTest.mockReturnValue(boxOf('e'));

    expect(rightClick().defaultPrevented).toBe(true);

    expect(fake.hitTest).toHaveBeenCalledWith(270, 160);
    expect(wrapper.emitted('eventMenu')).toEqual([[event, { x: 300, y: 200 }]]);
  });

  it('emits nothing off the events, or before Pixi has a scene to test', async () => {
    await start();
    fake.hitTest.mockReturnValue(new Container());
    expect(rightClick().defaultPrevented).toBe(true);

    fake.hitTest.mockReturnValue(boxOf('e'));
    fake.boundary.rootTarget = null;
    expect(rightClick().defaultPrevented).toBe(true);

    expect(wrapper.emitted('eventMenu')).toBeUndefined();
  });

  it('emits nothing while a drag has moved', async () => {
    await start();
    fake.hitTest.mockReturnValue(boxOf('e'));
    emit(boxOf('e')!, 'pointerdown');
    emit(fake.stage, 'pointermove', { global: { x: 200, y: 10 } });

    expect(rightClick().defaultPrevented).toBe(true);

    expect(wrapper.emitted('eventMenu')).toBeUndefined();
  });

  // The app's start can fail before it has a renderer.
  it('does nothing, quietly, with no renderer', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const uncaught = vi.fn((e: ErrorEvent) => e.preventDefault());
    window.addEventListener('error', uncaught, { once: true });
    await start();
    fake.app.renderer = undefined;

    expect(rightClick().defaultPrevented).toBe(true);

    expect(wrapper.emitted('eventMenu')).toBeUndefined();
    expect(logged).not.toHaveBeenCalled();
    expect(uncaught).not.toHaveBeenCalled();
    window.removeEventListener('error', uncaught);
  });

  // Without the browser's menu to take its release, a right-click taps too. A
  // Ctrl-click is a Mac's right-click, and a left press to Pixi.
  it.each([
    ['right-click', { button: 2 }],
    ['Ctrl-click', { ctrlKey: true }],
  ])('a %s works no lane, zoom or Add Channel, where a left click does', async (_name, click) => {
    await start();
    const pressable = (node: Container): Container[] => [
      ...(node.listenerCount('pointertap') > 0 ? [node] : []),
      ...node.children.flatMap((child) => pressable(child as Container)),
    ];
    // all that answers a tap, but the event's own box
    const targets = pressable(fake.stage).filter((node) => node !== boxOf('e'));
    const left = () => boxOf('e')!.x;
    const workedBy = (props: object) =>
      targets.flatMap((target) => {
        const before = left();
        const sent = Object.keys(wrapper.emitted()).length;
        emit(target, 'pointertap', props);
        const emitted = Object.keys(wrapper.emitted()).slice(sent);
        return left() === before ? emitted : [...emitted, 'zoom'];
      });

    expect(workedBy(click)).toEqual([]);
    // one zoom: + does nothing at the closest, where the timeline starts
    expect(workedBy({}).sort()).toEqual(['addChannel', 'addEvent', 'zoom']);
  });
});

describe('AstrosPixiView — addEvent', () => {
  it('says whether the event’s lane has a row to draw it on', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await start();

    expect(view().addEvent(gpioPoint('new', 'c', 20), ScriptChannelType.GPIO)).toBe(true);
    expect(boxOf('new')).toBeDefined();
    expect(logged).not.toHaveBeenCalled();

    expect(view().addEvent(gpioPoint('lost', 'nope', 20), ScriptChannelType.GPIO)).toBe(false);
    expect(logged).toHaveBeenCalled();
  });
});
