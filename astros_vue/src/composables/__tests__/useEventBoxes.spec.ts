import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { ref, type Ref } from 'vue';
import { Container, type FederatedPointerEvent } from 'pixi.js';
import { ModuleSubType, ModuleType, ScriptChannelType } from '@/enums';
import type { ScriptEvent } from '@/models';
import { useEventBoxes } from '@/composables/useEventBoxes';
import type { SpanDragMode } from '@/utils/spanRules';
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
    // Where a press lands: the real bar asks spanDragMode.
    dragModeAt = vi.fn((): SpanDragMode => 'body');
    // The time at the drawn right edge. The stand-in is never widened: it
    // gives the span's end, as the real bar does when not widened (a null end
    // gives NaN here, where the real bar draws it widened). Tests of a
    // widened bar set the drawn end (pixiSpanEvent.spec.ts pins the real
    // one; useEventBoxes.realBar.spec.ts runs it through this composable).
    drawnEndS = vi.fn((): number => (this.scriptEvent as ScriptEvent).endTime ?? NaN);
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
    summarize?: (event: ScriptEvent, channelType: ScriptChannelType) => string;
    scriptChannelType: ScriptChannelType;
  };
  scriptEvent: ScriptEvent;
  rebuild: ReturnType<typeof vi.fn>;
  updatePosition?: ReturnType<typeof vi.fn>;
  dragModeAt?: Mock<() => SpanDragMode>;
  drawnEndS?: Mock<() => number>;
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

function pressEvent(x: number, button = 0) {
  return {
    global: { x, y: 0 },
    button,
    stopPropagation: vi.fn(),
  } as unknown as FederatedPointerEvent & {
    stopPropagation: ReturnType<typeof vi.fn>;
  };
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
    (event, channelType) => `${ScriptChannelType[channelType]} summary of ${event.id}`,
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

function time(id: string): number {
  return boxFor(id).scriptEvent.time;
}

function endTime(id: string): number | null {
  return boxFor(id).scriptEvent.endTime;
}

// Where the pointer last was: a release lands there unless a test says.
let pointerX = 0;

function press(id: string, x = 1000, button = 0) {
  const box = boxFor(id);
  const event = pressEvent(x, button);
  pointerX = x;
  box.options.onPointerDown!(event, box);
  return event;
}

function move(x: number) {
  pointerX = x;
  boxes.handleEventBoxDrag(x);
}

function release(x = pointerX) {
  boxes.endEventBoxDrag(x);
}

function tap(id: string, button = 0) {
  const box = boxFor(id);
  box.options.onPointerTap(tapEvent(button), box.scriptEvent);
}

// The row's children, bottom to top: the background, the lane's overlap
// stripes (T-029; useEventBoxes.layers.spec.ts tests them with real boxes),
// then the boxes by event id.
function rowOrder(): string[] {
  return row.children.map((child) => {
    if (child === background) return 'background';
    if (child.label === 'overlap-stripes') return 'stripes';
    return (child as unknown as Fake).scriptEvent.id;
  });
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

    it('puts bars under the row’s point boxes, each kind in time order, so a point on a span’s end is on top', () => {
      // each kind added later-first, so the order is the default's, not the adds'
      add(point('p2', 40));
      add(span('s2', 20, 30));
      add(point('p1', 15));
      add(span('s1', 10, 15));

      expect(rowOrder()).toEqual(['background', 'stripes', 's1', 's2', 'p1', 'p2']);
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
      // summarizeSpan itself, not a wrapper bound to the lane: the bar passes
      // it its own lane type, so another type reaches it unchanged
      expect(boxFor('s').options.summarize!(span('x', 1, 2), ScriptChannelType.GPIO)).toBe(
        'GPIO summary of x',
      );
    });

    it('puts a bar on top of a row with no point boxes', () => {
      add(span('s', 10, 15));
      expect(rowOrder()).toEqual(['background', 'stripes', 's']);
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
      expect(rowOrder()).toEqual(['background', 'stripes', 'a', 'b']);
      expect(row.children[2]).toBe(bar);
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

    // In the default order, as a new box: the view raises an edited box after
    // the rebuild (T-029).
    it('replaces a span that became a point with a box, in the default order, in the same slot', () => {
      add(span('s', 10, 15));
      add(point('p', 20));
      const old = boxFor('s');

      old.scriptEvent.endTime = null;
      boxes.rebuildEventBox(CHANNEL, 's');

      const box = tracked()[0]!;
      expect(box).toBeInstanceOf(PixiChannelEvent);
      expect(box.scriptEvent).toBe(old.scriptEvent);
      expect(rowOrder()).toEqual(['background', 'stripes', 's', 'p']);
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
          {
            global: { x: 100 },
            button: 0,
            stopPropagation: vi.fn(),
          } as unknown as FederatedPointerEvent,
          box,
        );

      // 60 px per second: 300 px is 5 s
      isDraggingTimeline.value = true;
      press();
      move(400);
      expect(time('s')).toBe(10);

      isDraggingTimeline.value = false;
      press();
      move(400);
      expect(time('s')).toBe(15);
    });
  });

  describe('the event under the pointer', () => {
    it('is the box’s own event, hit on the box or on anything inside it', () => {
      const p = point('p', 10);
      add(p);
      add(span('s', 20, 30));
      const icon = new Container();
      const iconPart = new Container();
      icon.addChild(iconPart);
      boxFor('s').addChild(icon);

      expect(boxes.scriptEventAt(boxFor('p'))).toBe(p);
      expect(boxes.scriptEventAt(iconPart)).toBe(boxFor('s').scriptEvent);
    });

    it('is null for the row, its background, and nothing at all', () => {
      add(point('p', 10));

      expect(boxes.scriptEventAt(row)).toBeNull();
      expect(boxes.scriptEventAt(background)).toBeNull();
      expect(boxes.scriptEventAt(null)).toBeNull();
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
      expect(rowOrder()).toEqual(['background', 'stripes', 's1', 'p']);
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

  describe.each([
    ['a bar', () => span('s', 10, 15)],
    ['a point box', () => point('s', 10)],
  ])('a tap on %s', (_kind, event) => {
    it('opens the event with a left tap, and stops the row from adding one', () => {
      add(event());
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
      add(event());
      const bar = boxFor('s');
      const tap = tapEvent(button);

      bar.options.onPointerTap(tap, bar.scriptEvent);

      expect(onEditEvent).not.toHaveBeenCalled();
      expect(tap.stopPropagation).toHaveBeenCalled();
    });

    // Since T-024 the flag can't be left over: a drag's release clears it a
    // tick later. So a set flag means this tap ends the box's own drag, or a
    // press the event menu took.
    it('swallows a left tap while the drag flag is set, and clears it', () => {
      add(event());
      const bar = boxFor('s');
      boxes.hasEventBoxDragged.value = true;
      const tap = tapEvent(0);

      bar.options.onPointerTap(tap, bar.scriptEvent);

      expect(onEditEvent).not.toHaveBeenCalled();
      expect(boxes.hasEventBoxDragged.value).toBe(false);
      expect(tap.stopPropagation).toHaveBeenCalled();
    });

    it.each([
      ['middle', 1],
      ['right', 2],
    ])('leaves the drag flag alone on a %s tap', (_name, button) => {
      add(event());
      const bar = boxFor('s');
      boxes.hasEventBoxDragged.value = true;

      bar.options.onPointerTap(tapEvent(button), bar.scriptEvent);

      expect(boxes.hasEventBoxDragged.value).toBe(true);
    });
  });

  // T-024: every drag stops at the boundary T-021's clamps set, writing the
  // store on every move; nothing snaps back.
  describe('dragging', () => {
    // 10 px per second: 1 px is 0.1 s.
    beforeEach(() => {
      width.value = 6000;
    });

    describe('a point', () => {
      it('moves freely on a lane without spans, as before: past other points, and stops at 0 and 600', () => {
        add(point('p', 10));
        add(point('q', 12));
        const box = boxFor('p') as Fake & { deciseconds: number };

        press('p');
        move(1050);
        expect([time('p'), box.deciseconds, box.x]).toEqual([15, 15, 150]);

        move(-100000);
        expect(time('p')).toBe(0);
        move(100000);
        expect(time('p')).toBe(600);
      });

      it('lands on the 0.1 s grid on a lane without spans, as before', () => {
        // 60 px per second: 7 px is 0.1166… s
        width.value = 36000;
        add(point('p', 10));

        press('p');
        move(1007);

        expect(time('p')).toBe(10.1);
      });

      it('ignores the other points on a lane without spans, a neighbour with a bad time included', () => {
        add(point('p', 10));
        add(point('q', 12));
        boxFor('q').scriptEvent.time = NaN;

        press('p');
        move(1050);

        expect(time('p')).toBe(15);
      });

      it('stops at 0 and 600 on a lane without spans for a pointer at ±Infinity, logging nothing', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
          add(point('p', 10));

          press('p');
          move(Infinity);
          expect(time('p')).toBe(600);
          move(-Infinity);
          expect(time('p')).toBe(0);
          expect(error).not.toHaveBeenCalled();
        } finally {
          error.mockRestore();
        }
      });

      // T-049: as a bar, so a middle press pans the timeline and a right
      // press is free for the event menu.
      it.each([
        ['middle', 1],
        ['right', 2],
      ])('starts no drag on a %s press, and lets it through', (_name, button) => {
        add(point('p', 10));

        const event = press('p', 1000, button);
        expect(boxes.isDraggingEventBox()).toBe(false);
        move(1050);
        release();

        expect(time('p')).toBe(10);
        expect(event.stopPropagation).not.toHaveBeenCalled();
      });

      it('stops one step before a span’s start, coming from the left, however far it goes', () => {
        add(span('s', 20, 30));
        add(point('p', 10));

        press('p');
        move(1150);
        expect(time('p')).toBe(19.9);
        expect(boxFor('p').x).toBeCloseTo(199);
        move(100000);
        expect(time('p')).toBe(19.9);
      });

      it('stops on a span’s end, coming from the right', () => {
        add(span('s', 20, 30));
        add(point('p', 40));

        press('p');
        move(850);
        expect(time('p')).toBe(30);
      });
    });

    describe('a span', () => {
      function bar(id: string) {
        return boxFor(id) as Fake & {
          updatePosition: ReturnType<typeof vi.fn>;
          dragModeAt: Mock<() => SpanDragMode>;
          drawnEndS: Mock<() => number>;
        };
      }

      it('asks the bar what the press drags, from where it landed', () => {
        add(span('s', 10, 15));

        const event = press('s', 1234);

        expect(bar('s').dragModeAt).toHaveBeenCalledWith(event.global);
      });

      it('moves whole by its body, keeping its length, and is laid out for the width', () => {
        add(span('s', 10, 15));

        press('s');
        move(1050);

        expect([time('s'), endTime('s')]).toEqual([15, 20]);
        expect(bar('s').updatePosition).toHaveBeenLastCalledWith(6000);
      });

      it('moved whole, lands its end on the next event and its start one step after a point behind', () => {
        add(point('a', 5));
        add(span('s', 10, 15));
        add(point('b', 30));

        press('s');
        move(1300);
        expect([time('s'), endTime('s')]).toEqual([25, 30]);
        move(700);
        expect([time('s'), endTime('s')]).toEqual([5.1, 10.1]);
      });

      it('moved whole, writes its end on the grid, where 0.1 + 0.2 would not be', () => {
        add(span('s', 5, 5.2));

        press('s');
        move(951);

        expect([time('s'), endTime('s')]).toEqual([0.1, 0.3]);
      });

      it('moved whole, keeps its length as stored, for off-grid times', () => {
        add(span('s', 10.04, 15.06));

        press('s');
        move(1010);

        expect([time('s'), endTime('s')]).toEqual([11, 16.1]);
      });

      it('by its end, stops at its min length (its max gap) and at the next span', () => {
        add(span('s', 10, 15));
        add(span('t', 20, 25));
        bar('s').dragModeAt.mockReturnValue('end');

        press('s');
        move(-100000);
        expect([time('s'), endTime('s')]).toEqual([10, 10.4]);
        move(100000);
        expect([time('s'), endTime('s')]).toEqual([10, 20]);
      });

      it('by its start, stops at its min length and on the previous span’s end', () => {
        add(span('r', 2, 4));
        add(span('s', 10, 15));
        bar('s').dragModeAt.mockReturnValue('start');

        press('s');
        move(100000);
        expect([time('s'), endTime('s')]).toEqual([14.6, 15]);
        move(-100000);
        expect([time('s'), endTime('s')]).toEqual([4, 15]);
      });

      it('by an edge, may grow but never shrink when a gap isn’t a number (a hand edit)', () => {
        add({
          ...span('s', 10, 15),
          event: { minGapMs: null, maxGapMs: 400 },
        } as unknown as ScriptEvent);
        bar('s').dragModeAt.mockReturnValue('end');

        press('s');
        move(990);
        expect(endTime('s')).toBe(15);
        move(1010);
        expect(endTime('s')).toBe(16);
      });

      // clampSpanEdge lets a span stored shorter than its min length (left by
      // SQL, or gaps from before the rule) grow but not shrink. Judged from
      // the press, it can still go back to its own length.
      it('by an edge, is judged as it was at the press, so a span stored too short can go back', () => {
        add(span('s', 10, 10.2));
        bar('s').dragModeAt.mockReturnValue('end');

        press('s');
        move(1010);
        expect(endTime('s')).toBe(11.2);
        move(990);
        expect(endTime('s')).toBe(10.2);
      });

      // T-028: both handles work at every size. A widened bar's end handle
      // sits at its drawn end, and the span's end jumps there with the first
      // move past 2 px, then follows the pointer.
      describe('by a handle on a widened bar, at the farthest zoom', () => {
        let error: ReturnType<typeof vi.spyOn>;

        // 2.5 px per second: 1 px is 0.4 s. A span [10, 12] is 5 px long,
        // drawn 56 px wide: its drawn end is 32.4 s (pixiSpanEvent.spec.ts).
        beforeEach(() => {
          width.value = 1500;
          error = vi.spyOn(console, 'error').mockImplementation(() => {});
        });

        afterEach(() => {
          error.mockRestore();
        });

        function widened(id: string, mode: SpanDragMode) {
          bar(id).dragModeAt.mockReturnValue(mode);
          bar(id).drawnEndS.mockReturnValue(32.4);
        }

        it('by the end handle, takes the end from the handle, and follows the pointer back', () => {
          add(span('s', 10, 12));
          widened('s', 'end');

          press('s');
          move(1003);
          expect([time('s'), endTime('s')]).toEqual([10, 33.6]);
          move(997);
          expect([time('s'), endTime('s')]).toEqual([10, 31.2]);
          expect(error).not.toHaveBeenCalled();
        });

        it('reads the drawn end once, at the press', () => {
          add(span('s', 10, 12));
          bar('s').dragModeAt.mockReturnValue('end');
          bar('s').drawnEndS.mockReturnValueOnce(32.4).mockReturnValue(99);

          press('s');
          expect(bar('s').drawnEndS).toHaveBeenCalledOnce();
          move(1003);
          move(1006);

          expect(endTime('s')).toBe(34.8);
          expect(bar('s').drawnEndS).toHaveBeenCalledOnce();
        });

        it.each(['start', 'end'] as const)(
          'lays the bar out again after a %s-handle move',
          (mode) => {
            add(span('s', 10, 12));
            widened('s', mode);

            press('s');
            bar('s').updatePosition.mockClear();
            move(1003);

            expect(bar('s').updatePosition).toHaveBeenCalledOnce();
            expect(bar('s').updatePosition).toHaveBeenLastCalledWith(1500);
          },
        );

        it('lands an end-handle drag at the release, with no move between, and opens no dialog', () => {
          add(span('s', 10, 12));
          widened('s', 'end');

          press('s');
          release(1003);
          tap('s');

          expect([time('s'), endTime('s')]).toEqual([10, 33.6]);
          expect(onEditEvent).not.toHaveBeenCalled();
        });

        it('lands an end-handle drag past its last move, at the release', () => {
          add(span('s', 10, 12));
          widened('s', 'end');

          press('s');
          move(1003);
          release(1010);

          expect(endTime('s')).toBe(36.4);
        });

        // [590, 591] is drawn 56 px wide, to 612.4 s, past the end of the
        // timeline: the end goes to 600 s, even dragged left, until the
        // pointer is more than 31 px left of the press (clampSpanEdge; the
        // layers spec, § 1).
        it('near 600 s, takes the end to 600 from a drawn end past it, even dragged left', () => {
          add(span('s', 590, 591));
          bar('s').dragModeAt.mockReturnValue('end');
          bar('s').drawnEndS.mockReturnValue(612.4);

          press('s');
          move(997);
          expect([time('s'), endTime('s')]).toEqual([590, 600]);
          move(969);
          expect(endTime('s')).toBe(600);
          move(968);
          expect(endTime('s')).toBe(599.6);
        });

        // The real bar gives NaN for a drawn end that isn't a finite number
        // (pixiSpanEvent.spec.ts): the clamp's target check stops the drag.
        it('stops an end-handle drag whose drawn end is not a number, and logs it', () => {
          add(span('s', 10, 12));
          bar('s').dragModeAt.mockReturnValue('end');
          bar('s').drawnEndS.mockReturnValue(NaN);

          press('s');
          move(1003);
          move(1006);
          release();

          expect([time('s'), endTime('s')]).toEqual([10, 12]);
          expect(boxFor('s').cursor).toBe('grab');
          expect(error).toHaveBeenCalledOnce();
          expect(error).toHaveBeenCalledWith(
            expect.stringMatching(/'s'.*'ch1'/),
            expect.objectContaining({ message: expect.stringMatching(/toTime NaN/) }),
          );
        });

        it('leaves the end alone on a 2 px press and release', () => {
          add(span('s', 10, 12));
          widened('s', 'end');

          press('s');
          move(1002);
          release();

          expect([time('s'), endTime('s')]).toEqual([10, 12]);
        });

        it('by the end handle, stops at the next event', () => {
          add(span('s', 10, 12));
          add(point('p', 30));
          widened('s', 'end');

          press('s');
          move(1003);

          expect([time('s'), endTime('s')]).toEqual([10, 30]);
        });

        it('by the end handle, shrinks the span to its max gap and no further', () => {
          add({ ...span('s', 10, 12), event: { minGapMs: 50, maxGapMs: 1500 } });
          widened('s', 'end');

          press('s');
          move(-100000);

          expect([time('s'), endTime('s')]).toEqual([10, 11.5]);
        });

        // clampSpanEdge judges the span as it was at the press, its true end
        // included, not the drawn end the handle starts from: a span stored
        // shorter than its gaps can still go back to its own length.
        it('by the end handle, takes a span stored shorter than its gaps back to its own length, and no shorter', () => {
          add({ ...span('s', 10, 11), event: { minGapMs: 3000, maxGapMs: 3000 } });
          widened('s', 'end');

          press('s');
          move(1003);
          expect(endTime('s')).toBe(33.6);
          move(-100000);
          expect([time('s'), endTime('s')]).toEqual([10, 11]);
        });

        it('by the start handle, moves the start from where it was, and leaves the end', () => {
          add(span('s', 10, 12));
          widened('s', 'start');

          press('s');
          move(997);

          expect([time('s'), endTime('s')]).toEqual([8.8, 12]);
        });

        it('pressed between the handles, greyed-out part included, moves the span whole', () => {
          add(span('s', 10, 12));
          widened('s', 'body');

          press('s');
          move(1003);

          expect([time('s'), endTime('s')]).toEqual([11.2, 13.2]);
        });

        it('stops the drag of a span stored ending before it starts (a hand edit), and logs it', () => {
          add(span('s', 10, 9));
          widened('s', 'end');

          press('s');
          move(1003);
          move(1006);
          release();

          expect([time('s'), endTime('s')]).toEqual([10, 9]);
          expect(boxFor('s').cursor).toBe('grab');
          expect(error).toHaveBeenCalledOnce();
          expect(error).toHaveBeenCalledWith(
            expect.stringMatching(/'s'.*'ch1'/),
            expect.any(Error),
          );
        });
      });

      // A bar that isn't widened has its end handle at its true end, so an
      // end-handle drag moves the end by the distance dragged, as in T-024.
      it('by the end handle at the closest zoom, moves the end by the distance dragged, from the drawn end the bar gives', () => {
        width.value = 36000;
        add(span('s', 10, 15));
        bar('s').dragModeAt.mockReturnValue('end');

        press('s');
        move(1030);

        expect([time('s'), endTime('s')]).toEqual([10, 15.5]);
        expect(bar('s').drawnEndS).toHaveBeenCalledOnce();
      });

      it.each([
        ['middle', 1],
        ['right', 2],
      ])('starts no drag on a %s press, and lets it through to the timeline', (_name, button) => {
        add(span('s', 10, 15));

        const event = press('s', 1000, button);
        move(1100);

        expect(event.stopPropagation).not.toHaveBeenCalled();
        expect(time('s')).toBe(10);
      });

      it('starts no drag while the timeline pans', () => {
        add(span('s', 10, 15));
        isDraggingTimeline.value = true;

        press('s');
        move(1100);

        expect(time('s')).toBe(10);
      });

      it.each([
        ['body', 'grabbing'],
        ['start', 'ew-resize'],
        ['end', 'ew-resize'],
      ] as const)('a drag by its %s shows %s, and grab once released', (mode, cursor) => {
        add(span('s', 10, 15));
        bar('s').dragModeAt.mockReturnValue(mode);

        press('s');
        expect(boxFor('s').cursor).toBe(cursor);
        release();
        expect(boxFor('s').cursor).toBe('grab');
      });
    });

    describe('the release', () => {
      it.each([
        ['a point', () => point('e', 10)],
        ['a span', () => span('e', 10, 15)],
      ])(
        'ends %s’s drag: a move after it changes nothing, and a second release does nothing',
        (_name, event) => {
          add(event());

          press('e');
          move(1050);
          release();
          move(1100);
          expect(time('e')).toBe(15);

          boxFor('e').cursor = 'pointer';
          release();
          expect(boxFor('e').cursor).toBe('pointer');
        },
      );

      // Moves where nothing is under the pointer (below the rows, above the
      // canvas) never reach the drag, but the release does (Jeff,
      // 2026-12-05: the Contract's "once on release").
      it('lands the event where the button is let go, past the last move, still stopping at the boundary', () => {
        add(span('s', 20, 30));
        add(point('p', 10));

        press('p');
        move(1010);
        release(100000);

        expect(time('p')).toBe(19.9);
      });

      it('lands a span moved whole at the release point, keeping its length', () => {
        add(span('s', 10, 15));

        press('s');
        move(1010);
        release(-100000);

        expect([time('s'), endTime('s')]).toEqual([0, 5]);
      });

      it('treats a release 2 px from the press, with no move between, as a click', () => {
        add(point('p', 10));

        press('p');
        release(1002);
        tap('p');

        expect(time('p')).toBe(10);
        expect(onEditEvent).toHaveBeenCalledOnce();
      });

      it('treats a release 3 px from the press, with no move between, as a drag: it moves, and its tap is swallowed', () => {
        add(point('p', 10));

        press('p');
        release(1003);
        tap('p');

        expect(time('p')).toBe(10.3);
        expect(onEditEvent).not.toHaveBeenCalled();
      });
    });

    // The event menu (T-049) can open while a button is down. A right press
    // has started no drag; a Mac's Ctrl-click is a left press, and has.
    describe('a press the event menu takes', () => {
      beforeEach(() => {
        vi.useFakeTimers();
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it('never moves the event, at the release either', () => {
        add(point('p', 10));
        press('p');

        expect(boxes.takePressForMenu()).toBe(true);
        move(1100);
        release(1200);

        expect(time('p')).toBe(10);
        expect(boxFor('p').cursor).toBe('grab');
        expect(boxes.isDraggingEventBox()).toBe(false);
      });

      it.each(['body', 'start', 'end'] as const)(
        'never moves a span either, pressed on its %s',
        (part) => {
          add(span('s', 10, 15));
          (
            boxFor('s') as unknown as { dragModeAt: Mock<() => SpanDragMode> }
          ).dragModeAt.mockReturnValue(part);
          press('s');

          expect(boxes.takePressForMenu()).toBe(true);
          move(1100);
          release(1200);
          tap('s');

          expect(boxFor('s').scriptEvent).toMatchObject({ time: 10, endTime: 15 });
          expect(onEditEvent).not.toHaveBeenCalled();
        },
      );

      it('swallows the release’s tap, and the next click opens the event', () => {
        add(point('p', 10));
        press('p');
        boxes.takePressForMenu();

        release();
        tap('p');
        expect(onEditEvent).not.toHaveBeenCalled();

        press('p');
        release();
        tap('p');
        expect(onEditEvent).toHaveBeenCalledOnce();
      });

      it('leaves nothing to swallow a later click when the release reaches no tap', () => {
        add(point('p', 10));
        press('p');
        boxes.takePressForMenu();
        release();

        vi.advanceTimersByTime(50);

        expect(boxes.hasEventBoxDragged.value).toBe(false);
      });

      it('is refused once the drag has moved, and the drag goes on', () => {
        add(point('p', 10));
        press('p');
        move(1050);

        expect(boxes.takePressForMenu()).toBe(false);
        move(1060);

        expect(time('p')).toBe(16);
      });

      it('is free when no box is pressed, and leaves the drag flag alone', () => {
        expect(boxes.takePressForMenu()).toBe(true);
        expect(boxes.hasEventBoxDragged.value).toBe(false);
      });
    });

    // From the T-023 QA walk (case 26): a click with 1–2 px of jitter opened
    // the dialog and moved the event, up to 0.8 s at the farthest zoom.
    describe('click jitter', () => {
      // the farthest zoom: 2.5 px per second, so 1 px is 0.4 s
      beforeEach(() => {
        width.value = 1500;
      });

      it.each([1, 2, -1, -2])(
        'a press that moves %i px leaves a point alone, and its tap opens it',
        (dx) => {
          add(point('p', 8));

          press('p');
          move(1000 + dx);
          release();
          tap('p');

          expect(time('p')).toBe(8);
          expect(onEditEvent).toHaveBeenCalledOnce();
        },
      );

      it('a press that moves 3 px moves a point all 3 px, and its tap is swallowed', () => {
        add(point('p', 8));

        press('p');
        move(1003);
        release();
        tap('p');

        expect(time('p')).toBe(9.2);
        expect(onEditEvent).not.toHaveBeenCalled();
      });

      it('once past 2 px, the drag follows the pointer back', () => {
        add(point('p', 8));

        press('p');
        move(1003);
        move(1001);

        expect(time('p')).toBe(8.4);
      });

      it('a press that moves 2 px leaves a span alone, and its tap opens it', () => {
        add(span('s', 8, 20));

        press('s');
        move(1002);
        release();
        tap('s');

        expect([time('s'), endTime('s')]).toEqual([8, 20]);
        expect(onEditEvent).toHaveBeenCalledOnce();
      });
    });

    // From the T-023 QA walk (case 25): a drag released over another lane,
    // the channel list or off the canvas sends its tap where nothing clears
    // the flag, so the next click on empty lane was swallowed.
    describe('the drag flag', () => {
      beforeEach(() => {
        vi.useFakeTimers();
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it('outlives the release, so the release’s own tap is swallowed', () => {
        add(point('p', 10));

        press('p');
        move(1050);
        release();
        expect(boxes.hasEventBoxDragged.value).toBe(true);
        tap('p');

        expect(onEditEvent).not.toHaveBeenCalled();
        expect(boxes.hasEventBoxDragged.value).toBe(false);
      });

      it('clears 50 ms after a drag released off its row, where no tap clears it', () => {
        add(point('p', 10));

        press('p');
        move(1050);
        release();
        vi.advanceTimersByTime(49);
        expect(boxes.hasEventBoxDragged.value).toBe(true);
        vi.advanceTimersByTime(1);

        expect(boxes.hasEventBoxDragged.value).toBe(false);
      });

      it('clears after a drag whose only move past the threshold is the release', () => {
        add(point('p', 10));

        press('p');
        release(1050);
        expect(time('p')).toBe(15);
        vi.advanceTimersByTime(50);

        expect(boxes.hasEventBoxDragged.value).toBe(false);
      });

      it('lets a click on a box open it while an earlier drag’s flag is still pending', () => {
        add(point('p', 10));
        add(point('q', 30));
        press('p');
        move(1050);
        release();

        press('q');
        release();
        tap('q');

        expect(onEditEvent).toHaveBeenCalledOnce();
      });

      it('isn’t cleared by an earlier drag’s timer once the next drag has moved', () => {
        add(point('p', 10));
        press('p');
        move(1050);
        release();

        press('p');
        move(1100);
        vi.runAllTimers();

        expect(boxes.hasEventBoxDragged.value).toBe(true);
      });

      it('swallows a bar’s tap that ends its own drag', () => {
        add(span('s', 10, 15));

        press('s');
        move(1050);
        release();
        tap('s');

        expect(onEditEvent).not.toHaveBeenCalled();
        expect(boxes.hasEventBoxDragged.value).toBe(false);
      });
    });

    // T-021's clamps throw only on a caller or data bug. An exception in a
    // Pixi listener reaches no Vue handler, and one on every move would
    // repeat for the rest of the drag.
    describe('a clamp that throws', () => {
      let error: ReturnType<typeof vi.spyOn>;

      beforeEach(() => {
        error = vi.spyOn(console, 'error').mockImplementation(() => {});
      });

      afterEach(() => {
        error.mockRestore();
      });

      it('stops a point’s drag, leaving its time as the last move left it, and logs the ids', () => {
        add(span('s', 20, 30));
        add(point('bad', 50));
        add(point('p', 10));

        press('p');
        move(1010);
        boxFor('bad').scriptEvent.time = NaN;
        move(1020);
        move(1030);

        expect(time('p')).toBe(11);
        expect(error).toHaveBeenCalledWith(expect.stringMatching(/'p'.*'ch1'/), expect.any(Error));
        // Mended before the release, so a release that ignored the stop
        // would land the point at 19.9.
        boxFor('bad').scriptEvent.time = 50;
        release(5000);
        expect(time('p')).toBe(11);
        expect(error).toHaveBeenCalledOnce();
        expect(boxFor('p').cursor).toBe('grab');
      });

      it('still clears the drag flag after the release, and swallows the release’s tap', () => {
        vi.useFakeTimers();
        try {
          add(span('s', 20, 30));
          add(point('bad', 50));
          add(point('p', 10));

          press('p');
          move(1010);
          boxFor('bad').scriptEvent.time = NaN;
          move(1020);
          release();
          tap('p');
          expect(onEditEvent).not.toHaveBeenCalled();

          // bad is still NaN: this drag's first move past the threshold
          // sets the flag and stops
          press('p');
          move(1020);
          release();
          expect(time('p')).toBe(11);
          expect(boxes.hasEventBoxDragged.value).toBe(true);
          vi.advanceTimersByTime(50);
          expect(boxes.hasEventBoxDragged.value).toBe(false);

          // the next drag, with the data mended, works
          boxFor('bad').scriptEvent.time = 50;
          press('p');
          move(1050);
          expect(time('p')).toBe(16);
        } finally {
          vi.useRealTimers();
        }
      });

      it.each([
        ['a pointer x that isn’t a number', 10, NaN],
        ['a stored time that isn’t a number', '10', 1050],
      ])('stops a point on a lane without spans the same way, on %s', (_case, stored, x) => {
        add(point('p', 10));
        boxFor('p').scriptEvent.time = stored as number;

        press('p');
        move(x);

        expect(time('p')).toBe(stored);
        expect(error).toHaveBeenCalledOnce();
        expect(error).toHaveBeenCalledWith(expect.stringMatching(/'p'.*'ch1'/), expect.any(Error));
      });

      it('stops a span’s drag the same way', () => {
        add(span('s', 10, 15));
        add(point('bad', 50));

        press('s');
        move(1010);
        boxFor('bad').scriptEvent.time = NaN;
        move(1020);
        move(1030);

        expect([time('s'), endTime('s')]).toEqual([11, 16]);
        expect(error).toHaveBeenCalledOnce();
        expect(error).toHaveBeenCalledWith(expect.stringMatching(/'s'.*'ch1'/), expect.any(Error));
      });
    });
  });
});
