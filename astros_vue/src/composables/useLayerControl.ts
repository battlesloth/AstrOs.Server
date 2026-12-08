import {
  cycleLayer,
  groupAt,
  layerControlX,
  layerPosition,
  type LaneStripe,
  type OverlapGroup,
} from '@/utils/laneLayers';

// The ▲▼ control over an overlap (the timeline event layers spec, § 4;
// T-030): which group it shows, from the pointer, and what ▲ and ▼ bring to
// the top. A group is a stripe and every box in any of its stretches (Jeff,
// 2026-12-08), so the control covers the whole stripe under the pointer. No
// Pixi here: the view draws the control and says where the pointer is.

/** The control as drawn: placed by its left edge in the lane's row, in row px. */
export interface LayerControlView {
  readonly width: number;
  showAt(channelId: string, left: number, n: number, m: number): void;
  hide(): void;
}

// The group on show, where the control is (its left, row px), and the
// pointer's last x over the group (row px): where a change under a still
// pointer, or a press on ▲ or ▼, reads the lane again.
interface Shown {
  channelId: string;
  x: number;
  left: number;
  group: OverlapGroup;
}

function sameGroup(a: OverlapGroup, b: OverlapGroup): boolean {
  return (
    a.left === b.left &&
    a.right === b.right &&
    a.ids.length === b.ids.length &&
    a.ids.every((id, i) => id === b.ids[i])
  );
}

export function useLayerControl(deps: {
  laneGroups: (channelId: string) => readonly OverlapGroup[];
  laneLayerOrder: (channelId: string) => readonly string[];
  raiseEventBox: (channelId: string, eventId: string) => void;
  /** the lanes' visible x range, in row px */
  visibleLaneRange: () => LaneStripe;
  /** a drag or a pan in progress (the view's: a box drag, a timeline pan, a scrollbar thumb) */
  isBusy: () => boolean;
  view: LayerControlView;
}) {
  let shown: Shown | null = null;

  function show(channelId: string, x: number, group: OverlapGroup) {
    const n = layerPosition(group.ids, deps.laneLayerOrder(channelId));
    const left = layerControlX(group, deps.view.width, deps.visibleLaneRange());
    // Drawn at NaN it would show nothing while counting as shown.
    if (!Number.isFinite(left)) {
      throw new Error(`No place for the ▲▼ control on ${channelId}: left ${left}`);
    }
    deps.view.showAt(channelId, left, n, group.ids.length);
    shown = { channelId, x, left, group };
  }

  // The lane under the control: the control is wider than a narrow stripe,
  // so the way from the stripe up to ▲ or ▼ crosses lane where no boxes
  // overlap (the spec leaves this grace to the builder).
  function underControl(channelId: string, x: number): boolean {
    return shown?.channelId === channelId && x >= shown.left && x < shown.left + deps.view.width;
  }

  /** Hides the control and forgets its group. */
  function hide() {
    deps.view.hide();
    shown = null;
  }

  // The group at the shown x, read from the lane as it is now; hides the
  // control when there is none, or while a drag or a pan is in progress.
  function rereadShown(): Shown | null {
    if (!shown) return null;
    const group = deps.isBusy() ? null : groupAt(deps.laneGroups(shown.channelId), shown.x);
    if (!group) {
      hide();
      return null;
    }
    return { ...shown, group };
  }

  /**
   * The pointer is over a lane, at x in its row: shows the control on the
   * group there, or moves it to a new one. Where no boxes overlap it hides,
   * unless the pointer is under the control on its way to it, and it hides
   * while a drag or a pan is in progress.
   */
  function pointerOverLane(channelId: string, x: number) {
    if (deps.isBusy()) {
      hide();
      return;
    }
    const group = groupAt(deps.laneGroups(channelId), x);
    if (!group) {
      // Under the control the group stays, and so does the last x in it.
      if (!underControl(channelId, x)) hide();
      return;
    }
    if (shown && shown.channelId === channelId && sameGroup(shown.group, group)) {
      shown.x = x;
      return;
    }
    show(channelId, x, group);
  }

  /** The pointer left a lane's row: hides the control if it is on that lane. */
  function pointerLeftLane(channelId: string) {
    if (shown?.channelId === channelId) hide();
  }

  /**
   * A lane's boxes changed (an add, an edit, a delete, a drag or a raise):
   * if the control is on that lane, it shows the group at the last x the
   * pointer had over it again, with the new n, m and place, or hides (as it
   * does while busy). A zoom moves that x, which is in row px, so after a
   * wheel zoom the view hides the control and places it again from the
   * pointer.
   */
  function layersChanged(channelId: string) {
    if (shown?.channelId !== channelId) return;
    const now = rereadShown();
    if (now) show(now.channelId, now.x, now.group);
  }

  /**
   * ▲ (up) brings the group's next box in time order to the top, ▼ (down)
   * the previous one, wrapping: one box each press. The group is read again
   * first, so a box gone since the control was placed is never raised.
   */
  function cycle(direction: 'up' | 'down') {
    const now = rereadShown();
    if (!now) return;
    const { channelId, group } = now;
    deps.raiseEventBox(channelId, cycleLayer(group.ids, deps.laneLayerOrder(channelId), direction));
    // The raise may have come back through layersChanged; once hidden, stay
    // so. Otherwise the lane is read again: a raise doesn't change the
    // groups today, but a show must never put back an older group.
    const after = rereadShown();
    if (after) show(after.channelId, after.x, after.group);
  }

  /**
   * The pointer is on the control itself. It keeps the group it opened with,
   * even past its stripe's ends, until the pointer is back over a lane or
   * leaves it; but while a drag or a pan is in progress it hides, as over a
   * lane. A box press counts as a drag from the press, though the box
   * neither moves nor has its tap swallowed until a sideways move passes
   * the threshold. A press just below the control whose first move lands on
   * it (a move over the lane first hides it there) kept it, and let go on
   * the control, the press's tap went to the row, which adds an event
   * (Copilot, PR #156). Hidden, the control leaves its row, so a release
   * over the box lands on the box.
   */
  function pointerOverControl() {
    if (deps.isBusy()) hide();
  }

  return { pointerOverLane, pointerOverControl, pointerLeftLane, layersChanged, cycle, hide };
}
