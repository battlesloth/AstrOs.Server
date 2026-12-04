import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { ref, type Ref } from 'vue';
import { Container, type FederatedPointerEvent } from 'pixi.js';
import { ModuleSubType, ModuleType, ScriptChannelType } from '@/enums';
import type { ScriptEvent } from '@/models';
import { useEventBoxes } from '@/composables/useEventBoxes';
import { PixiChannelEvent } from '@/pixiComponents/pixiChannelEvent';
import { PixiSpanEvent } from '@/pixiComponents/pixiSpanEvent';

// The real boxes draw (a bar measures its text on a canvas, which jsdom
// lacks), so both are stand-ins that keep the options they were built with
// and record what the composable asks of them. They stay Containers, so the
// composable's instanceof checks and the row's child order are real.
vi.mock('@/pixiComponents/pixiChannelEvent', async () => {
  const { Container } = await import('pixi.js');
  class PixiChannelEvent extends Container {
    options: Record<string, unknown> & { scriptEvent: unknown; scriptChannelType: unknown };
    scriptEvent: unknown;
    scriptChannelType: unknown;
    deciseconds: number;
    rebuild = vi.fn();
    wasDestroyed = false;
    constructor(options: PixiChannelEvent['options'] & { deciseconds: number }) {
      super();
      this.options = options;
      this.scriptEvent = options.scriptEvent;
      this.scriptChannelType = options.scriptChannelType;
      this.deciseconds = options.deciseconds;
    }
    override destroy(options?: Parameters<Container['destroy']>[0]) {
      this.wasDestroyed = true;
      super.destroy(options);
    }
  }
  return { PixiChannelEvent };
});

vi.mock('@/pixiComponents/pixiSpanEvent', async () => {
  const { Container } = await import('pixi.js');
  class PixiSpanEvent extends Container {
    options: Record<string, unknown> & { scriptEvent: unknown; scriptChannelType: unknown };
    scriptEvent: unknown;
    scriptChannelType: unknown;
    rebuild = vi.fn();
    updatePosition = vi.fn();
    wasDestroyed = false;
    constructor(options: PixiSpanEvent['options']) {
      super();
      this.options = options;
      this.scriptEvent = options.scriptEvent;
      this.scriptChannelType = options.scriptChannelType;
    }
    override destroy(options?: Parameters<Container['destroy']>[0]) {
      this.wasDestroyed = true;
      super.destroy(options);
    }
  }
  return { PixiSpanEvent };
});

type Fake = Container & {
  options: {
    onPointerTap: (event: FederatedPointerEvent, scriptEvent: ScriptEvent) => void;
    onPointerDown?: (event: FederatedPointerEvent, box: unknown) => void;
    summarize?: (event: ScriptEvent) => string;
    scriptChannelType: ScriptChannelType;
  };
  scriptEvent: ScriptEvent;
  rebuild: ReturnType<typeof vi.fn>;
  updatePosition?: ReturnType<typeof vi.fn>;
  wasDestroyed: boolean;
};

const CHANNEL = 'ch1';

function point(id: string, time: number): ScriptEvent {
  return {
    id,
    scriptChannel: CHANNEL,
    moduleType: ModuleType.GPIO,
    moduleSubType: ModuleSubType.GENERIC_GPIO,
    time,
    endTime: null,
    event: { setHigh: true },
  };
}

function span(id: string, time: number, endTime: number): ScriptEvent {
  return { ...point(id, time), endTime, event: { minGapMs: 50, maxGapMs: 400 } };
}

function tapEvent(button: number) {
  return { button, stopPropagation: vi.fn() } as unknown as FederatedPointerEvent & {
    stopPropagation: ReturnType<typeof vi.fn>;
  };
}

let onEditEvent: Mock<(event: ScriptEvent) => void>;
let width: Ref<number>;
let isDraggingTimeline: Ref<boolean>;
let row: Container;
let background: Container;
let boxes: ReturnType<typeof useEventBoxes>;

beforeEach(() => {
  onEditEvent = vi.fn<(event: ScriptEvent) => void>();
  width = ref(36000);
  isDraggingTimeline = ref(false);
  boxes = useEventBoxes(
    width,
    600,
    96,
    onEditEvent,
    isDraggingTimeline,
    (event) => `summary of ${event.id}`,
  );
  row = new Container();
  background = new Container();
  row.addChild(background);
});

function add(event: ScriptEvent, channelType = ScriptChannelType.GPIO) {
  boxes.addEventBox(row, CHANNEL, event, channelType);
}

function tracked(): Fake[] {
  return (boxes.channelEventBoxes.value.get(CHANNEL) ?? []) as unknown as Fake[];
}

function boxFor(id: string): Fake {
  const box = tracked().find((b) => b.scriptEvent.id === id);
  if (!box) throw new Error(`no box for ${id}`);
  return box;
}

function rowOrder(): string[] {
  return row.children.map((child) =>
    child === background ? 'background' : (child as unknown as Fake).scriptEvent.id,
  );
}

describe('useEventBoxes', () => {
  describe('adding', () => {
    it('gives a span a bar and a point a box, reading a missing endTime as a point', () => {
      add(span('s', 10, 15));
      add(point('p', 20));
      const legacy = point('old', 30);
      delete (legacy as Partial<ScriptEvent>).endTime;
      add(legacy);

      expect(boxFor('s')).toBeInstanceOf(PixiSpanEvent);
      expect(boxFor('p')).toBeInstanceOf(PixiChannelEvent);
      expect(boxFor('old')).toBeInstanceOf(PixiChannelEvent);
    });

    it('puts a bar under the row’s point boxes, so a point on its end stays on top', () => {
      add(point('p1', 15));
      add(span('s1', 10, 15));
      add(point('p2', 40));
      add(span('s2', 20, 30));

      expect(rowOrder()).toEqual(['background', 's1', 's2', 'p1', 'p2']);
    });

    it('builds a bar for the current width, the lane type and the summary', () => {
      width.value = 1500;
      add(span('s', 10, 15), ScriptChannelType.SERVO);

      expect(boxFor('s').options).toMatchObject({
        rowHeight: 96,
        timelineWidth: 1500,
        timelineDurationSeconds: 600,
        scriptChannelType: ScriptChannelType.SERVO,
      });
      expect(boxFor('s').options.summarize!(span('x', 1, 2))).toBe('summary of x');
    });

    it('puts a bar on top of a row with no point boxes', () => {
      add(span('s', 10, 15));
      expect(rowOrder()).toEqual(['background', 's']);
    });
  });

  describe('rebuilding after an edit', () => {
    it('rebuilds a box in place when it is still the same kind', () => {
      add(span('s', 10, 15));
      const bar = boxFor('s');

      boxes.rebuildEventBox(CHANNEL, 's');

      expect(bar.rebuild).toHaveBeenCalledOnce();
      expect(boxFor('s')).toBe(bar);
    });

    it('replaces a point that became a span with a bar, under the points, in the same slot', () => {
      add(point('a', 10));
      add(point('b', 20));
      const old = boxFor('a');

      old.scriptEvent.endTime = 15;
      boxes.rebuildEventBox(CHANNEL, 'a');

      const bar = tracked()[0]!;
      expect(bar).toBeInstanceOf(PixiSpanEvent);
      expect(bar.scriptEvent).toBe(old.scriptEvent);
      expect(rowOrder()).toEqual(['background', 'a', 'b']);
      expect(row.children[1]).toBe(bar);
      expect(old.wasDestroyed).toBe(true);
      expect(old.parent).toBeNull();
      expect(old.rebuild).not.toHaveBeenCalled();
    });

    it('builds the replacement for the lane the old box was on', () => {
      add(point('a', 10), ScriptChannelType.SERVO);

      boxFor('a').scriptEvent.endTime = 15;
      boxes.rebuildEventBox(CHANNEL, 'a');

      expect(boxFor('a').options.scriptChannelType).toBe(ScriptChannelType.SERVO);
    });

    it('replaces a span that became a point with a box, on top, in the same slot', () => {
      add(span('s', 10, 15));
      add(point('p', 20));
      const old = boxFor('s');

      old.scriptEvent.endTime = null;
      boxes.rebuildEventBox(CHANNEL, 's');

      const box = tracked()[0]!;
      expect(box).toBeInstanceOf(PixiChannelEvent);
      expect(box.scriptEvent).toBe(old.scriptEvent);
      expect(rowOrder()).toEqual(['background', 'p', 's']);
      expect(old.wasDestroyed).toBe(true);
      expect(old.parent).toBeNull();
    });
  });

  describe('dragging a point box', () => {
    it('starts no drag while the timeline pans, also for a box a span became', () => {
      add(span('s', 10, 15));
      boxFor('s').scriptEvent.endTime = null;
      boxes.rebuildEventBox(CHANNEL, 's');
      const box = boxFor('s');
      const press = () =>
        box.options.onPointerDown!(
          { global: { x: 100 }, stopPropagation: vi.fn() } as unknown as FederatedPointerEvent,
          box,
        );

      isDraggingTimeline.value = true;
      press();
      expect(boxes.isDraggingEventBox.value).toBe(false);

      isDraggingTimeline.value = false;
      press();
      expect(boxes.isDraggingEventBox.value).toBe(true);
      expect(boxes.draggedEventBox.value).toBe(box);
    });
  });

  describe('positions', () => {
    it('sizes a bar for the timeline width and places a point box at its time', () => {
      add(span('s', 10, 15));
      add(point('p', 20));

      boxes.updateEventBoxPositions(CHANNEL);

      expect(boxFor('s').updatePosition).toHaveBeenCalledWith(36000);
      expect(boxFor('p').x).toBe(1200);
    });

    it('follows a zoom: every channel’s bars take the new width, and point boxes their new place', () => {
      add(span('s', 10, 15));
      add(point('p', 20));
      width.value = 1500;
      boxFor('p').scriptEvent.time = 30;

      boxes.updateAllEventBoxPositions();

      expect(boxFor('s').updatePosition).toHaveBeenCalledWith(1500);
      expect(boxFor('p').x).toBe(75);
    });
  });

  describe('removing', () => {
    it('detaches and destroys a bar', () => {
      add(span('s', 10, 15));
      const bar = boxFor('s');

      boxes.removeEventBox(CHANNEL, 's');

      expect(tracked()).toEqual([]);
      expect(bar.parent).toBeNull();
      expect(bar.wasDestroyed).toBe(true);
    });

    it('removes only the box asked for', () => {
      add(span('s1', 10, 15));
      add(point('p', 20));
      add(span('s2', 30, 35));
      const [s1, p] = [boxFor('s1'), boxFor('p')];

      boxes.removeEventBox(CHANNEL, 's2');

      expect(tracked().map((b) => b.scriptEvent.id)).toEqual(['s1', 'p']);
      expect(rowOrder()).toEqual(['background', 's1', 'p']);
      expect(s1.wasDestroyed || p.wasDestroyed).toBe(false);
    });

    it('detaches and destroys bars and boxes when their channel goes', () => {
      add(span('s', 10, 15));
      add(point('p', 20));
      const all = [...tracked()];

      boxes.removeAllEventBoxesForChannel(CHANNEL);

      expect(boxes.channelEventBoxes.value.has(CHANNEL)).toBe(false);
      expect(all.every((b) => b.wasDestroyed && b.parent === null)).toBe(true);
      expect(rowOrder()).toEqual(['background']);
    });
  });

  describe('a tap on a bar', () => {
    it('opens the span with a left tap, and stops the row from adding an event', () => {
      add(span('s', 10, 15));
      const bar = boxFor('s');
      const tap = tapEvent(0);

      bar.options.onPointerTap(tap, bar.scriptEvent);

      expect(onEditEvent).toHaveBeenCalledWith(bar.scriptEvent);
      expect(tap.stopPropagation).toHaveBeenCalled();
    });

    it.each([
      ['middle', 1],
      ['right', 2],
    ])('ignores a %s tap, but still stops the row from adding an event', (_name, button) => {
      add(span('s', 10, 15));
      const bar = boxFor('s');
      const tap = tapEvent(button);

      bar.options.onPointerTap(tap, bar.scriptEvent);

      expect(onEditEvent).not.toHaveBeenCalled();
      expect(tap.stopPropagation).toHaveBeenCalled();
    });

    // A bar can't be dragged (T-024), so a set flag is left over from a
    // point box drag released off its box and row, which stays set until the
    // next point box press or left tap on a row.
    it('opens on a left tap even with a point box’s drag flag left set, and clears it', () => {
      add(span('s', 10, 15));
      const bar = boxFor('s');
      boxes.hasEventBoxDragged.value = true;
      const tap = tapEvent(0);

      bar.options.onPointerTap(tap, bar.scriptEvent);

      expect(onEditEvent).toHaveBeenCalledOnce();
      expect(boxes.hasEventBoxDragged.value).toBe(false);
      expect(tap.stopPropagation).toHaveBeenCalled();
    });

    it.each([
      ['middle', 1],
      ['right', 2],
    ])('leaves a point box’s drag flag alone on a %s tap', (_name, button) => {
      add(span('s', 10, 15));
      const bar = boxFor('s');
      boxes.hasEventBoxDragged.value = true;

      bar.options.onPointerTap(tapEvent(button), bar.scriptEvent);

      expect(boxes.hasEventBoxDragged.value).toBe(true);
    });
  });
});
