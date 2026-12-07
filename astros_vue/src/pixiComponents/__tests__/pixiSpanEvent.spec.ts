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
import { VERTICAL_SCROLL_BAR_WIDTH } from '@/composables/timelineConstants';
import { TIMELINE_END_OVERSCROLL } from '@/utils/timelineScroll';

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
    onPointerDown: vi.fn(),
    ...overrides,
  });
}

// The bar's parts, by their Pixi labels.
function partsOf(bar: PixiSpanEvent) {
  return {
    graphics: bar.children.filter((child) => child instanceof Graphics) as Graphics[],
    background: bar.getChildByLabel('background') as Graphics,
    extension: bar.getChildByLabel('extension') as Graphics,
    band: bar.getChildByLabel('band') as Graphics | null,
    divider: bar.getChildByLabel('divider') as Graphics,
    startHandle: bar.getChildByLabel('start-handle') as Graphics,
    endHandle: bar.getChildByLabel('end-handle') as Graphics,
    trueEnd: bar.getChildByLabel('true-end') as Graphics,
    icons: bar.getChildByLabel('icons') as Container,
    text: bar.getChildByLabel('summary') as Text,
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

    it('lays its content out again only when its drawn width or its span’s length changes', () => {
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
      // 5 s at 2.5 px/s, 15 px/s and 60 px/s.
      [
        '12.5 px, drawn 56 px: the icons (and a servo’s band), no divider or summary, past its end greyed out',
        1500,
        56,
        false,
        false,
        true,
      ],
      ['75 px: icons and the divider', 9000, 75, true, false, false],
      ['300 px: icons, the divider and the summary', 36000, 300, true, true, false],
    ])('%s', (_case, timelineWidth, width, divider, text, extension) => {
      const bar = makeBar({ timelineWidth });
      const parts = partsOf(bar);

      expect(bar.boxWidth).toBe(width);
      expect(parts.icons.visible).toBe(true);
      expect(parts.divider.visible).toBe(divider);
      expect(parts.text.visible).toBe(text);
      expect(parts.extension.visible).toBe(extension);
      expect(parts.band!.context.instructions.length).toBeGreaterThan(0);
    });

    // T-028 moved it in by the start handle, from x 40: there it would cut
    // through the servo icon and the band.
    it('draws the divider at x 48, between the icon zone and the summary', () => {
      const parts = partsOf(makeBar());

      expect(parts.divider.bounds.minX).toBeCloseTo(47.5);
      expect(parts.divider.bounds.maxX).toBeCloseTo(48.5);
      expect(parts.divider.bounds.maxX).toBeLessThan(parts.text.x);
    });

    it('greys out the part past the span’s true end', () => {
      const { extension } = partsOf(makeBar({ timelineWidth: 1500 }));

      // 5 s at 2.5 px/s ends 12.5 px in; the bar is drawn to 56 px.
      expect(extension.bounds.minX).toBeCloseTo(12.5);
      expect(extension.bounds.maxX).toBeCloseTo(56);
    });

    // What the background drew, its fills' right edges, and each line's left
    // and right edges: the border, then the true-end line when it shows,
    // which has its own layer over the handles (T-028).
    function backgroundDrawing(bar: PixiSpanEvent) {
      const { background, trueEnd } = partsOf(bar);
      const lines = (g: Graphics) =>
        g.context.instructions.flatMap((i) =>
          i.action === 'stroke' ? [[i.data.path.bounds.minX, i.data.path.bounds.maxX]] : [],
        );
      return {
        fillRight: background.context.instructions.flatMap((i) =>
          i.action === 'fill' ? [i.data.path.bounds.maxX] : [],
        ),
        lines: [...lines(background), ...(trueEnd.visible ? lines(trueEnd) : [])],
      };
    }

    it('fills only the span’s own length, and draws a line at its true end', () => {
      expect(backgroundDrawing(makeBar({ timelineWidth: 1500 }))).toEqual({
        fillRight: [12.5],
        lines: [
          [0, 56],
          [12.5, 12.5],
        ],
      });
    });

    it('fills a bar as long as its span, with no line', () => {
      expect(backgroundDrawing(makeBar())).toEqual({ fillRight: [300], lines: [[0, 300]] });
    });

    it('greys the part past its true end in see-through box colour, and marks the end as the border', () => {
      const {
        extension,
        background,
        trueEnd: trueEndLine,
      } = partsOf(makeBar({ timelineWidth: 1500 }));
      const fills = (g: Graphics) =>
        g.context.instructions.flatMap((i) => (i.action === 'fill' ? [i.data] : []));
      const strokes = (g: Graphics) =>
        g.context.instructions.flatMap((i) => (i.action === 'stroke' ? [i.data] : []));
      const [greyed] = fills(extension);
      const [box] = fills(background);
      const [border] = strokes(background);
      const [trueEnd] = strokes(trueEndLine);

      expect(greyed!.style.color).toBe(box!.style.color);
      expect(box!.style.alpha).toBe(1);
      expect(greyed!.style.alpha).toBeGreaterThan(0);
      expect(greyed!.style.alpha).toBeLessThan(1);
      expect(extension.bounds.minY).toBeCloseTo(0);
      expect(extension.bounds.maxY).toBeCloseTo(86);

      expect(trueEnd!.style).toMatchObject({
        color: border!.style.color,
        width: border!.style.width,
        alpha: border!.style.alpha,
      });
      expect(trueEnd!.path.bounds.minY).toBeCloseTo(0);
      expect(trueEnd!.path.bounds.maxY).toBeCloseTo(86);
    });

    it.each([
      [
        'servo',
        ScriptChannelType.SERVO,
        servoSpan(),
        ['background', 'band', 'divider', 'start-handle', 'end-handle', 'true-end'],
      ],
      [
        'GPIO',
        ScriptChannelType.GPIO,
        gpioSpan(),
        ['background', 'divider', 'start-handle', 'end-handle', 'true-end'],
      ],
    ])(
      'builds a %s bar’s parts in drawing order: the greyed-out part under the background so the border stays dark, the handles over both, and the true-end line over the handles',
      (_lane, scriptChannelType, scriptEvent, middle) => {
        const bar = makeBar({
          scriptEvent: scriptEvent as PixiSpanEventOptions['scriptEvent'],
          scriptChannelType,
        });
        expect(bar.children.map((child) => child.label)).toEqual([
          'extension',
          ...middle,
          'icons',
          'summary',
        ]);
      },
    );

    // The handles are opaque, so the true end would be hidden on a span
    // under 8 px on screen (under the start handle) or 48–55 px (under the
    // end handle, with all of the greyed-out part). Its line goes over them.
    it.each([
      // [10, 12] at 2.5 px/s is 5 px; [10, 15] at 10 px/s is 50 px
      ['under the start handle, on a 5 px span', 12, 1500, 5, 'start-handle'],
      ['under the end handle, on a 50 px span', 15, 6000, 50, 'end-handle'],
    ] as const)(
      'draws the true-end line where it would fall %s, over the handle',
      (_case, endTime, timelineWidth, x, handle) => {
        const bar = makeBar({
          scriptEvent: { ...servoSpan(), endTime } as PixiSpanEventOptions['scriptEvent'],
          timelineWidth,
        });
        const { trueEnd } = partsOf(bar);
        const labels = bar.children.map((child) => child.label);

        expect(bar.boxWidth).toBe(56);
        expect(trueEnd.visible).toBe(true);
        expect(backgroundDrawing(bar).lines).toEqual([
          [0, 56],
          [x, x],
        ]);
        expect(labels.indexOf('true-end')).toBeGreaterThan(labels.indexOf(handle));
        expect(labels.indexOf('true-end')).toBeLessThan(labels.indexOf('icons'));
      },
    );

    it('greys out the whole bar when its span has no length (an end before its start)', () => {
      const bar = makeBar({
        scriptEvent: { ...servoSpan(), endTime: 5 } as PixiSpanEventOptions['scriptEvent'],
      });
      const { extension } = partsOf(bar);

      expect(bar.boxWidth).toBe(56);
      expect(extension.bounds.minX).toBeCloseTo(0);
      expect(extension.bounds.maxX).toBeCloseTo(56);
      expect(backgroundDrawing(bar)).toEqual({
        fillRight: [],
        lines: [
          [0, 56],
          [0, 0],
        ],
      });
    });

    it('lays out again when only the span’s length changes, at the minimum width', () => {
      const bar = makeBar({ timelineWidth: 1500 });

      // Longer, so a greyed-out part left from the old layout would still
      // reach back to 12.5 px.
      bar.scriptEvent.endTime = 16;
      bar.updatePosition(1500);

      const { extension } = partsOf(bar);
      expect(bar.boxWidth).toBe(56);
      expect(extension.bounds.minX).toBeCloseTo(15);
      expect(backgroundDrawing(bar).lines[1]).toEqual([15, 15]);
    });

    // Bars are built at the current zoom, which starts at the closest, so a
    // zoom is how most bars cross the minimum width.
    it('zoomed out past the minimum: greys out past the true end and hides what no longer fits', () => {
      const bar = makeBar();
      bar.updatePosition(1500);
      const parts = partsOf(bar);

      expect(bar.boxWidth).toBe(56);
      expect(parts.extension.visible).toBe(true);
      expect(parts.extension.bounds.minX).toBeCloseTo(12.5);
      expect(parts.trueEnd.visible).toBe(true);
      expect(backgroundDrawing(bar)).toEqual({
        fillRight: [12.5],
        lines: [
          [0, 56],
          [12.5, 12.5],
        ],
      });
      expect(parts.divider.visible).toBe(false);
      expect(parts.text.visible).toBe(false);
      expect(parts.endHandle.x).toBe(48);
      expect(parts.band!.bounds.maxX).toBeCloseTo(48.5);
    });

    it('zoomed in past the minimum: drops the greyed-out part and the true-end line', () => {
      const bar = makeBar({ timelineWidth: 1500 });
      bar.updatePosition(36000);
      const parts = partsOf(bar);

      expect(bar.boxWidth).toBe(300);
      expect(parts.extension.visible).toBe(false);
      expect(parts.extension.context.instructions).toHaveLength(0);
      expect(parts.trueEnd.visible).toBe(false);
      expect(backgroundDrawing(bar)).toEqual({ fillRight: [300], lines: [[0, 300]] });
      expect(parts.divider.visible).toBe(true);
      expect(parts.text.visible).toBe(true);
      expect(parts.endHandle.x).toBe(292);
      expect(parts.band!.bounds.maxX).toBeCloseTo(48.5);
    });

    it('ends, border included, inside the room the timeline scrolls past its end', () => {
      // The latest span on the 0.1 s grid at the farthest zoom: drawn 56 px
      // from 1499.75 px, its 2 px border reaching 1 px further.
      const bar = makeBar({
        scriptEvent: {
          ...servoSpan(),
          time: 599.9,
          endTime: 600,
        } as PixiSpanEventOptions['scriptEvent'],
        timelineWidth: 1500,
      });
      const visibleRight = 1500 + TIMELINE_END_OVERSCROLL - VERTICAL_SCROLL_BAR_WIDTH;
      const right = bar.x + partsOf(bar).background.bounds.maxX;

      expect(right).toBeCloseTo(1556.75);
      expect(right).toBeLessThanOrEqual(visibleRight);
    });

    it('rebuilt after a zoom, keeps the zoom’s scale', () => {
      const bar = makeBar();
      bar.updatePosition(1500);
      bar.rebuild();

      expect(bar.boxWidth).toBe(56);
      expect(partsOf(bar).extension.bounds.minX).toBeCloseTo(12.5);
    });

    it('wraps the summary to the room beside the icons, on up to three lines', () => {
      const parts = partsOf(makeBar());

      // 300 px less a handle at each end, the 40 px icon zone and 8 px
      // either side of the text.
      expect(parts.text.x).toBe(56);
      expect(wrapText).toHaveBeenLastCalledWith('sum', parts.text.style, 228, 3);
      expect(parts.text.text).toBe('sum');
    });

    it('passes summarize its own lane type, the one its icons use', () => {
      const summarize = vi.fn(() => 'sum');
      const bar = makeBar({ scriptChannelType: ScriptChannelType.GPIO, summarize });

      expect(summarize).toHaveBeenCalledWith(bar.scriptEvent, ScriptChannelType.GPIO);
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
    it('shades a servo span’s position range in the icon zone, behind the icons, clear of the text', () => {
      const parts = partsOf(makeBar());
      const band = parts.band!;

      // Inside the 4 px inset of the 86 px bar: 100 % at y 4, 20 % at
      // 4 + 0.8 × 78 = 66.4. Across the icon zone, from the start handle (8)
      // to the divider (48), widened by half the 1 px line.
      expect(band.bounds.minX).toBeCloseTo(7.5);
      expect(band.bounds.maxX).toBeCloseTo(48.5);
      expect(band.bounds.minY).toBeCloseTo(3.5);
      expect(band.bounds.maxY).toBeCloseTo(66.9);
      expect(band.bounds.maxX).toBeLessThan(parts.text.x);
    });

    // What the band drew: each fill's x range and alpha, and how many strokes
    // (its top and bottom lines are one).
    function bandDrawing(bar: PixiSpanEvent) {
      const instructions = partsOf(bar).band!.context.instructions;
      return {
        fills: instructions.flatMap((i) =>
          i.action === 'fill'
            ? [{ x: [i.data.path.bounds.minX, i.data.path.bounds.maxX], alpha: i.data.style.alpha }]
            : [],
        ),
        strokes: instructions.filter((i) => i.action === 'stroke').length,
      };
    }

    it.each([
      ['a wide bar', 36000],
      ['a bar at its minimum width', 1500],
    ])(
      'fills %s across the icon zone, from 8 to 48, see-through, under its two lines',
      (_case, timelineWidth) => {
        const x = [8, 48];
        const { fills, strokes } = bandDrawing(makeBar({ timelineWidth }));

        expect(fills).toHaveLength(1);
        expect(fills[0]!.x[0]).toBeCloseTo(x[0]!);
        expect(fills[0]!.x[1]).toBeCloseTo(x[1]!);
        expect(fills[0]!.alpha).toBeGreaterThan(0);
        expect(fills[0]!.alpha).toBeLessThan(1);
        expect(strokes).toBe(1);
      },
    );

    it('on a bar at its minimum width, stays between the handles', () => {
      const parts = partsOf(makeBar({ timelineWidth: 1500 }));

      // The 56 px bar's handles are 0–8 and 48–56; the band's 1 px lines
      // reach half a pixel under each, where the handles are drawn over them.
      expect(parts.band!.bounds.minX).toBeCloseTo(7.5);
      expect(parts.band!.bounds.maxX).toBeCloseTo(48.5);
      expect(parts.endHandle.x).toBe(48);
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
      expect(parts.band).toBeNull();
    });
  });

  // T-028: an 8 px handle inside each end of every bar, at every size.
  describe('the handles', () => {
    // What a handle drew: its fills' and strokes' styles and bounds, in the
    // handle's own space.
    function handleDrawing(handle: Graphics) {
      const instructions = handle.context.instructions;
      return {
        fills: instructions.flatMap((i) =>
          i.action === 'fill' ? [{ style: i.data.style, bounds: i.data.path.bounds }] : [],
        ),
        strokes: instructions.flatMap((i) =>
          i.action === 'stroke' ? [{ style: i.data.style, bounds: i.data.path.bounds }] : [],
        ),
      };
    }

    it.each([
      ['a 300 px bar', 36000, 292],
      // 5 s at 2.5 px/s is 12.5 px: the end handle is at the drawn end, over
      // the greyed-out part, not at the true end.
      ['a widened 56 px bar', 1500, 48],
    ])('sit at x 0 and at the drawn width less 8 on %s', (_case, timelineWidth, endX) => {
      const { startHandle, endHandle } = partsOf(makeBar({ timelineWidth }));

      expect(startHandle.x).toBe(0);
      expect(endHandle.x).toBe(endX);
      expect(startHandle.visible).toBe(true);
      expect(endHandle.visible).toBe(true);
      expect(startHandle.alpha).toBe(1);
      expect(endHandle.alpha).toBe(1);
    });

    it('follow the drawn width through a zoom and a rebuild', () => {
      const bar = makeBar();
      bar.updatePosition(1500);
      expect(partsOf(bar).endHandle.x).toBe(48);

      bar.updatePosition(18000);
      expect(partsOf(bar).endHandle.x).toBe(142);

      bar.rebuild();
      expect(partsOf(bar).endHandle.x).toBe(142);
    });

    it.each([
      // the left border's inside starts at 1; the right border's (on the
      // bar's edge, 8 px into the end handle) ends at 7
      ['start', 1, 8],
      ['end', 0, 7],
    ] as const)(
      'fills the %s handle in the handle colour, the bar’s full height inside the border',
      (which, left, right) => {
        const parts = partsOf(makeBar());
        const { fills } = handleDrawing(which === 'start' ? parts.startHandle : parts.endHandle);

        expect(fills).toHaveLength(1);
        expect(fills[0]!.style.color).toBe(0xc9d3df);
        expect(fills[0]!.style.alpha).toBe(1);
        expect(fills[0]!.bounds.minX).toBeCloseTo(left);
        expect(fills[0]!.bounds.maxX).toBeCloseTo(right);
        // the 86 px bar's 2 px border covers y 0–1 and 85–86
        expect(fills[0]!.bounds.minY).toBeCloseTo(1);
        expect(fills[0]!.bounds.maxY).toBeCloseTo(85);
      },
    );

    it.each(['start', 'end'] as const)(
      'draws the %s handle’s grip as two 1 px lines about 20 px long, centred',
      (which) => {
        const parts = partsOf(makeBar());
        const handle = which === 'start' ? parts.startHandle : parts.endHandle;
        const { fills, strokes } = handleDrawing(handle);

        expect(strokes.length).toBeGreaterThan(0);
        for (const stroke of strokes) {
          expect(stroke.style.color).toBe(0x556070);
          expect(stroke.style.width).toBe(1);
        }
        const lines = strokes.flatMap((stroke) => [stroke.bounds]);
        const minY = Math.min(...lines.map((b) => b.minY));
        const maxY = Math.max(...lines.map((b) => b.maxY));
        const minX = Math.min(...lines.map((b) => b.minX));
        const maxX = Math.max(...lines.map((b) => b.maxX));
        // centred on the bar's middle (43) and on the handle's fill
        expect(maxY - minY).toBeCloseTo(20);
        expect((minY + maxY) / 2).toBeCloseTo(43);
        expect((minX + maxX) / 2).toBeCloseTo((fills[0]!.bounds.minX + fills[0]!.bounds.maxX) / 2);
        // the lines' paths (not their strokes): two vertical lines 2 px
        // apart, so 1 px of the handle shows between them (one line would
        // span 0)
        expect(maxX - minX).toBeCloseTo(2);
      },
    );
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

    it.each([
      [
        'a servo lane: the die, the servo and its arm',
        ScriptChannelType.SERVO,
        servoSpan(),
        [28, 28, 28],
      ],
      [
        'a GPIO lane: the die, and the arrows either side',
        ScriptChannelType.GPIO,
        gpioSpan(),
        [28, 20, 36],
      ],
    ])(
      'centres the icons in the icon zone, after the start handle (x 28), on %s',
      async (_case, scriptChannelType, scriptEvent, xs) => {
        const bar = makeBar({
          scriptEvent: scriptEvent as PixiSpanEventOptions['scriptEvent'],
          scriptChannelType,
        });
        await resolveAll();

        expect(partsOf(bar).icons.children.map((icon) => icon.x)).toEqual(xs);
      },
    );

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

  // A press drags the span's body, or resizes it from an edge (T-024) by its
  // handle, judged on the drawn width, so a widened bar's handles work too
  // (T-028).
  describe('a press and the cursor', () => {
    // 6000 px over 600 s is 10 px/s: [10, 20) is 100 px long from x 100.
    function barAt(time: number, endTime: number, timelineWidth = 6000) {
      const scriptEvent = { ...servoSpan(), time, endTime } as PixiSpanEventOptions['scriptEvent'];
      return makeBar({ scriptEvent, timelineWidth });
    }

    function pointer(x: number, buttons = 0) {
      return { global: { x, y: 20 }, buttons, button: 0 } as unknown as FederatedPointerEvent;
    }

    it('hands a press to onPointerDown, with the bar', () => {
      const onPointerDown = vi.fn();
      const bar = makeBar({ onPointerDown });
      const event = pointer(700);

      bar.emit('pointerdown', event);

      expect(onPointerDown).toHaveBeenCalledWith(event, bar);
    });

    it.each([
      [100, 'start'],
      [107.9, 'start'],
      [108, 'body'],
      [191.9, 'body'],
      [192, 'end'],
      [200, 'end'],
    ])('drags a 100 px span pressed at x %f by its %s', (x, mode) => {
      expect(barAt(10, 20).dragModeAt({ x, y: 20 })).toBe(mode);
    });

    it.each([
      [100, 'start'],
      [107.9, 'start'],
      [108, 'body'],
      // the greyed-out part, past the true end at 120
      [135, 'body'],
      [147.9, 'body'],
      // the end handle, at the drawn end
      [148, 'end'],
      [155.9, 'end'],
    ])('drags a 20 px span, drawn widened to 56 px, pressed at x %f by its %s', (x, mode) => {
      const bar = barAt(10, 12);
      expect(bar.boxWidth).toBe(56);
      expect(bar.dragModeAt({ x, y: 20 })).toBe(mode);
    });

    it('judges the drawn width at the current zoom', () => {
      const bar = barAt(10, 20);
      expect(bar.dragModeAt({ x: 195, y: 20 })).toBe('end');

      // 3000 px: [10, 20) is 50 px from x 50, drawn 56 px, its end handle 98–106
      bar.updatePosition(3000);

      expect(bar.dragModeAt({ x: 95, y: 20 })).toBe('body');
      expect(bar.dragModeAt({ x: 101, y: 20 })).toBe('end');
    });

    it('offers grab, and ew-resize over a handle, but not while a button is held', () => {
      const bar = barAt(10, 20);
      expect(bar.cursor).toBe('grab');

      bar.emit('pointermove', pointer(101));
      expect(bar.cursor).toBe('ew-resize');
      bar.emit('pointermove', pointer(150));
      expect(bar.cursor).toBe('grab');
      bar.emit('pointermove', pointer(199));
      expect(bar.cursor).toBe('ew-resize');

      // a drag sets its own cursor (useEventBoxes)
      bar.cursor = 'grabbing';
      bar.emit('pointermove', pointer(101, 1));
      expect(bar.cursor).toBe('grabbing');
    });

    it('offers ew-resize over a widened bar’s end handle, past its true end', () => {
      const bar = barAt(10, 12);

      bar.emit('pointermove', pointer(130));
      expect(bar.cursor).toBe('grab');
      bar.emit('pointermove', pointer(152));
      expect(bar.cursor).toBe('ew-resize');
    });
  });

  // The time at the bar's drawn right edge, as last laid out (T-028): where a
  // widened bar's end handle takes the span's end.
  describe('drawnEndS', () => {
    function span1012(timelineWidth: number) {
      const scriptEvent = {
        ...servoSpan(),
        time: 10,
        endTime: 12,
      } as PixiSpanEventOptions['scriptEvent'];
      return makeBar({ scriptEvent, timelineWidth });
    }

    it('is the drawn end of a widened bar: 56 px at 2.5 px/s from 10 s is 32.4 s', () => {
      expect(span1012(1500).drawnEndS()).toBeCloseTo(32.4, 9);
    });

    it('is the span’s end when the bar isn’t widened', () => {
      expect(span1012(36000).drawnEndS()).toBe(12);
    });

    it('follows a zoom', () => {
      const bar = span1012(36000);
      bar.updatePosition(1500);
      expect(bar.drawnEndS()).toBeCloseTo(32.4, 9);
      bar.updatePosition(36000);
      expect(bar.drawnEndS()).toBe(12);
    });

    it('is the drawn end of a span stored ending before it starts (a hand edit), drawn widened', () => {
      const scriptEvent = {
        ...servoSpan(),
        time: 10,
        endTime: 9,
      } as PixiSpanEventOptions['scriptEvent'];
      expect(makeBar({ scriptEvent, timelineWidth: 1500 }).drawnEndS()).toBeCloseTo(32.4, 9);
    });

    // NaN stops the drag and logs it (clampSpanEdge's target check), where an
    // Infinity would throw the end to the next event or 600 s with no log.
    // A string is already refused by the clamp's checks, so for it this is
    // defence in depth. Neither can be reached today.
    it.each([
      ['a timeline width of 0 (a drawn end at Infinity)', { time: 10, endTime: 12 }, 0],
      ['a start stored as text (a drawn end of "1022.4")', { time: '10', endTime: 12 }, 1500],
    ])('is NaN, not Infinity or text, on %s', (_case, times, timelineWidth) => {
      const scriptEvent = {
        ...servoSpan(),
        ...times,
      } as unknown as PixiSpanEventOptions['scriptEvent'];
      expect(makeBar({ scriptEvent, timelineWidth }).drawnEndS()).toBeNaN();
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
