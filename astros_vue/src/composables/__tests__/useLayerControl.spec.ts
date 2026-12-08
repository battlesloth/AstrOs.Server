import { describe, it, expect, beforeEach } from 'vitest';
import type { LaneStripe, OverlapGroup } from '@/utils/laneLayers';
import { useLayerControl, type LayerControlView } from '@/composables/useLayerControl';

// The ▲▼ control's hover and cycling (T-030), with fakes for the lanes and
// the view. A lane's groups are one for each stripe, with every box in any
// of its stretches (Jeff, 2026-12-08), from T-029's cases: points at 8.0 and
// 8.5 s at 60 px/s share [480, 510]; points at 100, 120 and 140 s at
// 2.5 px/s make two stripes with a gap between them, A–B on [270, 280] and
// B–C on [320, 330]; points at 100, 110 and 120 s at 2.5 px/s make one stripe,
// [245, 305], A–B then A–B–C then B–C; three points at 11 s at 60 px/s share
// [630, 690]. Each lane's order is bottom to top, as T-029's default puts
// them: a bar under a point, the later on top, and of points at the same
// time, the newer.

interface FakeLane {
  groups: OverlapGroup[];
  order: string[];
}

// Only overlapGroups makes a group; the fakes stand in for it.
function group(left: number, right: number, ids: readonly string[]): OverlapGroup {
  return { left, right, ids } as OverlapGroup;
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
  return { groups: [group(480, 510, ['p8', 'p85'])], order: ['p8', 'p85'] };
}

function chain(): FakeLane {
  return {
    groups: [group(270, 280, ['A', 'B']), group(320, 330, ['B', 'C'])],
    order: ['A', 'B', 'C'],
  };
}

function joined(): FakeLane {
  return { groups: [group(245, 305, ['A', 'B', 'C'])], order: ['A', 'B', 'C'] };
}

// QA gpio's first four events on the QA copy at the farthest zoom: points at
// 5 and 20 s, and bars from 5.1 and 20.1 s drawn 56 px wide. Its stretches
// hold 2, 3, 2, 3 and 2 boxes; one stripe, [12.75, 80].
function qaGpioCluster(): FakeLane {
  return {
    groups: [group(12.75, 80, ['p5', 's51', 'p20', 's201'])],
    order: ['s51', 's201', 'p5', 'p20'],
  };
}

function sameTime(): FakeLane {
  return { groups: [group(630, 690, ['a', 'b', 'c'])], order: ['a', 'b', 'c'] };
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
    laneGroups: (channelId) => lanes[channelId]?.groups ?? [],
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

    // Two points at 8 s share [450, 510], and the control over them covers
    // [438, 522); two points at 9.0833 s share [515, 575], under it.
    it('moves to another group under the control: a group at the pointer comes first', () => {
      lanes.ch1 = {
        groups: [group(450, 510, ['a1', 'a2']), group(515, 575, ['b1', 'b2'])],
        order: ['a1', 'a2', 'b1', 'b2'],
      };
      control.pointerOverLane('ch1', 480);
      expect(shown()).toEqual(['ch1', 438, 2, 2]);

      control.pointerOverLane('ch1', 516);

      expect(shown()).toEqual(['ch1', 503, 2, 2]);
    });

    it('keeps it only on its own lane: under it on another lane, with no overlap, it hides', () => {
      lanes.ch1 = stack8s();
      lanes.ch2 = { groups: [], order: [] };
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

    it('moves to the next group across the gap between stripes: x 275 shows A–B, x 325 shows B–C', () => {
      lanes.ch1 = chain();

      control.pointerOverLane('ch1', 275);
      expect(shown()).toEqual(['ch1', 233, 2, 2]);

      control.pointerOverLane('ch1', 325);
      expect(shown()).toEqual(['ch1', 283, 2, 2]);
    });

    it('does nothing on a move within the group already shown, even one handed out again', () => {
      lanes.ch1 = chain();
      control.pointerOverLane('ch1', 275);
      expect(shown()).toEqual(['ch1', 233, 2, 2]);
      // A refresh replaces the lane's groups with equal ones.
      lanes.ch1.groups = chain().groups;
      const before = calls.length;

      control.pointerOverLane('ch1', 278);

      expect(calls).toHaveLength(before);
    });

    it('shows the same group again on another lane', () => {
      lanes.ch1 = stack8s();
      lanes.ch2 = stack8s();
      control.pointerOverLane('ch1', 495);

      control.pointerOverLane('ch2', 495);

      expect(shown()).toEqual(['ch2', 453, 2, 2]);
    });

    // A drag that slides one of the boxes changes the stripe and keeps its
    // boxes; the control moves to the new middle.
    it.each([
      ['its left end', { left: 470, right: 510 }, 448],
      ['its right end', { left: 480, right: 530 }, 463],
    ])(
      'shows again where the group’s stripe changed at %s, with the same boxes',
      (_name, extent, left) => {
        lanes.ch1 = stack8s();
        control.pointerOverLane('ch1', 495);
        expect(shown()).toEqual(['ch1', 453, 2, 2]);

        lanes.ch1.groups = [group(extent.left, extent.right, ['p8', 'p85'])];
        control.pointerOverLane('ch1', 495);

        expect(shown()).toEqual(['ch1', left, 2, 2]);
      },
    );

    // Two points at 8 s share [450, 510]; a third at 8 s leaves the stripe.
    it('shows again when the group’s boxes change at the same place', () => {
      lanes.ch1 = { groups: [group(450, 510, ['a', 'b'])], order: ['a', 'b'] };
      control.pointerOverLane('ch1', 480);
      expect(shown()).toEqual(['ch1', 438, 2, 2]);

      lanes.ch1.groups = [group(450, 510, ['a', 'b', 'c'])];
      lanes.ch1.order.push('c');
      control.pointerOverLane('ch1', 480);

      expect(shown()).toEqual(['ch1', 438, 3, 3]);
    });

    // A place that isn't a number would draw nothing while the control
    // counted as shown, and a move within the group would not try again.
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

    // A box press counts as a drag from the press. One whose first move
    // lands on the control reaches it without crossing the lane, where it
    // would hide already; let go there before the sideways threshold, its
    // tap went to the row, which adds an event (Copilot, PR #156). A pan or
    // a thumb drag that reaches the control is busy too. Hidden, the group
    // is forgotten, so a later change on the lane doesn't bring it back.
    it('hides when the pointer reaches the control during a drag or a pan, and forgets the group', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);

      busy = true;
      control.pointerOverControl();
      expect(shown()).toBeNull();

      busy = false;
      control.layersChanged('ch1');
      expect(shown()).toBeNull();
    });

    it('keeps the control as it is while the pointer is on it and nothing is in progress', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      const before = calls.length;

      control.pointerOverControl();

      expect(calls).toHaveLength(before);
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

  // One control for each stripe, over every box on it (Jeff, 2026-12-08).
  describe('a group whose stretches hold different boxes', () => {
    it('shows "3 of 3" centred on the whole stripe, and stays put along it, where its stretches hold different boxes', () => {
      lanes.ch1 = joined();

      control.pointerOverLane('ch1', 250); // A and B under the pointer
      expect(calls).toEqual([['showAt', 'ch1', 233, 3, 3]]);

      control.pointerOverLane('ch1', 275); // A, B and C
      control.pointerOverLane('ch1', 300); // B and C
      expect(calls).toHaveLength(1);
    });

    // p5 and s201 never overlap each other.
    it('shows "3 of 4" over QA gpio’s cluster at the farthest zoom, wherever the pointer is on its stripe', () => {
      lanes.ch1 = qaGpioCluster();

      for (const x of [15, 30, 45, 60, 75]) control.pointerOverLane('ch1', x);

      expect(calls).toEqual([['showAt', 'ch1', 4.375, 3, 4]]);
    });

    it('▲ reaches every box of the group, one not under the pointer included: C from x 250, over A and B', () => {
      lanes.ch1 = joined();
      control.pointerOverLane('ch1', 250);

      const ns: number[] = [];
      for (let i = 0; i < 3; i++) {
        control.cycle('up');
        ns.push(shown()![2]);
      }

      expect(raised.map(([, id]) => id)).toEqual(['A', 'B', 'C']);
      expect(ns).toEqual([1, 2, 3]);
    });

    it('▲ and ▼ go round QA gpio’s cluster in time order, each raise one box', () => {
      lanes.ch1 = qaGpioCluster();
      control.pointerOverLane('ch1', 15);

      for (let i = 0; i < 4; i++) control.cycle('up');
      expect(raised.map(([, id]) => id)).toEqual(['s201', 'p5', 's51', 'p20']);
      expect(shown()).toEqual(['ch1', 4.375, 3, 4]);

      control.cycle('down');
      expect(raised[raised.length - 1]).toEqual(['ch1', 's51']);
      expect(shown()).toEqual(['ch1', 4.375, 2, 4]);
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

    it('cycles only the group under the pointer: over A–B, A then B, never C past the gap', () => {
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

    it('re-reads the group first, so it never raises a box removed since', () => {
      lanes.ch1 = sameTime();
      control.pointerOverLane('ch1', 660);
      // c deleted, and nothing told the control
      lanes.ch1 = { groups: [group(630, 690, ['a', 'b'])], order: ['a', 'b'] };

      control.cycle('up');

      expect(raised).toEqual([['ch1', 'a']]);
      expect(shown()).toEqual(['ch1', 618, 1, 2]);
    });

    it('hides and raises nothing when no boxes overlap at the pointer any more', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      expect(shown()).toEqual(['ch1', 453, 2, 2]);
      lanes.ch1 = { groups: [], order: ['p8', 'p85'] };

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

    // A raise doesn't change the groups today; this one moves the
    // stripe's right end and says nothing, and the control still shows the
    // lane as it is after the raise, not the group read before it.
    it('shows the group as the lane has it after the raise, not the one read before', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      onRaise = () => {
        lanes.ch1!.groups = [group(480, 520, ['p8', 'p85'])];
      };

      control.cycle('up');

      expect(shown()).toEqual(['ch1', 458, 1, 2]);
    });

    it('stays hidden when the raise’s layersChanged finds no overlap at x', () => {
      lanes.ch1 = stack8s();
      control.pointerOverLane('ch1', 495);
      onRaise = () => {
        lanes.ch1!.groups = [];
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
    it('shows the new group once a box is removed, and hides when none is left at x', () => {
      lanes.ch1 = sameTime();
      control.pointerOverLane('ch1', 660);

      lanes.ch1 = { groups: [group(630, 690, ['a', 'b'])], order: ['a', 'b'] };
      control.layersChanged('ch1');
      expect(shown()).toEqual(['ch1', 618, 2, 2]);

      lanes.ch1 = { groups: [], order: ['a'] };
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

    it('re-reads at the latest x on the lane, moving with the group', () => {
      lanes.ch1 = chain();
      control.pointerOverLane('ch1', 271);
      control.pointerOverLane('ch1', 279);

      // B dragged to 122.4 s, [276, 336]: the A–B group is now [276, 280],
      // the pointer at 279 still in it, at 271 not.
      lanes.ch1.groups = [group(276, 280, ['A', 'B']), group(320, 336, ['B', 'C'])];
      control.layersChanged('ch1');

      expect(shown()).toEqual(['ch1', 236, 2, 2]);
    });

    // The pointer at x 300 on the joined stripe; then A goes, and B–C's
    // stripe is [270, 305]: still under the pointer, though not at the old left.
    it('re-reads at the pointer’s last x over the group, not at the group’s left', () => {
      lanes.ch1 = joined();
      control.pointerOverLane('ch1', 300);

      lanes.ch1 = { groups: [group(270, 305, ['B', 'C'])], order: ['B', 'C'] };
      control.layersChanged('ch1');

      expect(shown()).toEqual(['ch1', 245.5, 2, 2]);
    });

    it('keeps that x through a press on ▲', () => {
      lanes.ch1 = joined();
      control.pointerOverLane('ch1', 300);
      control.cycle('up');

      // ▲ raised A (order B, C, A); then A goes.
      lanes.ch1 = { groups: [group(270, 305, ['B', 'C'])], order: ['B', 'C'] };
      control.layersChanged('ch1');

      expect(shown()).toEqual(['ch1', 245.5, 2, 2]);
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
