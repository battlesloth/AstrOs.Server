import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  Assets,
  Container,
  Graphics,
  Text,
  Texture,
  TextureSource,
  type FederatedPointerEvent,
  type GraphicsContext,
} from 'pixi.js';
import { ModuleSubType, ModuleType, ScriptChannelType } from '@/enums';
import type { ScriptEvent } from '@/models';
import { wrapText } from '@/pixiComponents/helpers';
import { PixiSpanEvent, type PixiSpanEventOptions } from '@/pixiComponents/pixiSpanEvent';

// The real class under jsdom. Two things need a browser: measuring text,
// which wrapText does on a canvas, and loading the SVG icons. wrapText
// hands its text back unchanged, and each Assets.load waits until the test
// resolves it, so a test controls when an icon arrives.
vi.mock('@/pixiComponents/helpers', () => ({
  wrapText: vi.fn((text: string) => text),
}));

interface PendingLoad {
  alias: string;
  resolve: (texture: Texture | null) => void;
  reject: (err: unknown) => void;
}

let pending: PendingLoad[];

beforeEach(() => {
  pending = [];
  vi.mocked(wrapText).mockClear();
  vi.spyOn(Assets, 'load').mockImplementation(
    ((alias: string) =>
      new Promise((resolve, reject) => pending.push({ alias, resolve, reject }))) as never,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

// Lets the promise callbacks of resolved loads run.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function resolveAll(texture: Texture = Texture.WHITE) {
  // A servo's arm is loaded once its body arrives, so keep going until no
  // load is waiting.
  while (pending.length > 0) {
    pending.splice(0).forEach((load) => load.resolve(texture));
    await settle();
  }
}

function aliases(): string[] {
  return pending.map((load) => load.alias);
}

function servoSpan(overrides: Record<string, unknown> = {}): ScriptEvent {
  return {
    id: 'servo-span',
    scriptChannel: 'ch1',
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    time: 10,
    endTime: 15,
    event: {
      isServo: true,
      minGapMs: 400,
      maxGapMs: 2000,
      minPos: 20,
      maxPos: 100,
      minMove: 15,
      maxMove: 60,
      speed: 0,
      acceleration: 0,
      ...overrides,
    },
  } as ScriptEvent;
}

function gpioSpan(): ScriptEvent {
  return {
    id: 'gpio-span',
    scriptChannel: 'ch2',
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
    time: 10,
    endTime: 15,
    event: { minGapMs: 50, maxGapMs: 400 },
  } as ScriptEvent;
}

function makeBar(overrides: Partial<PixiSpanEventOptions> = {}) {
  return new PixiSpanEvent({
    scriptEvent: servoSpan() as PixiSpanEventOptions['scriptEvent'],
    scriptChannelType: ScriptChannelType.SERVO,
    rowHeight: 96,
    timelineWidth: 36000,
    timelineDurationSeconds: 600,
    summarize: () => 'sum',
    onPointerTap: vi.fn(),
    ...overrides,
  });
}

// The bar's parts, found by kind: Graphics are the background, the band
// (servo lanes only) and the divider, in that order.
function partsOf(bar: PixiSpanEvent) {
  const graphics = bar.children.filter((child) => child instanceof Graphics) as Graphics[];
  return {
    graphics,
    band: graphics.length === 3 ? graphics[1]! : null,
    divider: graphics[graphics.length - 1]!,
    icons: bar.children.find((child) => child.constructor === Container) as Container,
    text: bar.children.find((child) => child instanceof Text) as Text,
  };
}

describe('PixiSpanEvent', () => {
  describe('place and size', () => {
    it('starts at the span’s start, not centred, and is as long as the span', () => {
      const bar = makeBar();

      // 36000 px over 600 s is 60 px/s: 10 s → 600 px, 5 s long → 300 px.
      expect(bar.x).toBe(600);
      expect(bar.boxWidth).toBe(300);
      expect(bar.y).toBe(5);
      expect(bar.boxHeight).toBe(86);
    });

    it('lays its content out again only when a new width differs', () => {
      const bar = makeBar();
      vi.mocked(wrapText).mockClear();

      // Moved by an edit, the same length: placed again, not laid out again.
      bar.scriptEvent.time = 12;
      bar.scriptEvent.endTime = 17;
      bar.updatePosition(36000);
      expect(bar.x).toBe(720);
      expect(wrapText).not.toHaveBeenCalled();

      bar.updatePosition(18000);
      expect(bar.x).toBe(360);
      expect(bar.boxWidth).toBe(150);
      expect(wrapText).toHaveBeenCalledOnce();
    });
  });

  describe('what fits', () => {
    it.each([
      // 5 s at 6 px/s, 12 px/s and 60 px/s.
      ['30 px: no icons, no summary', 3600, false, false],
      ['60 px: icons, no summary', 7200, true, false],
      ['300 px: icons and the summary', 36000, true, true],
    ])('%s', (_case, timelineWidth, icons, text) => {
      const parts = partsOf(makeBar({ timelineWidth }));

      expect(parts.icons.visible).toBe(icons);
      expect(parts.divider.visible).toBe(icons);
      expect(parts.text.visible).toBe(text);
    });

    it('wraps the summary to the room beside the icons, on up to three lines', () => {
      const parts = partsOf(makeBar());

      // 300 px less the 40 px icon zone and 8 px either side of the text.
      expect(parts.text.x).toBe(48);
      expect(wrapText).toHaveBeenLastCalledWith('sum', parts.text.style, 244, 3);
      expect(parts.text.text).toBe('sum');
    });

    it('reads the summary and the length again on rebuild', () => {
      const summarize = vi.fn().mockReturnValueOnce('before').mockReturnValue('after');
      const bar = makeBar({ summarize });

      bar.scriptEvent.endTime = 20;
      bar.rebuild();

      expect(partsOf(bar).text.text).toBe('after');
      expect(bar.boxWidth).toBe(600);
    });
  });

  describe('the band', () => {
    it('shades a servo span’s position range after the icon zone', () => {
      const { band } = partsOf(makeBar());

      // Inside the 4 px inset of the 86 px bar: 100 % at y 4, 20 % at
      // 4 + 0.8 × 78 = 66.4. From the icon zone (40) to the right edge
      // (299), widened by half the 1 px line.
      expect(band!.bounds.minX).toBeCloseTo(39.5);
      expect(band!.bounds.maxX).toBeCloseTo(299.5);
      expect(band!.bounds.minY).toBeCloseTo(3.5);
      expect(band!.bounds.maxY).toBeCloseTo(66.9);
    });

    it('runs from the bar’s left edge once the icons hide', () => {
      const { band } = partsOf(makeBar({ timelineWidth: 3600 }));
      expect(band!.bounds.minX).toBeCloseTo(0.5);
    });

    it('draws nothing for a range with no width', () => {
      const event = servoSpan({ minPos: 0, maxPos: 0 }) as PixiSpanEventOptions['scriptEvent'];
      const { band } = partsOf(makeBar({ scriptEvent: event }));
      expect(band!.context.instructions).toHaveLength(0);
    });

    it('is not built on a GPIO lane', () => {
      const parts = partsOf(
        makeBar({
          scriptEvent: gpioSpan() as PixiSpanEventOptions['scriptEvent'],
          scriptChannelType: ScriptChannelType.GPIO,
        }),
      );
      expect(parts.graphics).toHaveLength(2);
      expect(parts.band).toBeNull();
    });
  });

  describe('icons', () => {
    it('draws the die and a servo, its arm loaded once the body is in', async () => {
      const bar = makeBar();
      expect(aliases()).toEqual(['random', 'servo']);

      pending.splice(0).forEach((load) => load.resolve(Texture.WHITE));
      await settle();
      expect(aliases()).toEqual(['servo_arm']);

      await resolveAll();
      expect(partsOf(bar).icons.children).toHaveLength(3);
    });

    it('draws the die and the up and down arrows on a GPIO lane', async () => {
      const bar = makeBar({
        scriptEvent: gpioSpan() as PixiSpanEventOptions['scriptEvent'],
        scriptChannelType: ScriptChannelType.GPIO,
      });
      expect(aliases()).toEqual(['random', 'arrowUp', 'arrowDown']);

      await resolveAll();
      expect(partsOf(bar).icons.children).toHaveLength(3);
    });

    it('draws only the die on a lane with no span icon', async () => {
      const bar = makeBar({ scriptChannelType: ScriptChannelType.AUDIO });
      expect(aliases()).toEqual(['random']);

      await resolveAll();
      expect(partsOf(bar).icons.children).toHaveLength(1);
    });

    it('adds no icon from a load that was in flight when the bar was rebuilt', async () => {
      const bar = makeBar({
        scriptEvent: gpioSpan() as PixiSpanEventOptions['scriptEvent'],
        scriptChannelType: ScriptChannelType.GPIO,
      });
      const stale = pending.splice(0);

      bar.rebuild();
      stale.forEach((load) => load.resolve(Texture.WHITE));
      await settle();
      expect(partsOf(bar).icons.children).toHaveLength(0);

      await resolveAll();
      expect(partsOf(bar).icons.children).toHaveLength(3);
    });

    it('adds no icon from a load that lands after the bar is destroyed', async () => {
      const bar = makeBar();
      const { icons } = partsOf(bar);

      bar.destroy();
      await resolveAll();

      expect(icons.children).toHaveLength(0);
    });

    it('logs a load that fails, naming the icon', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      makeBar();

      pending[0]!.reject(new Error('boom'));
      await settle();

      expect(error).toHaveBeenCalledWith(
        expect.stringContaining("'random'"),
        'servo-span',
        expect.any(Error),
      );
    });

    // Pixi resolves an alias it has no asset for with null, and logs only
    // its own warning.
    it('logs an icon that loads as nothing, and draws nothing for it', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const bar = makeBar();

      pending[0]!.resolve(null);
      await settle();

      expect(error).toHaveBeenCalledWith(expect.stringContaining("'random'"), 'servo-span');
      expect(partsOf(bar).icons.children).toHaveLength(0);
    });
  });

  describe('a tap', () => {
    it('hands the span to onPointerTap', () => {
      const onPointerTap = vi.fn();
      const bar = makeBar({ onPointerTap });
      const event = { button: 0 } as FederatedPointerEvent;

      bar.emit('pointertap', event);

      expect(onPointerTap).toHaveBeenCalledWith(event, bar.scriptEvent);
    });
  });

  describe('teardown', () => {
    function contextsOf(bar: PixiSpanEvent): GraphicsContext[] {
      return partsOf(bar).graphics.map((graphics) => graphics.context);
    }

    // A texture standing in for an icon from the Assets cache, which every
    // bar and point box shares. (Texture.WHITE can't show this: Pixi makes
    // its destroy a no-op.)
    async function barWithSharedIcons() {
      const shared = new Texture({ source: new TextureSource({ width: 4, height: 4 }) });
      const bar = makeBar();
      await resolveAll(shared);
      expect(partsOf(bar).icons.children).toHaveLength(3);
      return { bar, shared, contexts: contextsOf(bar) };
    }

    // useEventBoxes and a row's cascade pass { children: true }.
    it('frees its drawings’ GPU data, but not the icons’ shared texture, when destroyed as useEventBoxes does', async () => {
      const { bar, shared, contexts } = await barWithSharedIcons();

      bar.destroy({ children: true });

      expect(contexts.every((context) => context.instructions === null)).toBe(true);
      expect(shared.destroyed).toBe(false);
    });

    it('reads destroy(true) as destroying its children, still sparing the icons’ shared texture', async () => {
      const { bar, shared, contexts } = await barWithSharedIcons();

      bar.destroy(true);

      expect(contexts.every((context) => context.instructions === null)).toBe(true);
      expect(shared.destroyed).toBe(false);
    });

    it('frees the old drawings’ GPU data on rebuild, but not the icons’ shared texture', async () => {
      const { bar, shared, contexts } = await barWithSharedIcons();

      bar.rebuild();

      expect(contexts.every((context) => context.instructions === null)).toBe(true);
      expect(contextsOf(bar).every((context) => context.instructions !== null)).toBe(true);
      expect(shared.destroyed).toBe(false);
    });

    it('ignores a zoom, a rebuild and a second destroy once destroyed', () => {
      const bar = makeBar();
      bar.destroy();

      expect(() => {
        bar.updatePosition(18000);
        bar.rebuild();
        bar.destroy();
      }).not.toThrow();
    });
  });
});
