import {
  cycleLayer,
  layerControlX,
  layerPosition,
  stretchAt,
  type LaneStripe,
  type OverlapStretch,
} from '@/utils/laneLayers';

// The ▲▼ control over an overlap (the timeline event layers spec, § 4;
// T-030): which stretch it shows, from the pointer, and what ▲ and ▼ bring to
// the top. No Pixi here: the view draws the control and says where the
// pointer is.

/** The control as drawn: placed by its left edge in the lane's row, in row px. */
export interface LayerControlView {
  readonly width: number;
  showAt(channelId: string, left: number, n: number, m: number): void;
  hide(): void;
}

// The stretch on show, where the control is (its left, row px), and the
// pointer's last x over the stretch (row px): where a change under a still
// pointer, or a press on ▲ or ▼, reads the lane again.
interface Shown {
  channelId: string;
  x: number;
  left: number;
  stretch: OverlapStretch;
}

function sameStretch(a: OverlapStretch, b: OverlapStretch): boolean {
  return (
    a.left === b.left &&
    a.right === b.right &&
    a.ids.length === b.ids.length &&
    a.ids.every((id, i) => id === b.ids[i])
  );
}

export function useLayerControl(deps: {
  laneStretches: (channelId: string) => readonly OverlapStretch[];
  laneLayerOrder: (channelId: string) => readonly string[];
  raiseEventBox: (channelId: string, eventId: string) => void;
  /** the lanes' visible x range, in row px */
  visibleLaneRange: () => LaneStripe;
  /** a drag or a pan in progress (the view's: a box drag, a timeline pan, a scrollbar thumb) */
  isBusy: () => boolean;
  view: LayerControlView;
}) {
  let shown: Shown | null = null;

  function show(channelId: string, x: number, stretch: OverlapStretch) {
    const n = layerPosition(stretch.ids, deps.laneLayerOrder(channelId));
    const left = layerControlX(stretch, deps.view.width, deps.visibleLaneRange());
    // Drawn at NaN it would show nothing while counting as shown.
    if (!Number.isFinite(left)) {
      throw new Error(`No place for the ▲▼ control on ${channelId}: left ${left}`);
    }
    deps.view.showAt(channelId, left, n, stretch.ids.length);
    shown = { channelId, x, left, stretch };
  }

  // The lane under the control: the control is wider than a narrow overlap,
  // so the way from the overlap up to ▲ or ▼ crosses lane where no boxes
  // overlap (the spec leaves this grace to the builder).
  function underControl(channelId: string, x: number): boolean {
    return shown?.channelId === channelId && x >= shown.left && x < shown.left + deps.view.width;
  }

  /** Hides the control and forgets its stretch. */
  function hide() {
    deps.view.hide();
    shown = null;
  }

  // The stretch at the shown x, read from the lane as it is now; hides the
  // control when there is none, or while a drag or a pan is in progress.
  function rereadShown(): Shown | null {
    if (!shown) return null;
    const stretch = deps.isBusy() ? null : stretchAt(deps.laneStretches(shown.channelId), shown.x);
    if (!stretch) {
      hide();
      return null;
    }
    return { ...shown, stretch };
  }

  /**
   * The pointer is over a lane, at x in its row: shows the control on the
   * stretch there, or moves it to a new one. Where no boxes overlap it hides,
   * unless the pointer is under the control on its way to it, and it hides
   * while a drag or a pan is in progress.
   */
  function pointerOverLane(channelId: string, x: number) {
    if (deps.isBusy()) {
      hide();
      return;
    }
    const stretch = stretchAt(deps.laneStretches(channelId), x);
    if (!stretch) {
      // Under the control the stretch stays, and so does the last x in it.
      if (!underControl(channelId, x)) hide();
      return;
    }
    if (shown && shown.channelId === channelId && sameStretch(shown.stretch, stretch)) {
      shown.x = x;
      return;
    }
    show(channelId, x, stretch);
  }

  /** The pointer left a lane's row: hides the control if it is on that lane. */
  function pointerLeftLane(channelId: string) {
    if (shown?.channelId === channelId) hide();
  }

  /**
   * A lane's boxes changed (an add, an edit, a delete, a drag or a raise):
   * if the control is on that lane, it shows the stretch at the last x the
   * pointer had over it again, with the new n, m and place, or hides (as it
   * does while busy). A zoom moves that x, which is in row px, so after a
   * wheel zoom the view hides the control and places it again from the
   * pointer.
   */
  function layersChanged(channelId: string) {
    if (shown?.channelId !== channelId) return;
    const now = rereadShown();
    if (now) show(now.channelId, now.x, now.stretch);
  }

  /**
   * ▲ (up) brings the next box in time order to the top, ▼ (down) the
   * previous one, wrapping. The stretch is read again first, so a box gone
   * since the control was placed is never raised.
   */
  function cycle(direction: 'up' | 'down') {
    const now = rereadShown();
    if (!now) return;
    const { channelId, stretch } = now;
    deps.raiseEventBox(
      channelId,
      cycleLayer(stretch.ids, deps.laneLayerOrder(channelId), direction),
    );
    // The raise may have come back through layersChanged; once hidden, stay so.
    if (shown) show(channelId, now.x, stretch);
  }

  // The pointer on the control itself needs no call: the control keeps the
  // boxes it opened with, even past its stretch's ends, until the pointer is
  // back over a lane or leaves it.
  return { pointerOverLane, pointerLeftLane, layersChanged, cycle, hide };
}
