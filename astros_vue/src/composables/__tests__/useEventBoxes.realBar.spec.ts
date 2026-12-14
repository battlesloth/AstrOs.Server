import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ref, type Ref } from 'vue';
import { Assets, Container, type FederatedPointerEvent, type Graphics } from 'pixi.js';
import { ModuleSubType, ModuleType, ScriptChannelType } from '@/enums';
import type { ScriptEvent } from '@/models';
import { useEventBoxes } from '@/composables/useEventBoxes';
import { PixiSpanEvent } from '@/pixiComponents/pixiSpanEvent';

// useEventBoxes.spec.ts drives the composable with stand-in bars, and
// pixiSpanEvent.spec.ts drives the real bar alone. Here the real bar goes
// through the composable, so what an end-handle drag does to the bar on
// screen is pinned end to end: the drawn width, the press, the drawn end
// read at the press, the clamp, and the bar laid out again (T-028). Only
// text measuring (a canvas, which jsdom lacks) and icon loads are stubbed.
vi.mock('@/pixiComponents/helpers', () => ({
  wrapText: vi.fn((text: string) => text),
}));

const CHANNEL = 'ch1';

// 2.5 px per second at the farthest zoom: 1 px is 0.4 s. A span [10, 12] is
// 5 px long from x 25, drawn 56 px wide (to x 81): its end handle covers x
// 73–81, and its drawn end is 32.4 s.
const FARTHEST = 1500;
const ON_END_HANDLE = 77;

function span(time: number, endTime: number): ScriptEvent {
  return {
    id: 's',
    scriptChannel: CHANNEL,
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
    time,
    endTime,
    event: { minGapMs: 50, maxGapMs: 400 },
  };
}

let width: Ref<number>;
let boxes: ReturnType<typeof useEventBoxes>;
let row: Container;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.spyOn(Assets, 'load').mockImplementation((() => new Promise(() => {})) as never);
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
  width = ref(FARTHEST);
  boxes = useEventBoxes(width, 600, 96, vi.fn(), ref(false), () => 'summary');
  row = new Container();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function addBar(event: ScriptEvent): PixiSpanEvent {
  boxes.addEventBox(row, CHANNEL, event, ScriptChannelType.GPIO);
  const bar = boxes.channelEventBoxes.value.get(CHANNEL)![0];
  expect(bar).toBeInstanceOf(PixiSpanEvent);
  return bar as PixiSpanEvent;
}

function press(bar: PixiSpanEvent, x: number) {
  bar.emit('pointerdown', {
    global: { x, y: 10 },
    button: 0,
    stopPropagation: vi.fn(),
  } as unknown as FederatedPointerEvent);
}

function layer(bar: PixiSpanEvent, label: string): Graphics {
  return bar.getChildByLabel(label) as Graphics;
}

describe('useEventBoxes with the real bar', () => {
  it('an end-handle drag on a widened bar takes the end to the handle, and lays the bar out as it goes', () => {
    const bar = addBar(span(10, 12));

    press(bar, ON_END_HANDLE);
    expect(bar.cursor).toBe('ew-resize');

    // 3 px right of the press: the end goes to the drawn end plus 1.2 s, and
    // the bar is no longer widened (23.6 s is 59 px).
    boxes.handleEventBoxDrag(ON_END_HANDLE + 3);
    expect([bar.scriptEvent.time, bar.scriptEvent.endTime]).toEqual([10, 33.6]);
    expect(bar.boxWidth).toBeCloseTo(59);
    expect(layer(bar, 'extension').visible).toBe(false);
    expect(layer(bar, 'true-end').visible).toBe(false);
    expect(layer(bar, 'end-handle').x).toBeCloseTo(51);

    // 3 px left of the press: 21.2 s is 53 px, so widened again, its true
    // end marked.
    boxes.handleEventBoxDrag(ON_END_HANDLE - 3);
    expect(bar.scriptEvent.endTime).toBe(31.2);
    expect(bar.boxWidth).toBe(56);
    expect(layer(bar, 'true-end').visible).toBe(true);

    boxes.endEventBoxDrag(ON_END_HANDLE - 3);
    expect(bar.cursor).toBe('grab');
    expect(error).not.toHaveBeenCalled();
  });

  it('lands an end-handle drag released 3 px from the press, with no move between', () => {
    const bar = addBar(span(10, 12));

    press(bar, ON_END_HANDLE);
    boxes.endEventBoxDrag(ON_END_HANDLE + 3);

    expect([bar.scriptEvent.time, bar.scriptEvent.endTime]).toEqual([10, 33.6]);
  });

  it('reads the drawn end at the zoom the bar was last laid out at, when a zoom comes between adding and the press', () => {
    width.value = 36000;
    const bar = addBar(span(10, 12));
    width.value = FARTHEST;
    boxes.updateAllEventBoxPositions();

    press(bar, ON_END_HANDLE);
    boxes.handleEventBoxDrag(ON_END_HANDLE + 3);

    expect(bar.scriptEvent.endTime).toBe(33.6);
  });

  // useEventBoxes reads a null end as NaN at the press, so the clamp throws;
  // the real bar draws such a span widened, with a finite drawn end.
  it('stops an end-handle drag of a span an edit turned into a point, and logs it', () => {
    const bar = addBar(span(10, 12));
    bar.scriptEvent.endTime = null;
    expect(bar.drawnEndS()).toBeCloseTo(32.4, 9);

    press(bar, ON_END_HANDLE);
    boxes.handleEventBoxDrag(ON_END_HANDLE + 3);
    boxes.endEventBoxDrag(ON_END_HANDLE + 3);

    expect([bar.scriptEvent.time, bar.scriptEvent.endTime]).toEqual([10, null]);
    expect(bar.cursor).toBe('grab');
    expect(error).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/'s'.*'ch1'/), expect.any(Error));
  });
});
