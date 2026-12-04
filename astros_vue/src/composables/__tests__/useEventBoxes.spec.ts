import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { ref } from 'vue';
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
  options: { onPointerTap: (event: FederatedPointerEvent, scriptEvent: ScriptEvent) => void };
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
let row: Container;
let background: Container;
let boxes: ReturnType<typeof useEventBoxes>;

beforeEach(() => {
  onEditEvent = vi.fn<(event: ScriptEvent) => void>();
  boxes = useEventBoxes(ref(36000), 600, 96, onEditEvent, ref(false), () => 'summary');
  row = new Container();
  background = new Container();
  row.addChild(background);
});

function add(event: ScriptEvent) {
  boxes.addEventBox(row, CHANNEL, event, ScriptChannelType.GPIO);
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

  describe('positions', () => {
    it('sizes a bar for the timeline width and centres a point box on its time', () => {
      add(span('s', 10, 15));
      add(point('p', 20));

      boxes.updateEventBoxPositions(CHANNEL);

      expect(boxFor('s').updatePosition).toHaveBeenCalledWith(36000);
      expect(boxFor('p').x).toBe(1200);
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

    it('swallows the first left tap after a box drag, as a point box does', () => {
      add(span('s', 10, 15));
      const bar = boxFor('s');
      boxes.hasEventBoxDragged.value = true;

      bar.options.onPointerTap(tapEvent(0), bar.scriptEvent);
      expect(onEditEvent).not.toHaveBeenCalled();
      expect(boxes.hasEventBoxDragged.value).toBe(false);

      bar.options.onPointerTap(tapEvent(0), bar.scriptEvent);
      expect(onEditEvent).toHaveBeenCalledOnce();
    });
  });
});
