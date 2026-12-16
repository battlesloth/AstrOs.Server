import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ref, type Ref } from 'vue';
import { Assets, Container, Graphics, type FederatedPointerEvent } from 'pixi.js';
import { ModuleSubType, ModuleType, ScriptChannelType } from '@/enums';
import type { ScriptEvent } from '@/models';
import { useEventBoxes, type EventBox } from '@/composables/useEventBoxes';

// The layers on a lane (T-029): the default order, the overlap stripes and
// raising a box, with the real boxes, so every extent is the one drawn (a
// point's 60 px box centred on its time, a bar's drawn width). As in
// useEventBoxes.realBar.spec.ts, only text measuring (a canvas, which jsdom
// lacks) and icon loads are stubbed.
vi.mock('@/pixiComponents/helpers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/pixiComponents/helpers')>()),
  wrapText: vi.fn((text: string) => text),
}));

const CHANNEL = 'ch1';
const CLOSEST = 36000; // 60 px per second
const FARTHEST = 1500; // 2.5 px per second

function point(id: string, time: number, channel = CHANNEL): ScriptEvent {
  return {
    id,
    scriptChannel: channel,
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

let width: Ref<number>;
let boxes: ReturnType<typeof useEventBoxes>;
let row: Container;
let background: Graphics;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.spyOn(Assets, 'load').mockImplementation((() => new Promise(() => {})) as never);
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
  width = ref(CLOSEST);
  boxes = useEventBoxes(width, 600, 96, vi.fn(), ref(false), () => 'summary');
  row = new Container();
  background = new Graphics();
  row.addChild(background);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function add(event: ScriptEvent, onRow = row, channel = CHANNEL) {
  boxes.addEventBox(onRow, channel, event, ScriptChannelType.GPIO);
}

function boxFor(id: string, channel = CHANNEL): EventBox {
  const box = boxes.channelEventBoxes.value.get(channel)?.find((b) => b.scriptEvent.id === id);
  if (!box) throw new Error(`no box for ${id}`);
  return box;
}

function press(id: string, x: number, button = 0) {
  boxFor(id).emit('pointerdown', {
    global: { x, y: 10 },
    button,
    stopPropagation: vi.fn(),
  } as unknown as FederatedPointerEvent);
}

function order(): string[] {
  return boxes.laneLayerOrder(CHANNEL);
}

// Pixels from seconds aren't exact (8 s at 60 px/s is 480.00000000000006, so
// the 8.0 s box ends at 510.00000000000006); the lane snaps its extents to
// 1/1024 px, and what it drew is read to a millionth of a pixel.
const px = (x: number) => Math.round(x * 1e6) / 1e6;

function stretches() {
  return boxes
    .laneStretches(CHANNEL)
    .map((s) => ({ left: px(s.left), right: px(s.right), ids: s.ids }));
}

function groups() {
  return boxes
    .laneGroups(CHANNEL)
    .map((g) => ({ left: px(g.left), right: px(g.right), ids: g.ids }));
}

function stripes(onRow = row): Graphics {
  const g = onRow.getChildByLabel('overlap-stripes');
  if (!(g instanceof Graphics)) throw new Error('no stripes graphic');
  return g;
}

// Each stripe drawn: [left, right, top, bottom].
function stripeRects(g: Graphics): number[][] {
  return g.context.instructions.flatMap((i) =>
    i.action === 'fill'
      ? [
          [
            px(i.data.path.bounds.minX),
            px(i.data.path.bounds.maxX),
            px(i.data.path.bounds.minY),
            px(i.data.path.bounds.maxY),
          ],
        ]
      : [],
  );
}

describe('useEventBoxes: the layers on a lane', () => {
  describe('the default order', () => {
    it('puts a bar under a point, and a point added later at the same time above the first', () => {
      add(point('p', 8));
      add(span('s', 5, 8));
      expect(order()).toEqual(['s', 'p']);

      add(point('p2', 8));
      expect(order()).toEqual(['s', 'p', 'p2']);
    });

    it('puts the later of two points on top, whichever is added first', () => {
      add(point('p12', 12));
      add(point('p10', 10));
      add(point('p11', 11));

      expect(order()).toEqual(['p10', 'p11', 'p12']);
    });

    it('puts the later of two bars on top, whichever is added first', () => {
      add(span('s2', 20, 30));
      add(span('s1', 10, 15));

      expect(order()).toEqual(['s1', 's2']);
    });

    it('puts a box that goes below every other directly above the stripes graphic', () => {
      add(point('p', 20));
      add(span('s', 10, 15));

      expect(row.children[0]).toBe(background);
      expect(row.children[1]).toBe(stripes());
      expect(row.children[2]).toBe(boxFor('s'));
      expect(row.children[3]).toBe(boxFor('p'));
    });

    it('puts a new box directly above the topmost box it doesn’t go below, so a raised bar keeps its place', () => {
      add(point('p', 8));
      add(span('s', 5, 8));
      boxes.raiseEventBox(CHANNEL, 's');
      expect(order()).toEqual(['p', 's']);

      // An earlier bar goes below both; a later point goes above the raised bar.
      add(span('s0', 1, 2));
      add(point('q', 9));

      expect(order()).toEqual(['s0', 'p', 's', 'q']);
    });

    it('places a box an edit replaced by the default order, not by where the old box was', () => {
      add(point('p', 20));
      add(span('s', 10, 15));
      boxes.raiseEventBox(CHANNEL, 's');
      expect(order()).toEqual(['p', 's']);

      // s becomes a point at 10 s: below the point at 20 s, though its bar
      // was above it
      boxFor('s').scriptEvent.endTime = null;
      boxes.rebuildEventBox(CHANNEL, 's');

      expect(order()).toEqual(['s', 'p']);
    });

    it('scans from the top: a point later than a raised one goes directly above it, though earlier than one below', () => {
      add(point('p10', 10));
      add(point('p5', 5));
      boxes.raiseEventBox(CHANNEL, 'p5');
      expect(order()).toEqual(['p10', 'p5']);

      add(point('p7', 7));

      expect(order()).toEqual(['p10', 'p5', 'p7']);
    });

    it('puts a new top box directly above the topmost box, under a child already above the boxes', () => {
      add(point('p8', 8));
      const other = new Container();
      row.addChild(other);

      add(point('p9', 9));

      expect(order()).toEqual(['p8', 'p9']);
      expect(row.children[row.children.length - 1]).toBe(other);
    });

    it('puts bars under points, each kind in time order, from a shuffled order of adds', () => {
      for (const e of [point('c', 30), span('b', 10, 20), point('a', 5), span('d', 40, 50)]) add(e);

      expect(order()).toEqual(['b', 'd', 'a', 'c']);
    });
  });

  describe('the overlap stretches', () => {
    it('finds where two points overlap: 8.0 and 8.5 s at the closest zoom', () => {
      add(point('p8', 8));
      add(point('p85', 8.5));

      expect(stretches()).toEqual([{ left: 480, right: 510, ids: ['p8', 'p85'] }]);
    });

    it('works them out again on a zoom', () => {
      add(point('p8', 8));
      add(point('p85', 8.5));

      width.value = FARTHEST;
      boxes.updateAllEventBoxPositions();

      // the boxes are centred on 20 and 21.25 px
      expect(stretches()).toEqual([{ left: -8.75, right: 50, ids: ['p8', 'p85'] }]);
      expect(stripeRects(stripes())).toEqual([[-8.75, 50, 0, 5]]);
    });

    it('works them out again after a remove', () => {
      add(point('p8', 8));
      add(point('p85', 8.5));

      boxes.removeEventBox(CHANNEL, 'p85');

      expect(stretches()).toEqual([]);
      expect(stripeRects(stripes())).toEqual([]);
    });

    it('works them out again during a point drag, before the release', () => {
      add(point('p8', 8));
      add(point('p10', 10));
      expect(stretches()).toEqual([]);

      // 90 px left at 60 px per second: p10 to 8.5 s
      press('p10', 1000);
      boxes.handleEventBoxDrag(910);

      expect(stretches()).toEqual([{ left: 480, right: 510, ids: ['p8', 'p10'] }]);
      expect(stripeRects(stripes())).toEqual([[480, 510, 0, 5]]);
    });

    it('works them out again during a bar drag', () => {
      add(span('s', 5, 8));
      add(point('p', 10));
      expect(stretches()).toEqual([]);

      // The bar runs from x 300 to 480 and the point's box from 570. A press
      // on the bar's body, 120 px right, takes the span to [7, 10]: its end
      // on the point, its bar to x 600.
      press('s', 400);
      boxes.handleEventBoxDrag(520);

      expect([boxFor('s').scriptEvent.time, boxFor('s').scriptEvent.endTime]).toEqual([7, 10]);
      expect(stretches()).toEqual([{ left: 570, right: 600, ids: ['s', 'p'] }]);
    });

    it('works them out again when an edit turns a point into a span', () => {
      add(point('p8', 8));
      add(point('q', 12));
      expect(stretches()).toEqual([]);

      boxFor('p8').scriptEvent.endTime = 12;
      boxes.rebuildEventBox(CHANNEL, 'p8');

      // the bar is [480, 720]; the point at 12 s is [690, 750]
      expect(stretches()).toEqual([{ left: 690, right: 720, ids: ['p8', 'q'] }]);
    });

    it('works them out again when an edit rebuilds a bar in place', () => {
      add(span('s', 5, 8));
      add(point('p', 10));
      expect(stretches()).toEqual([]);

      // A bar's rebuild lays it out again from its span: now [300, 600].
      boxFor('s').scriptEvent.endTime = 10;
      boxes.rebuildEventBox(CHANNEL, 's');

      expect(stretches()).toEqual([{ left: 570, right: 600, ids: ['s', 'p'] }]);
    });

    it('counts points that only touch as apart, though their pixel edges carry rounding', () => {
      // 0.4 s's box ends at 54, and 1.4 s's starts at 53.999999999999986
      add(point('a', 0.4));
      add(point('b', 1.4));

      expect(stretches()).toEqual([]);
      expect(stripeRects(stripes())).toEqual([]);
    });

    it('counts bars that only touch as apart, though their pixel edges carry rounding', () => {
      add(span('s1', 0.7, 10.8));
      add(span('s2', 10.8, 12));

      expect(stretches()).toEqual([]);
    });

    it('keeps a real overlap of a fraction of a pixel: the snap is far finer than any', () => {
      // The 11th level, 20/7 px per second; 0.1 s short of a box's 21 s
      // width at this zoom, the boxes overlap by 2/7 px.
      width.value = 12000 / 7;
      add(point('a', 100));
      add(point('b', 120.9));

      const [stretch] = boxes.laneStretches(CHANNEL);

      expect(Math.abs(stretch!.right - stretch!.left - 2 / 7)).toBeLessThan(0.01);
    });

    it('takes a widened bar’s extent as drawn, its greyed-out tail included', () => {
      width.value = FARTHEST;
      // 1 s is 2.5 px, so the bar is drawn 56 px wide: [25, 81]
      add(span('s', 10, 11));
      add(point('p', 40));

      expect(stretches()).toEqual([{ left: 70, right: 81, ids: ['s', 'p'] }]);
    });

    it('updates the ids when a box joins an overlap whose stripe stays the same', () => {
      add(point('p', 8));
      add(point('p2', 8));
      add(point('p3', 8));

      expect(stretches()).toEqual([{ left: 450, right: 510, ids: ['p', 'p2', 'p3'] }]);
    });

    it('keeps tied ids in the order the boxes were added, not the layer order', () => {
      add(point('p', 8));
      add(point('p2', 8));
      boxes.raiseEventBox(CHANNEL, 'p');

      width.value = FARTHEST;
      boxes.updateAllEventBoxPositions();
      width.value = CLOSEST;
      boxes.updateAllEventBoxPositions();

      expect(order()).toEqual(['p2', 'p']);
      expect(stretches()).toEqual([{ left: 450, right: 510, ids: ['p', 'p2'] }]);
    });

    it('works in the row’s own pixels, wherever the timeline is scrolled', () => {
      const timeline = new Container();
      timeline.x = -300;
      timeline.addChild(row);
      add(point('p8', 8));
      add(point('p85', 8.5));

      expect(stretches()).toEqual([{ left: 480, right: 510, ids: ['p8', 'p85'] }]);
      expect(stripeRects(stripes())).toEqual([[480, 510, 0, 5]]);
    });

    it('works them out again during a bar’s end-handle drag', () => {
      add(span('s', 5, 8));
      add(point('p', 10));

      // the bar runs from x 300 to 480, its end handle 472–480; 120 px is 2 s
      press('s', 476);
      boxes.handleEventBoxDrag(596);

      expect([boxFor('s').scriptEvent.time, boxFor('s').scriptEvent.endTime]).toEqual([5, 10]);
      expect(stretches()).toEqual([{ left: 570, right: 600, ids: ['s', 'p'] }]);
    });

    it('gives none for a lane it doesn’t know', () => {
      expect(boxes.laneStretches('nowhere')).toEqual([]);
      expect(boxes.laneGroups('nowhere')).toEqual([]);
      expect(boxes.laneLayerOrder('nowhere')).toEqual([]);
    });
  });

  describe('the stripes graphic', () => {
    it('is the row’s second child, taking no pointer events, created with the lane’s first box', () => {
      expect(row.children).toHaveLength(1);

      add(point('p8', 8));

      const g = stripes();
      expect(row.children[1]).toBe(g);
      expect(g.eventMode).toBe('none');
    });

    it('draws each overlap amber, 5 px tall along the lane’s top', () => {
      add(point('p8', 8));
      add(point('p85', 8.5));

      const g = stripes();
      expect(stripeRects(g)).toEqual([[480, 510, 0, 5]]);
      const fills = g.context.instructions.flatMap((i) => (i.action === 'fill' ? [i.data] : []));
      expect(fills.map((f) => f.style.color)).toEqual([0xf59e0b]);
      const bounds = g.getLocalBounds();
      expect([bounds.minX, bounds.maxX, bounds.minY, bounds.maxY].map(px)).toEqual([
        480, 510, 0, 5,
      ]);
    });

    it('draws stretches that run together as one stripe', () => {
      width.value = FARTHEST;
      add(point('A', 100));
      add(point('B', 110));
      add(point('C', 120));

      expect(stripeRects(stripes())).toEqual([[245, 305, 0, 5]]);
    });

    it('draws each stripe apart where the overlaps don’t run together', () => {
      width.value = FARTHEST;
      add(point('A', 100));
      add(point('B', 120));
      add(point('C', 140));

      expect(stripeRects(stripes())).toEqual([
        [270, 280, 0, 5],
        [320, 330, 0, 5],
      ]);
    });

    it('is redrawn only when a stripe changes, not on every move', () => {
      add(point('p8', 8));
      add(point('p20', 20));
      const clear = vi.spyOn(stripes(), 'clear');

      // 60 px right: p20 to 21 s, still apart from p8
      press('p20', 1200);
      boxes.handleEventBoxDrag(1260);
      expect(clear).not.toHaveBeenCalled();

      // 690 px left of the press: p20 to 8.5 s, over p8
      boxes.handleEventBoxDrag(510);
      expect(clear).toHaveBeenCalledOnce();
      expect(stripeRects(stripes())).toEqual([[480, 510, 0, 5]]);

      boxes.handleEventBoxDrag(510);
      boxes.endEventBoxDrag(510);
      expect(clear).toHaveBeenCalledOnce();
    });

    it('is redrawn as a drag moves the overlap’s left end, its right end staying put', () => {
      add(point('p8', 8));
      add(point('p10', 10));
      press('p10', 1000);

      boxes.handleEventBoxDrag(910); // 8.5 s: [480, 540]
      expect(stripeRects(stripes())).toEqual([[480, 510, 0, 5]]);

      boxes.handleEventBoxDrag(898); // 8.3 s: [468, 528]
      expect(stripeRects(stripes())).toEqual([[468, 510, 0, 5]]);
    });

    it('is redrawn as a drag moves the overlap’s right end, its left end staying put', () => {
      add(point('p6', 6));
      add(point('p8', 8));
      press('p6', 1000);

      boxes.handleEventBoxDrag(1090); // 7.5 s: [420, 480]
      expect(stripeRects(stripes())).toEqual([[450, 480, 0, 5]]);

      boxes.handleEventBoxDrag(1102); // 7.7 s: [432, 492]
      expect(stripeRects(stripes())).toEqual([[450, 492, 0, 5]]);
    });

    it('draws nothing where no boxes overlap', () => {
      add(point('p6', 6));
      add(point('p85', 8.5));

      expect(stripeRects(stripes())).toEqual([]);
    });

    it('is one per lane', () => {
      const other = new Container();
      other.addChild(new Graphics());
      add(point('p8', 8));
      add(point('x8', 8, 'ch2'), other, 'ch2');
      add(point('x85', 8.5, 'ch2'), other, 'ch2');

      expect(stripes()).not.toBe(stripes(other));
      expect(stripeRects(stripes())).toEqual([]);
      expect(stripeRects(stripes(other))).toEqual([[480, 510, 0, 5]]);
    });

    it('is destroyed with its lane', () => {
      add(point('p8', 8));
      const g = stripes();

      boxes.removeAllEventBoxesForChannel(CHANNEL);

      expect(g.destroyed).toBe(true);
      expect(row.children).toHaveLength(1);
      expect(row.children[0]).toBe(background);
      expect(boxes.laneStretches(CHANNEL)).toEqual([]);
      expect(boxes.laneGroups(CHANNEL)).toEqual([]);
    });

    it('goes directly above the background, under anything already on the row, as does the lane’s first box', () => {
      const other = new Container();
      row.addChild(other);

      add(point('p8', 8));

      expect(row.children[1]).toBe(stripes());
      expect(row.children[2]).toBe(boxFor('p8'));
      expect(row.children[3]).toBe(other);
    });

    it('starts afresh when a removed lane’s channel comes back on a new row', () => {
      add(point('p8', 8));
      add(point('p85', 8.5));
      const old = stripes();

      boxes.removeAllEventBoxesForChannel(CHANNEL);
      expect(boxes.laneStretches(CHANNEL)).toEqual([]);
      expect(boxes.laneLayerOrder(CHANNEL)).toEqual([]);

      const next = new Container();
      next.addChild(new Graphics());
      add(point('q8', 8), next);
      add(point('q85', 8.5), next);

      expect(stripes(next)).not.toBe(old);
      expect(next.children[1]).toBe(stripes(next));
      expect(stripeRects(stripes(next))).toEqual([[480, 510, 0, 5]]);
      expect(order()).toEqual(['q8', 'q85']);
    });

    it('goes with its channel even when the lane’s first add threw after making it', () => {
      const addChildAt = row.addChildAt.bind(row);
      let calls = 0;
      vi.spyOn(row, 'addChildAt').mockImplementation(((child: Container, index: number) => {
        calls++;
        if (calls === 2) throw new Error('add failed'); // the box, after the stripes
        return addChildAt(child, index);
      }) as never);
      expect(() => add(point('p8', 8))).toThrow('add failed');
      const old = stripes();

      boxes.removeAllEventBoxesForChannel(CHANNEL);
      const next = new Container();
      next.addChild(new Graphics());
      add(point('p9', 9), next);

      expect(old.destroyed).toBe(true);
      expect(next.children[1]).toBe(stripes(next));
      expect(next.children[2]).toBe(boxFor('p9'));
    });

    it('stays on the lane when its last box goes, and is used again by the next', () => {
      add(point('p8', 8));
      const g = stripes();

      boxes.removeEventBox(CHANNEL, 'p8');
      add(point('p9', 9));
      add(point('p95', 9.5));

      const labelled = row.children.filter((c) => c.label === 'overlap-stripes');
      expect(labelled).toHaveLength(1);
      expect(labelled[0]).toBe(g);
      expect(stripeRects(g)).toEqual([[540, 570, 0, 5]]);
    });
  });

  describe('raising a box', () => {
    it('moves it directly above the topmost other box, so a child above the boxes stays above', () => {
      add(point('p8', 8));
      add(point('p85', 8.5));
      const control = new Container();
      row.addChild(control);

      boxes.raiseEventBox(CHANNEL, 'p8');

      expect(order()).toEqual(['p85', 'p8']);
      expect(row.children[row.children.length - 1]).toBe(control);
      expect(row.children[row.children.length - 2]).toBe(boxFor('p8'));
    });

    it('leaves the top box where it is', () => {
      add(point('p8', 8));
      add(point('p85', 8.5));
      const control = new Container();
      row.addChild(control);

      boxes.raiseEventBox(CHANNEL, 'p85');

      expect(order()).toEqual(['p8', 'p85']);
      expect(row.children[row.children.length - 1]).toBe(control);
    });

    it('does nothing for an event or a lane it doesn’t know', () => {
      add(point('p8', 8));
      add(point('p85', 8.5));

      boxes.raiseEventBox(CHANNEL, 'nope');
      boxes.raiseEventBox('nowhere', 'p8');

      expect(order()).toEqual(['p8', 'p85']);
      expect(error).not.toHaveBeenCalled();
    });

    it('logs a raise of a tracked box that isn’t on its row', () => {
      add(point('p8', 8));
      add(point('p85', 8.5));
      row.removeChild(boxFor('p8'));

      boxes.raiseEventBox(CHANNEL, 'p8');

      expect(error).toHaveBeenCalledWith(
        `Can't raise event box p8 in channel ${CHANNEL}: it is not on a row.`,
      );
    });

    it('keeps a raised order through a zoom out and back', () => {
      add(point('p8', 8));
      add(point('p85', 8.5));
      boxes.raiseEventBox(CHANNEL, 'p8');

      width.value = FARTHEST;
      boxes.updateAllEventBoxPositions();
      width.value = CLOSEST;
      boxes.updateAllEventBoxPositions();

      expect(order()).toEqual(['p85', 'p8']);
    });
  });

  describe('a drag brings the box to the top', () => {
    it('raises a point once the drag moves past 2 px', () => {
      add(point('p8', 8));
      add(point('p85', 8.5));

      press('p8', 480);
      boxes.handleEventBoxDrag(482);
      expect(order()).toEqual(['p8', 'p85']);

      boxes.handleEventBoxDrag(483);
      expect(order()).toEqual(['p85', 'p8']);

      boxes.endEventBoxDrag(483);
      expect(order()).toEqual(['p85', 'p8']);
    });

    it('leaves the order alone on a press and release of 2 px', () => {
      add(point('p8', 8));
      add(point('p85', 8.5));

      press('p8', 480);
      boxes.endEventBoxDrag(482);

      expect(order()).toEqual(['p8', 'p85']);
    });

    it('leaves the order alone on a click on a bar', () => {
      add(point('p', 8));
      add(span('s', 5, 8));

      press('s', 400);
      boxes.endEventBoxDrag(402);

      expect(order()).toEqual(['s', 'p']);
    });

    it('leaves the order alone on a middle-button press and move across a bar (a timeline pan)', () => {
      add(point('p', 8));
      add(span('s', 5, 8));

      press('s', 400, 1);
      boxes.handleEventBoxDrag(450);
      boxes.endEventBoxDrag(450);

      expect(order()).toEqual(['s', 'p']);
      expect([boxFor('s').scriptEvent.time, boxFor('s').scriptEvent.endTime]).toEqual([5, 8]);
    });

    it('raises a bar dragged by its end handle onto the point at its end', () => {
      add(span('s', 5, 8));
      add(point('p', 10));
      expect(order()).toEqual(['s', 'p']);

      press('s', 476);
      boxes.handleEventBoxDrag(596);

      expect(order()).toEqual(['p', 's']);
    });

    it('raises a bar dragged by its body over the point on its end', () => {
      add(point('p', 8));
      add(span('s', 5, 8));
      expect(order()).toEqual(['s', 'p']);

      // The bar runs from x 300 to 480. 3 px left is 0.05 s, which the 0.1 s
      // grid rounds back to 5 s: the span stays put, but the drag has begun.
      press('s', 400);
      boxes.handleEventBoxDrag(397);

      expect([boxFor('s').scriptEvent.time, boxFor('s').scriptEvent.endTime]).toEqual([5, 8]);
      expect(order()).toEqual(['p', 's']);
      expect(error).not.toHaveBeenCalled();
    });

    it('raises a box whose drag stops on a throw, on the move that stopped it', () => {
      add(point('p8', 8));
      add(point('p85', 8.5));
      boxFor('p8').scriptEvent.time = NaN;

      press('p8', 480);
      boxes.handleEventBoxDrag(490);

      expect(error).toHaveBeenCalledOnce();
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining("Stopped dragging event 'p8'"),
        expect.any(Error),
      );
      expect(order()).toEqual(['p85', 'p8']);
    });

    it('ends the drag even when the release’s move throws, so the box doesn’t follow the pointer after', () => {
      vi.useFakeTimers();
      add(point('p8', 8));
      add(point('p85', 8.5));
      vi.spyOn(row, 'setChildIndex').mockImplementation(() => {
        throw new Error('raise failed');
      });

      // the release is the drag's first move past 2 px, so it raises
      press('p8', 480);
      expect(() => boxes.endEventBoxDrag(490)).toThrow('raise failed');
      boxes.handleEventBoxDrag(600);

      expect(boxFor('p8').scriptEvent.time).toBe(8);
      expect(boxFor('p8').cursor).toBe('grab');
      vi.advanceTimersByTime(50);
      expect(boxes.hasEventBoxDragged.value).toBe(false);
    });
  });

  // What the ▲▼ control reads (T-030): whether a drag is in progress, and a
  // call after anything that can change a lane's stretches or order.
  describe('for the ▲▼ control', () => {
    // The composable again, with the layers callback.
    function withLayersCallback() {
      const onLayersChanged = vi.fn<(channelId: string) => void>();
      boxes = useEventBoxes(width, 600, 96, vi.fn(), ref(false), () => 'summary', onLayersChanged);
      return onLayersChanged;
    }

    it('says a drag is in progress from the press to the release', () => {
      add(point('p8', 8));
      expect(boxes.isDraggingEventBox()).toBe(false);

      press('p8', 480);
      expect(boxes.isDraggingEventBox()).toBe(true);

      boxes.handleEventBoxDrag(490);
      expect(boxes.isDraggingEventBox()).toBe(true);

      boxes.endEventBoxDrag(490);
      expect(boxes.isDraggingEventBox()).toBe(false);
    });

    it('says so from a click’s press to its release, before any move', () => {
      add(point('p8', 8));

      press('p8', 480);
      expect(boxes.isDraggingEventBox()).toBe(true);

      boxes.endEventBoxDrag(480);
      expect(boxes.isDraggingEventBox()).toBe(false);
    });

    it('says a drag is in progress from a left press on a bar to its release', () => {
      add(span('s', 5, 8));

      press('s', 400);
      expect(boxes.isDraggingEventBox()).toBe(true);

      boxes.endEventBoxDrag(400);
      expect(boxes.isDraggingEventBox()).toBe(false);
    });

    it('says no drag for a middle-button press on a bar, which pans the timeline instead', () => {
      add(span('s', 5, 8));

      press('s', 400, 1);

      expect(boxes.isDraggingEventBox()).toBe(false);
    });

    // One group for each stripe, holding every box in any of its stretches
    // (Jeff, 2026-12-08).
    it('gives one group for each stripe, with every box on it: points at 100, 110 and 120 s at the farthest zoom', () => {
      width.value = FARTHEST;
      add(point('A', 100));
      add(point('B', 110));
      add(point('C', 120));

      expect(groups()).toEqual([{ left: 245, right: 305, ids: ['A', 'B', 'C'] }]);
    });

    it('keeps groups apart across the gap between stripes: points at 100, 120 and 140 s at the farthest zoom', () => {
      width.value = FARTHEST;
      add(point('A', 100));
      add(point('B', 120));
      add(point('C', 140));

      expect(groups()).toEqual([
        { left: 270, right: 280, ids: ['A', 'B'] },
        { left: 320, right: 330, ids: ['B', 'C'] },
      ]);
    });

    it.each([
      [
        'a remove',
        () => boxes.removeEventBox(CHANNEL, 'B'),
        [{ left: 246.25, right: 280, ids: ['A', 'C'] }],
      ],
      [
        'a zoom in',
        () => ((width.value = CLOSEST), boxes.updateAllEventBoxPositions()),
        [{ left: 6600, right: 6630, ids: ['B', 'C'] }],
      ],
    ])('works the groups out again after %s', (_name, act, expected) => {
      width.value = FARTHEST;
      add(point('A', 100));
      add(point('B', 110));
      add(point('C', 110.5));

      act();

      expect(groups()).toEqual(expected);
    });

    // The stripe stays [450, 510] as a third point at 8 s joins, and as it
    // goes: the groups are read before each change, so a kept array shows.
    it('works the groups out again when a box joins or leaves an overlap whose stripe stays the same', () => {
      add(point('p', 8));
      add(point('p2', 8));
      expect(groups()).toEqual([{ left: 450, right: 510, ids: ['p', 'p2'] }]);

      add(point('p3', 8));
      expect(groups()).toEqual([{ left: 450, right: 510, ids: ['p', 'p2', 'p3'] }]);

      boxes.removeEventBox(CHANNEL, 'p3');
      expect(groups()).toEqual([{ left: 450, right: 510, ids: ['p', 'p2'] }]);
    });

    it('hands out groups the next refresh replaces, never changes', () => {
      add(point('p8', 8));
      add(point('p85', 8.5));
      const before = boxes.laneGroups(CHANNEL);
      const copy = structuredClone(before);

      add(point('p9', 9));

      expect(before).toEqual(copy);
      expect(boxes.laneGroups(CHANNEL)).not.toBe(before);
      expect(groups()).toEqual([{ left: 480, right: 540, ids: ['p8', 'p85', 'p9'] }]);
    });

    // The groups are read before the add, so groups kept from before it
    // would show in the callback.
    it('calls the layers callback with the lane’s new groups', () => {
      const onLayersChanged = withLayersCallback();
      add(point('p8', 8));
      add(point('p85', 8.5));
      expect(groups()).toEqual([{ left: 480, right: 510, ids: ['p8', 'p85'] }]);
      const seen: unknown[] = [];
      onLayersChanged.mockImplementation(() => seen.push(groups()));

      add(point('p9', 9));

      expect(seen).toEqual([[{ left: 480, right: 540, ids: ['p8', 'p85', 'p9'] }]]);
    });

    it('calls the layers callback at the end of each add, with the lane’s new stretches', () => {
      const onLayersChanged = withLayersCallback();
      const seen: unknown[] = [];
      onLayersChanged.mockImplementation((channelId) => seen.push([channelId, stretches()]));

      add(point('p8', 8));
      add(point('p85', 8.5));

      expect(seen).toEqual([
        [CHANNEL, []],
        [CHANNEL, [{ left: 480, right: 510, ids: ['p8', 'p85'] }]],
      ]);
    });

    it.each([
      ['a remove', () => boxes.removeEventBox(CHANNEL, 'p85')],
      ['a rebuild in place', () => boxes.rebuildEventBox(CHANNEL, 'p85')],
      ['a position update that changes no stripe', () => boxes.updateEventBoxPositions(CHANNEL)],
      ['a zoom', () => ((width.value = FARTHEST), boxes.updateAllEventBoxPositions())],
    ])('calls it once after %s', (_name, act) => {
      const onLayersChanged = withLayersCallback();
      add(point('p8', 8));
      add(point('p85', 8.5));
      onLayersChanged.mockClear();

      act();

      expect(onLayersChanged.mock.calls).toEqual([[CHANNEL]]);
    });

    it('calls it once for a drag’s first move, after the raise and the move', () => {
      const onLayersChanged = withLayersCallback();
      add(point('p8', 8));
      add(point('p85', 8.5));
      const seen: unknown[] = [];
      onLayersChanged.mockImplementation(() => seen.push([order(), stretches()]));

      press('p8', 480);
      boxes.handleEventBoxDrag(492); // 12 px is 0.2 s: p8 to 8.2 s

      expect(seen).toEqual([[['p85', 'p8'], [{ left: 480, right: 522, ids: ['p8', 'p85'] }]]]);
    });

    it('calls it after raiseEventBox, with the box already on top', () => {
      const onLayersChanged = withLayersCallback();
      add(point('p8', 8));
      add(point('p85', 8.5));
      const seen: unknown[] = [];
      onLayersChanged.mockImplementation((channelId) => seen.push([channelId, order()]));

      boxes.raiseEventBox(CHANNEL, 'p8');

      expect(seen).toEqual([[CHANNEL, ['p85', 'p8']]]);
    });

    it('doesn’t call it for a raise of an unknown event, or of a box off its row', () => {
      const onLayersChanged = withLayersCallback();
      add(point('p8', 8));
      add(point('p85', 8.5));
      row.removeChild(boxFor('p8'));
      onLayersChanged.mockClear();

      boxes.raiseEventBox(CHANNEL, 'nope');
      boxes.raiseEventBox(CHANNEL, 'p8');

      expect(onLayersChanged).not.toHaveBeenCalled();
    });
  });
});
