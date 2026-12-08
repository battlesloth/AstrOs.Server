import { describe, it, expect, beforeEach } from 'vitest';
import type { LaneStripe, OverlapStretch } from '@/utils/laneLayers';
import { useLayerControl, type LayerControlView } from '@/composables/useLayerControl';

// The ▲▼ control's hover and cycling (T-030), with fakes for the lanes and
// the view. The stretches are T-029's: points at 8.0 and 8.5 s at 60 px/s
// share [480, 510]; points at 100, 120 and 140 s at 2.5 px/s make a chain,
// A–B on [270, 280] and B–C on [320, 330]; three points at 11 s at 60 px/s
// share [630, 690]. Each lane's order is bottom to top, as T-029's default
// puts them: the later on top, and of points at the same time, the newer.

interface FakeLane {
  stretches: OverlapStretch[];
  order: string[];
}

type ViewCall = ['showAt', string, number, number, number] | ['hide'];

const WIDTH = 84;

let lanes: Record<string, FakeLane>;
let calls: ViewCall[];
let raised: [string, string][];
// Runs inside the fake raise, as the real one calls layersChanged back.
let onRaise: (() => void) | undefined;
let busy: boolean;
let visible: LaneStripe;
let control: ReturnType<typeof useLayerControl>;

function stack8s(): FakeLane {
  return { stretches: [{ left: 480, right: 510, ids: ['p8', 'p85'] }], order: ['p8', 'p85'] };
}

function chain(): FakeLane {
  return {
    stretches: [
      { left: 270, right: 280, ids: ['A', 'B'] },
      { left: 320, right: 330, ids: ['B', 'C'] },
    ],
    order: ['A', 'B', 'C'],
  };
}

function sameTime(): FakeLane {
  return { stretches: [{ left: 630, right: 690, ids: ['a', 'b', 'c'] }], order: ['a', 'b', 'c'] };
}

beforeEach(() => {
  lanes = {};
  calls = [];
  raised = [];
  onRaise = undefined;
  busy = false;
  visible = { left: 0, right: 1000 };
  const view: LayerControlView = {
    width: WIDTH,
    showAt: (channelId, x, n, m) => calls.push(['showAt', channelId, x, n, m]),
    hide: () => calls.push(['hide']),
  };
  control = useLayerControl({
    laneStretches: (channelId) => lanes[channelId]?.stretches ?? [],
    laneLayerOrder: (channelId) => lanes[channelId]?.order ?? [],
    raiseEventBox: (channelId, eventId) => {
      raised.push([channelId, eventId]);
      const order = lanes[channelId]!.order;
      order.splice(order.indexOf(eventId), 1);
      order.push(eventId);
      onRaise?.();
    },
    visibleLaneRange: () => visible,
    isBusy: () => busy,
    view,
  });
});

// What the view shows after the calls so far: the last showAt's arguments,
// or null when a hide came after it (or nothing was shown).
function shown(): [string, number, number, number] | null {
  const last = calls[calls.length - 1];
  return last && last[0] === 'showAt' ? [last[1], last[2], last[3], last[4]] : null;
}

describe('useLayerControl', () => {
  describe('the hover', () => {
    // The control is 84 px wide here: over the 8 s stack it covers [453, 537).
    it('shows "2 of 2" centred over the 8 s stack, and hides past the control at x 540', () => {
      lanes.ch1 = stack8s();

      control.pointerOverLane('ch1', 495);
      expect(shown()).toEqual(['ch1', 453, 2, 2]);

      control.pointerOverLane('ch1', 540);
      expect(shown()).toBeNull();
    });

    // The way from the stack up to ▲ or ▼ crosses lane where no boxes overlap,
    // since the control is wider than the stack (a slanted path from the stack up to ▲).
    it('keeps the control over the lane under it, past the stack, on the way to ▲ or ▼', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      const before = calls.length;

      control.pointerOverLane('ch1', 453);
      control.pointerOverLane('ch1', 470);
      control.pointerOverLane('ch1', 536);

      expect(calls).toHaveLength(before);
      expect(shown()).toEqual(['ch1', 453, 2, 2]);
    });

    it('hides just outside the control, either side', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      control.pointerOverLane('ch1', 537);
      expect(shown()).toBeNull();

      control.pointerOverLane('ch1', 495);
      control.pointerOverLane('ch1', 452);
      expect(shown()).toBeNull();
    });

    it('keeps the last x inside the stack, not one under the control past it', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      control.pointerOverLane('ch1', 460);

      // read again at 495, where the stack is; at 460 there is none
      lanes.ch1.order = ['p85', 'p8'];
      control.layersChanged('ch1');

      expect(shown()).toEqual(['ch1', 453, 1, 2]);
    });

    it('moves to another stretch under the control: a stretch at the pointer comes first', () => {
      lanes.ch1 = {
        stretches: [
          { left: 480, right: 510, ids: ['p8', 'p85'] },
          { left: 510, right: 540, ids: ['p85', 'p9'] },
        ],
        order: ['p8', 'p85', 'p9'],
      };
      control.pointerOverLane('ch1', 495);

      control.pointerOverLane('ch1', 515);

      expect(shown()).toEqual(['ch1', 483, 2, 2]);
    });

    it('keeps it only on its own lane: under it on another lane, with no overlap, it hides', () => {
      lanes.ch1 = stack8s();
      lanes.ch2 = { stretches: [], order: [] };
      control.pointerOverLane('ch1', 495);

      control.pointerOverLane('ch2', 470);

      expect(shown()).toBeNull();
    });

    it('hides under the control during a drag or a pan', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);

      busy = true;
      control.pointerOverLane('ch1', 470);

      expect(shown()).toBeNull();
    });

    it('moves to the next stretch of a chain: x 275 shows A–B, x 325 shows B–C', () => {
      lanes.ch1 = chain();

      control.pointerOverLane('ch1', 275);
      expect(shown()).toEqual(['ch1', 233, 2, 2]);

      control.pointerOverLane('ch1', 325);
      expect(shown()).toEqual(['ch1', 283, 2, 2]);
    });

    it('does nothing on a move within the stretch already shown, even one handed out again', () => {
      lanes.ch1 = chain();
      control.pointerOverLane('ch1', 275);
      expect(shown()).toEqual(['ch1', 233, 2, 2]);
      // A refresh replaces the lane's stretches with equal ones.
      lanes.ch1.stretches = chain().stretches;
      const before = calls.length;

      control.pointerOverLane('ch1', 278);

      expect(calls).toHaveLength(before);
    });

    it('shows the same stretch again on another lane', () => {
      lanes.ch1 = stack8s();
      lanes.ch2 = stack8s();
      control.pointerOverLane('ch1', 495);

      control.pointerOverLane('ch2', 495);

      expect(shown()).toEqual(['ch2', 453, 2, 2]);
    });

    // A long bar A and a shorter bar B inside it, with a point C in the
    // middle: A–B on both sides of A–B–C. A fast move can jump from one A–B
    // to the other.
    it('moves to another stretch of the same boxes elsewhere on the lane', () => {
      lanes.ch1 = {
        stretches: [
          { left: 100, right: 150, ids: ['A', 'B'] },
          { left: 150, right: 200, ids: ['A', 'B', 'C'] },
          { left: 200, right: 260, ids: ['A', 'B'] },
        ],
        order: ['A', 'B', 'C'],
      };
      control.pointerOverLane('ch1', 120);
      expect(shown()).toEqual(['ch1', 83, 2, 2]);

      control.pointerOverLane('ch1', 230);

      expect(shown()).toEqual(['ch1', 188, 2, 2]);
    });

    it('shows again when the boxes under the pointer change at the same place', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      expect(shown()).toEqual(['ch1', 453, 2, 2]);

      lanes.ch1.stretches = [{ left: 480, right: 510, ids: ['p8', 'p85', 'p9'] }];
      lanes.ch1.order.push('p9');
      control.pointerOverLane('ch1', 495);

      expect(shown()).toEqual(['ch1', 453, 3, 3]);
    });

    // A place that isn't a number would draw nothing while the control
    // counted as shown, and a move within the stretch would not try again.
    it.each([NaN, Infinity])(
      'throws, and shows and keeps nothing, when the control’s place is %d',
      (edge) => {
        lanes.ch1 = stack8s();
        visible = { left: edge, right: edge };

        expect(() => control.pointerOverLane('ch1', 495)).toThrow(/place/);
        expect(calls).toEqual([]);

        visible = { left: 0, right: 1000 };
        control.pointerOverLane('ch1', 495);
        expect(shown()).toEqual(['ch1', 453, 2, 2]);
      },
    );

    it('keeps the control inside the visible lane it is given', () => {
      lanes.ch1 = stack8s();
      visible = { left: 0, right: 500 };

      control.pointerOverLane('ch1', 495);

      expect(shown()).toEqual(['ch1', 416, 2, 2]);
    });

    // Over A–B the control covers [233, 317); B–C starts at 320.
    it('hides when the pointer leaves the control for the lane past it, where no boxes overlap (x 318)', () => {
      lanes.ch1 = chain();
      control.pointerOverLane('ch1', 275);
      expect(shown()).toEqual(['ch1', 233, 2, 2]);

      control.pointerOverLane('ch1', 318);

      expect(shown()).toBeNull();
    });

    it('hides while a drag or a pan is in progress, and shows nothing over an overlap then', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      expect(shown()).toEqual(['ch1', 453, 2, 2]);

      busy = true;
      control.pointerOverLane('ch1', 495);
      expect(shown()).toBeNull();

      control.pointerOverLane('ch1', 500);
      expect(calls.some((c, i) => i > 0 && c[0] === 'showAt')).toBe(false);
    });

    it('shows again on the next move once the drag is over', () => {
      lanes.ch1 = stack8s();
      busy = true;
      control.pointerOverLane('ch1', 495);

      busy = false;
      control.pointerOverLane('ch1', 496);

      expect(shown()).toEqual(['ch1', 453, 2, 2]);
    });

    it('changes nothing when the pointer leaves another lane, and hides when it leaves its own', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      expect(shown()).toEqual(['ch1', 453, 2, 2]);
      const before = calls.length;

      control.pointerLeftLane('ch2');
      expect(calls).toHaveLength(before);

      control.pointerLeftLane('ch1');
      expect(shown()).toBeNull();
    });
  });

  describe('cycling', () => {
    it('▲ on the 8 s stack brings up the 8.0 s point, "1 of 2", and ▲ again the 8.5 s one, "2 of 2"', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);

      control.cycle('up');
      expect(raised).toEqual([['ch1', 'p8']]);
      expect(shown()).toEqual(['ch1', 453, 1, 2]);

      control.cycle('up');
      expect(raised).toEqual([
        ['ch1', 'p8'],
        ['ch1', 'p85'],
      ]);
      expect(shown()).toEqual(['ch1', 453, 2, 2]);
    });

    it('▼ brings up the previous one in time order, wrapping', () => {
      lanes.ch1 = sameTime();
      control.pointerOverLane('ch1', 660);

      control.cycle('down');
      expect(raised).toEqual([['ch1', 'b']]);
      expect(shown()).toEqual(['ch1', 618, 2, 3]);

      control.cycle('down');
      control.cycle('down');
      expect(raised.map(([, id]) => id)).toEqual(['b', 'a', 'c']);
      expect(shown()).toEqual(['ch1', 618, 3, 3]);
    });

    it('reaches each of three points at the same time once with ▲, n going 1, 2, 3', () => {
      lanes.ch1 = sameTime();
      control.pointerOverLane('ch1', 660);
      expect(shown()).toEqual(['ch1', 618, 3, 3]);

      const ns: number[] = [];
      for (let i = 0; i < 3; i++) {
        control.cycle('up');
        ns.push(shown()![2]);
      }

      expect(raised.map(([, id]) => id)).toEqual(['a', 'b', 'c']);
      expect(ns).toEqual([1, 2, 3]);
    });

    it('cycles only the boxes under the pointer: over A–B, A then B, never C', () => {
      lanes.ch1 = chain();
      control.pointerOverLane('ch1', 275);

      control.cycle('up');
      control.cycle('up');

      expect(raised.map(([, id]) => id)).toEqual(['A', 'B']);
    });

    it('cycles while the pointer is on the control', () => {
      lanes.ch1 = chain();
      control.pointerOverLane('ch1', 275);

      control.cycle('up');

      expect(raised).toEqual([['ch1', 'A']]);
      expect(shown()).toEqual(['ch1', 233, 1, 2]);
    });

    it('re-reads the stretch first, so it never raises a box removed since', () => {
      lanes.ch1 = sameTime();
      control.pointerOverLane('ch1', 660);
      // c deleted, and nothing told the control
      lanes.ch1 = { stretches: [{ left: 630, right: 690, ids: ['a', 'b'] }], order: ['a', 'b'] };

      control.cycle('up');

      expect(raised).toEqual([['ch1', 'a']]);
      expect(shown()).toEqual(['ch1', 618, 1, 2]);
    });

    it('hides and raises nothing when no boxes overlap at the pointer any more', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      expect(shown()).toEqual(['ch1', 453, 2, 2]);
      lanes.ch1 = { stretches: [], order: ['p8', 'p85'] };

      control.cycle('up');

      expect(raised).toEqual([]);
      expect(shown()).toBeNull();
    });

    it('shows the new n when the raise calls layersChanged back, as the real one does', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      onRaise = () => control.layersChanged('ch1');

      control.cycle('up');

      expect(shown()).toEqual(['ch1', 453, 1, 2]);
    });

    it('stays hidden when the raise’s layersChanged finds no overlap at x', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      onRaise = () => {
        lanes.ch1!.stretches = [];
        control.layersChanged('ch1');
      };

      control.cycle('up');

      expect(raised).toEqual([['ch1', 'p8']]);
      expect(shown()).toBeNull();
    });

    it('does nothing while hidden', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      control.hide();
      expect(calls).toEqual([['showAt', 'ch1', 453, 2, 2], ['hide']]);
      const before = calls.length;

      control.cycle('up');

      expect(raised).toEqual([]);
      expect(calls).toHaveLength(before);
    });
  });

  describe('a lane that changes under a still pointer', () => {
    it('shows the new stretch once a box is removed, and hides when none is left at x', () => {
      lanes.ch1 = sameTime();
      control.pointerOverLane('ch1', 660);

      lanes.ch1 = { stretches: [{ left: 630, right: 690, ids: ['a', 'b'] }], order: ['a', 'b'] };
      control.layersChanged('ch1');
      expect(shown()).toEqual(['ch1', 618, 2, 2]);

      lanes.ch1 = { stretches: [], order: ['a'] };
      control.layersChanged('ch1');
      expect(shown()).toBeNull();
    });

    it('shows the new n when the order changes', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);

      lanes.ch1.order = ['p85', 'p8'];
      control.layersChanged('ch1');

      expect(shown()).toEqual(['ch1', 453, 1, 2]);
    });

    it('re-reads at the latest x on the lane, moving with the stretch', () => {
      lanes.ch1 = chain();
      control.pointerOverLane('ch1', 271);
      control.pointerOverLane('ch1', 279);

      // The A–B stretch now starts at 276: the pointer at 279 is still in it.
      lanes.ch1.stretches = [{ left: 276, right: 290, ids: ['A', 'B'] }];
      control.layersChanged('ch1');

      expect(shown()).toEqual(['ch1', 241, 2, 2]);
    });

    it('ignores a change on another lane', () => {
      lanes.ch1 = stack8s();
      lanes.ch2 = stack8s();
      control.pointerOverLane('ch1', 495);
      expect(shown()).toEqual(['ch1', 453, 2, 2]);
      const before = calls.length;

      lanes.ch2.order = ['p85', 'p8'];
      control.layersChanged('ch2');

      expect(calls).toHaveLength(before);
    });

    it('does nothing while hidden', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      control.pointerOverLane('ch1', 540);
      expect(calls).toEqual([['showAt', 'ch1', 453, 2, 2], ['hide']]);
      const before = calls.length;

      control.layersChanged('ch1');

      expect(calls).toHaveLength(before);
    });

    it('hides when the lane changes while a drag or a pan is in progress', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      expect(shown()).toEqual(['ch1', 453, 2, 2]);

      busy = true;
      control.layersChanged('ch1');

      expect(shown()).toBeNull();
    });
  });
});
