import { ref, shallowRef, type Ref } from 'vue';
import { Container, FederatedPointerEvent, Graphics, type ContainerChild } from 'pixi.js';
import { PixiChannelEvent } from '@/pixiComponents/pixiChannelEvent';
import { PixiSpanEvent } from '@/pixiComponents/pixiSpanEvent';
import type { RandomGpioEvent, RandomMaestroEvent, ScriptEvent } from '@/models';
import type { ScriptChannelType } from '@/enums';
import {
  clampPointTime,
  clampSpanEdge,
  clampSpanMove,
  isSpanEvent,
  snapToGrid,
  spanEdgeMinLengthS,
  storedLengthS,
  type SpanDragMode,
} from '@/utils/spanRules';
import {
  compareDefaultLayer,
  overlapGroups,
  overlapStretches,
  overlapStripes,
  type LaneBox,
  type LaneStripe,
  type OverlapGroup,
  type OverlapStretch,
} from '@/utils/laneLayers';

// A box on a channel's row: a point event's box, or a random span's bar.
export type EventBox = PixiChannelEvent | PixiSpanEvent;

// A press that moves this far or less sideways is a click: it moves nothing,
// and its tap opens the event. 2 px is where a point box's tap was already
// swallowed as a drag. The timeline pan's DRAG_THRESHOLD_PIXELS is a separate
// threshold.
const DRAG_THRESHOLD_PX = 2;
// How long the drag flag outlives a release: Pixi sends the release's tap
// right after its pointerup, and the tap must still see the flag, as the
// timeline pan's hasDragged does.
const DRAG_FLAG_CLEAR_MS = 50;

// The amber stripe along a lane's top wherever its boxes overlap (the
// timeline event layers spec, § 2; T-029): the 5 px above the boxes, which
// start at y 5.
const STRIPES_LABEL = 'overlap-stripes';
const STRIPE_HEIGHT = 5;
const STRIPE_COLOR = 0xf59e0b;

// A lane's stripes graphic, its boxes and overlap stretches as the last
// refresh found them, the stripes last drawn, and the ▲▼ control's groups:
// null until read after a refresh, then worked out from those boxes (so the
// work, and any throw, comes inside the control's guard, never in a drag
// move). Not the layer order, which is the row's child order. A refresh
// replaces the arrays, never changes them, so one handed out (laneStretches,
// laneGroups) stays as it was.
interface LaneOverlaps {
  readonly stripes: Graphics;
  boxes: readonly LaneBox[];
  stretches: readonly OverlapStretch[];
  groups: readonly OverlapGroup[] | null;
  drawn: readonly LaneStripe[];
}

function sameStripes(a: readonly LaneStripe[], b: readonly LaneStripe[]): boolean {
  return (
    a.length === b.length && a.every((s, i) => s.left === b[i]!.left && s.right === b[i]!.right)
  );
}

function isEventBox(child: unknown): child is EventBox {
  return child instanceof PixiChannelEvent || child instanceof PixiSpanEvent;
}

function kindOf(box: EventBox): LaneBox['kind'] {
  return box instanceof PixiSpanEvent ? 'span' : 'point';
}

// Pixels from seconds carry rounding: of two boxes that only touch, one can
// end 1e-14 px past the other's start, an overlap no one can see. Each edge
// is snapped to 1/1024 px (exact in binary), which joins them and leaves
// every real overlap (at least 0.25 px: 0.1 s at the farthest zoom) as it is.
const snapPx = (x: number) => Math.round(x * 1024) / 1024;

// A box as drawn: a point's box is centred on its time by its pivot, and a
// bar's pivot is 0, so both run from x − pivot.x for their drawn width.
function laneBox(box: EventBox): LaneBox {
  const left = box.x - box.pivot.x;
  return {
    id: box.scriptEvent.id,
    kind: kindOf(box),
    time: box.scriptEvent.time,
    left: snapPx(left),
    right: snapPx(left + box.boxWidth),
  };
}

// What a press drags: a point box, or a bar by its body or a handle.
type DragTarget =
  | { kind: 'point'; box: PixiChannelEvent; channelId: string }
  | {
      kind: 'span';
      box: PixiSpanEvent;
      channelId: string;
      mode: SpanDragMode;
      // the span's true end at the press
      fromEnd: number;
      // where the dragged edge starts from: the start for 'start'; for
      // 'end', the end handle's place, which on a widened bar is its drawn
      // end, past the true end (T-028); unused for 'body'
      edgeFrom: number;
    };

// A drag in progress: where it started, and what was there at the press.
// Every move is judged from the press, so dragging back undoes it, except a
// widened bar's end handle: its first move takes the span's end to the
// handle's drawn place, and dragging back returns it there (T-028).
type BoxDrag = DragTarget & {
  startX: number;
  fromTime: number;
  // past DRAG_THRESHOLD_PX
  moved: boolean;
  // no more moves until the release: a clamp threw, or the event menu took
  // the press
  stopped: boolean;
};

// A span's gaps, unchecked: a hand edit can store anything. Keyed off both
// span payloads (Pick on a union takes only shared keys), so a field renamed
// in either fails to compile instead of reading undefined.
type SpanGaps = Partial<
  Record<keyof Pick<RandomGpioEvent | RandomMaestroEvent, 'minGapMs' | 'maxGapMs'>, unknown>
>;

/**
 * Composable for managing event boxes on the timeline
 * Applicaiton.stage.eventMode must be set to 'static' for pointer events to work correctly
 */
export function useEventBoxes(
  TIMELINE_WIDTH: Ref<number>,
  TIMELINE_DURATION_SECONDS: number,
  rowHeight: number,
  onEditEvent: (event: ScriptEvent) => void,
  // No drag starts, on a point box or a bar, while the timeline pans.
  isDraggingTimeline: Readonly<Ref<boolean>>,
  // A bar's text: spanSummary with the app's t, for the span's lane.
  summarizeSpan: (event: ScriptEvent, channelType: ScriptChannelType) => string,
  // Called after anything that can change a lane's overlap stretches or its
  // order: at the end of every refresh of its overlaps, and after a raise
  // by raiseEventBox. The ▲▼ control reads the lane again (T-030). Not
  // called when a whole lane goes (removeAllEventBoxesForChannel: the view
  // hides the control first), or for a drag's raise when its first move
  // throws (the control is hidden during a drag). It must not throw: it runs
  // inside edits, drags and removes, after the boxes have changed (the view
  // passes it through its ▲▼ guard).
  onLayersChanged: (channelId: string) => void = () => {},
) {
  // shallowRef (not ref): this map holds Pixi instances (point boxes and span
  // bars). A deep reactive proxy from ref() wraps every property access, so
  // a box read back out of the map
  // (e.g. in rebuildEventBox) is a Vue Proxy, not the raw object in the Pixi
  // scene graph. rebuild() then mutates the proxy's children, and PixiJS's
  // render-group dirty-tracking — which keys on the raw object's identity —
  // never picks up the change, so an edited event vanishes until an
  // unrelated transform (zoom) forces a full re-render. Keeping it shallow
  // stores the raw instances. See AstrosPixiView.vue's shallowRef note.
  // Each lane's array is in the order its boxes were added (a replacement
  // keeps its slot): the tie order in a stretch's or a group's ids, not the
  // layer order.
  const channelEventBoxes = shallowRef<Map<string, EventBox[]>>(new Map());
  // Set once a drag moves past the threshold, or the event menu takes the
  // press, so the release's tap neither opens the box nor adds an event on
  // the row it lands on. Cleared by that tap, by the next press that starts a
  // drag, or DRAG_FLAG_CLEAR_MS after the release (flagTimer).
  const hasEventBoxDragged = ref(false);
  let drag: BoxDrag | null = null;
  let flagTimer: ReturnType<typeof setTimeout> | undefined;
  // Each lane's stripes graphic, boxes, overlap stretches and groups, by
  // channel. Not
  // reactive: it holds Pixi objects, and nothing renders from it in Vue. The
  // layer order isn't kept here: the row's child order is the order.
  const lanes = new Map<string, LaneOverlaps>();

  // A box consumes every tap, so a click on one never adds an event, but only
  // a left tap edits. Pixi sends a tap of any button to the deepest object
  // that got both the press and the release, so a right click (it opens the
  // event menu, T-049), or a middle-button pan that starts and ends on the
  // same box, lands here and must not open the editor. (One that ends
  // elsewhere goes to the nearest container holding both ends: the row, which
  // takes left taps only, or one with no tap handler.) A left tap that ends
  // the box's own drag, or a press the menu took, is swallowed.
  const onBoxPointerTap = (event: FederatedPointerEvent, scriptEvent: ScriptEvent) => {
    event.stopPropagation();
    if (event.button !== 0) return;
    if (hasEventBoxDragged.value) {
      hasEventBoxDragged.value = false;
      return;
    }
    onEditEvent(scriptEvent);
  };

  // A box drags on a left press only, so a middle-button press goes on to the
  // timeline and pans it, and a right press opens the event menu (T-049).
  const onEventPointerDown = (
    event: FederatedPointerEvent,
    eventBox: PixiChannelEvent,
    channelId: string,
  ) => {
    if (event.button !== 0 || isDraggingTimeline.value) return;

    startDrag(event, { kind: 'point', box: eventBox, channelId });
    eventBox.cursor = 'grabbing';
    event.stopPropagation();
  };

  // As a point box: the left button only. Where the press lands picks the
  // drag: the bar's body, or a handle (spanDragMode).
  const onSpanPointerDown = (
    event: FederatedPointerEvent,
    bar: PixiSpanEvent,
    channelId: string,
  ) => {
    if (event.button !== 0 || isDraggingTimeline.value) return;

    const mode = bar.dragModeAt(event.global);
    // NaN for a span an edit is turning into a point (endTime null): the
    // drag's clamp then throws, and the drag stops.
    const fromEnd = bar.scriptEvent.endTime ?? NaN;
    // A widened bar's end jumps to its handle with the first move past the
    // threshold, then follows the pointer (Jeff, option A). Read once here:
    // the drawn end moves as the drag lays the bar out again.
    const edgeFrom = mode === 'end' ? bar.drawnEndS() : bar.scriptEvent.time;
    startDrag(event, { kind: 'span', box: bar, channelId, mode, fromEnd, edgeFrom });
    bar.cursor = mode === 'body' ? 'grabbing' : 'ew-resize';
    event.stopPropagation();
  };

  function startDrag(event: FederatedPointerEvent, target: DragTarget) {
    // An earlier drag's timer mustn't clear this drag's flag.
    clearTimeout(flagTimer);
    hasEventBoxDragged.value = false;
    drag = {
      ...target,
      startX: event.global.x,
      fromTime: target.box.scriptEvent.time,
      moved: false,
      stopped: false,
    };
  }

  // A span gets a bar and a point a box; both can be dragged.
  function createEventBox(
    channelId: string,
    scriptEvent: ScriptEvent,
    scriptChannelType: ScriptChannelType,
  ): EventBox {
    if (isSpanEvent(scriptEvent)) {
      return new PixiSpanEvent({
        scriptEvent,
        scriptChannelType,
        rowHeight,
        timelineWidth: TIMELINE_WIDTH.value,
        timelineDurationSeconds: TIMELINE_DURATION_SECONDS,
        summarize: summarizeSpan,
        onPointerTap: onBoxPointerTap,
        onPointerDown: (event, bar) => onSpanPointerDown(event, bar, channelId),
      });
    }

    return new PixiChannelEvent({
      channelId,
      deciseconds: scriptEvent.time,
      scriptEvent,
      scriptChannelType,
      rowHeight,
      timelineWidth: TIMELINE_WIDTH.value,
      timelineDurationSeconds: TIMELINE_DURATION_SECONDS,
      onPointerTap: onBoxPointerTap,
      onPointerDown: (event, box) => onEventPointerDown(event, box, channelId),
    });
  }

  // A lane's stripes graphic, made with its first box, directly above the
  // row's background (its first child), under every box.
  function laneFor(rowContainer: Container, channelId: string): LaneOverlaps {
    let lane = lanes.get(channelId);
    if (!lane) {
      const stripes = new Graphics({ label: STRIPES_LABEL });
      stripes.eventMode = 'none';
      rowContainer.addChildAt(stripes, Math.min(1, rowContainer.children.length));
      lane = { stripes, boxes: [], stretches: [], groups: null, drawn: [] };
      lanes.set(channelId, lane);
    }
    return lane;
  }

  // The default order (compareDefaultLayer): a new box goes directly above
  // the topmost box it doesn't go below, ties included, so of two the same,
  // the newer is on top. A raised box isn't moved back to its default place,
  // though a new box may still go above it. Below every box, a new one goes
  // directly above the stripes graphic.
  function addToRow(rowContainer: Container, eventBox: EventBox, stripes: Graphics) {
    const placed = { kind: kindOf(eventBox), time: eventBox.scriptEvent.time };
    const children = rowContainer.children;
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i];
      if (!isEventBox(child)) continue;
      if (compareDefaultLayer(placed, { kind: kindOf(child), time: child.scriptEvent.time }) >= 0) {
        rowContainer.addChildAt(eventBox, i + 1);
        return;
      }
    }
    rowContainer.addChildAt(eventBox, rowContainer.getChildIndex(stripes) + 1);
  }

  // Works out where the lane's boxes overlap at the current zoom, after
  // anything that can change a box's drawn extent, and draws each stripe.
  // The graphic is redrawn only when a stripe changed: a redraw makes Pixi
  // rebuild the whole scene's draw instructions, and this runs on every drag
  // move, where usually nothing changes. Only this function draws into the
  // stripes graphic. Its end, which tells onLayersChanged, is reached on
  // every call, a skipped redraw included: a remove can change a stretch's
  // ids and not its stripe.
  function refreshLaneLayers(channelId: string) {
    const lane = lanes.get(channelId);
    if (!lane) return;
    const onLane = channelEventBoxes.value.get(channelId) ?? [];
    lane.boxes = onLane.map(laneBox);
    lane.stretches = overlapStretches(lane.boxes);
    lane.groups = null;
    const stripes = overlapStripes(lane.stretches);
    if (!sameStripes(stripes, lane.drawn)) {
      lane.stripes.clear();
      for (const { left, right } of stripes) {
        lane.stripes.rect(left, 0, right - left, STRIPE_HEIGHT).fill(STRIPE_COLOR);
      }
      lane.drawn = stripes;
    }
    onLayersChanged(channelId);
  }

  // Moves a box directly above the topmost other box on its row: not to the
  // row's last index, so anything above the boxes stays above them.
  function raiseBox(box: EventBox) {
    const row = box.parent;
    if (!row) return;
    const children = row.children;
    let top = -1;
    for (let i = children.length - 1; i >= 0; i--) {
      if (children[i] !== box && isEventBox(children[i])) {
        top = i;
        break;
      }
    }
    if (top === -1) return;
    // setChildIndex takes the index once the box is out of the list, which
    // moves the top box down one if the box was below it.
    row.setChildIndex(box, row.getChildIndex(box) < top ? top : top + 1);
  }

  /**
   * Brings an event's box to the top of its lane: directly above the
   * topmost other box, under anything placed above the boxes (not to the
   * row's last index), then tells onLayersChanged. Nothing happens for an
   * event or a lane with no box; a tracked box that isn't on its row is
   * logged. (A drag's raise goes through raiseBox, and the move's refresh
   * that follows it tells onLayersChanged, unless that move throws.)
   */
  function raiseEventBox(channelId: string, eventId: string) {
    const box = channelEventBoxes.value.get(channelId)?.find((b) => b.scriptEvent.id === eventId);
    if (!box) return;
    if (!box.parent) {
      console.error(
        `Can't raise event box ${eventId} in channel ${channelId}: it is not on a row.`,
      );
      return;
    }
    raiseBox(box);
    onLayersChanged(channelId);
  }

  /** A box drag is in progress: from its press, a click's included, to its release. */
  function isDraggingEventBox(): boolean {
    return drag !== null;
  }

  /**
   * The lane's overlap stretches, as last worked out ([] for an unknown
   * lane, or one with no overlaps). The next refresh replaces the array
   * rather than changing it; don't change it, or its ids, yourself. Kept for
   * T-029's interface (T-030's Contract) and its tests: the view reads
   * laneGroups.
   */
  function laneStretches(channelId: string): readonly OverlapStretch[] {
    return lanes.get(channelId)?.stretches ?? [];
  }

  /**
   * The lane's ▲▼ groups, one for each stripe, from its boxes as the last
   * refresh found them ([] for an unknown lane, or one with no overlaps).
   * Worked out on the first read after a refresh, then kept until the next,
   * which replaces the array rather than changing it. Throws for a lane
   * holding one event id twice.
   */
  function laneGroups(channelId: string): readonly OverlapGroup[] {
    const lane = lanes.get(channelId);
    if (!lane) return [];
    lane.groups ??= overlapGroups(lane.boxes);
    return lane.groups;
  }

  /** The event ids on the lane's row, bottom to top, read from its children. */
  function laneLayerOrder(channelId: string): string[] {
    const row = lanes.get(channelId)?.stripes.parent;
    if (!row) return [];
    return row.children.filter(isEventBox).map((box) => box.scriptEvent.id);
  }

  // Detaches and destroys a box, so any pending Assets.load callbacks
  // short-circuit and pointer listeners are cleaned up.
  function destroyEventBox(eventBox: EventBox) {
    if (eventBox.parent) {
      eventBox.parent.removeChild(eventBox as unknown as ContainerChild);
    }
    eventBox.destroy({ children: true });
  }

  /**
   * Creates a span's bar or a point's box for scriptEvent, adds it to the
   * row in the default order and tracks it. The lane's first box also makes
   * its stripes graphic; every add works the overlaps out again (the
   * graphic is redrawn only if a stripe changed).
   */
  function addEventBox(
    rowContainer: Container,
    channelId: string,
    scriptEvent: ScriptEvent,
    scriptChannelType: ScriptChannelType,
  ) {
    const eventBox = createEventBox(channelId, scriptEvent, scriptChannelType);
    addToRow(rowContainer, eventBox, laneFor(rowContainer, channelId).stripes);

    // Store the event box in the map for tracking
    if (!channelEventBoxes.value.has(channelId)) {
      channelEventBoxes.value.set(channelId, []);
    }
    channelEventBoxes.value.get(channelId)!.push(eventBox);
    refreshLaneLayers(channelId);
  }

  function removeEventBox(channelId: string, eventId: string) {
    const eventBoxes = channelEventBoxes.value.get(channelId);
    if (!eventBoxes) return;

    const index = eventBoxes.findIndex((box) => box.scriptEvent.id === eventId);
    if (index !== -1) {
      const [removedBox] = eventBoxes.splice(index, 1);

      if (!removedBox) {
        console.warn(`Event box with id ${eventId} not found in channel ${channelId}.`);
        return;
      }

      destroyEventBox(removedBox);
      refreshLaneLayers(channelId);
    }
  }

  /**
   * Removes and destroys every event box for a channel, and its stripes
   * graphic. Called when the channel itself is being removed — ensures all
   * of the channel's boxes and bars have their listeners cleaned up and
   * their in-flight Assets.load callbacks short-circuited. A channel added
   * back later gets a new stripes graphic.
   */
  function removeAllEventBoxesForChannel(channelId: string) {
    // No early return: an add that threw after making the lane's stripes
    // leaves a lane with no tracked boxes, and it must still go.
    for (const box of channelEventBoxes.value.get(channelId) ?? []) {
      destroyEventBox(box);
    }
    channelEventBoxes.value.delete(channelId);
    lanes.get(channelId)?.stripes.destroy();
    lanes.delete(channelId);
  }

  /**
   * Rebuilds an event box to reflect updated event data. An edit that turns
   * a point into a span, or a span into a point, replaces the box with the
   * other kind, in the same row.
   */
  function rebuildEventBox(channelId: string, eventId: string) {
    const eventBoxes = channelEventBoxes.value.get(channelId);
    if (!eventBoxes) return;

    const index = eventBoxes.findIndex((box) => box.scriptEvent.id === eventId);
    const eventBox = eventBoxes[index];
    if (!eventBox) {
      console.warn(`Event box with id ${eventId} not found in channel ${channelId}.`);
      return;
    }

    const wantsBar = isSpanEvent(eventBox.scriptEvent);
    const isBar = eventBox instanceof PixiSpanEvent;
    if (wantsBar === isBar) {
      // Rebuild the visual content in place
      eventBox.rebuild();
      refreshLaneLayers(channelId);
      return;
    }

    const rowContainer = eventBox.parent;
    if (!rowContainer) {
      console.error(`Event box with id ${eventId} in channel ${channelId} is not on a row.`);
      return;
    }
    const replacement = createEventBox(channelId, eventBox.scriptEvent, eventBox.scriptChannelType);
    // Off the row first, so the old box doesn't decide where the new one goes.
    rowContainer.removeChild(eventBox as unknown as ContainerChild);
    addToRow(rowContainer, replacement, laneFor(rowContainer, channelId).stripes);
    eventBoxes[index] = replacement;
    destroyEventBox(eventBox);
    refreshLaneLayers(channelId);
  }

  /**
   * Updates positions of event boxes for a specific channel, and works its
   * overlaps out again (redrawing the stripes only if one changed)
   */
  function updateEventBoxPositions(channelId: string) {
    const events = channelEventBoxes.value.get(channelId) || [];

    // Update positions of all event boxes based on current timeline width.
    // A point box's position is its centre (thanks to pivot); a bar starts
    // at its span's start and is resized to its length, but at least
    // SPAN_MIN_WIDTH.
    events.forEach((event) => {
      if (event instanceof PixiSpanEvent) {
        event.updatePosition(TIMELINE_WIDTH.value);
        return;
      }

      // Update deciseconds from the actual scriptEvent data in case it changed
      event.deciseconds = event.scriptEvent.time;

      const pixelPosition = (event.deciseconds / TIMELINE_DURATION_SECONDS) * TIMELINE_WIDTH.value;
      event.x = pixelPosition;
    });
    refreshLaneLayers(channelId);
  }

  /**
   * Updates positions of all event boxes across all channels
   */
  function updateAllEventBoxPositions() {
    channelEventBoxes.value.forEach((events, channelId) => {
      updateEventBoxPositions(channelId);
    });
  }

  // The events on a channel's row, the dragged one included, as the clamps
  // need them (T-021).
  function laneEvents(channelId: string): ScriptEvent[] {
    return (channelEventBoxes.value.get(channelId) ?? []).map((box) => box.scriptEvent);
  }

  /**
   * Moves the dragged box with the pointer, writing its new time into the
   * store (the box holds the store's event) on every move. Nothing changes
   * until the pointer is past DRAG_THRESHOLD_PX, so a click never moves an
   * event. Every drag stops at the boundary T-021's clamps set, and at 0 and
   * 600 s. A move that throws in the clamps, the free point path or the
   * stripe refresh (a caller or data bug) stops the drag where the last move
   * left it, and is logged; the release cleans up as usual.
   */
  function handleEventBoxDrag(globalX: number) {
    if (!drag || drag.stopped) return;

    const deltaX = globalX - drag.startX;
    if (!drag.moved) {
      if (Math.abs(deltaX) <= DRAG_THRESHOLD_PX) return;
      drag.moved = true;
      hasEventBoxDragged.value = true;
      // An event you drag comes to the top and stays there; a click, which
      // never gets this far, doesn't reorder (T-029).
      raiseBox(drag.box);
    }

    const deltaS = (deltaX / TIMELINE_WIDTH.value) * TIMELINE_DURATION_SECONDS;
    try {
      if (drag.kind === 'span') moveSpan(drag, deltaS);
      else movePoint(drag, deltaS);
    } catch (error) {
      drag.stopped = true;
      console.error(
        `Stopped dragging event '${drag.box.scriptEvent.id}' on channel '${drag.channelId}'`,
        error,
      );
    }
  }

  // A point on a lane with spans stops at them (clampPointTime); on any other
  // lane it moves freely, past other points, as it always has. Like the
  // clamps, the free path throws on a stored time that isn't a finite number
  // or a NaN pointer, so the drag stops and logs instead of storing NaN; a
  // ±Infinity pointer still stops at 0 or 600.
  function movePoint(d: Extract<BoxDrag, { kind: 'point' }>, deltaS: number) {
    const box = d.box;
    const target = d.fromTime + deltaS;
    const events = laneEvents(d.channelId);
    let time: number;
    if (events.some(isSpanEvent)) {
      time = clampPointTime(events, box.scriptEvent.id, d.fromTime, target);
    } else {
      if (!Number.isFinite(d.fromTime)) {
        throw new Error(
          `movePoint: fromTime ${String(d.fromTime)} (${typeof d.fromTime}) is not a finite number`,
        );
      }
      if (Number.isNaN(target)) throw new Error(`movePoint: target ${target} is not a number`);
      time = Math.round(Math.max(0, Math.min(TIMELINE_DURATION_SECONDS, target)) * 10) / 10;
    }

    box.deciseconds = time;
    box.scriptEvent.time = time;
    box.x = (time / TIMELINE_DURATION_SECONDS) * TIMELINE_WIDTH.value;
    refreshLaneLayers(d.channelId);
  }

  // A body drag moves the whole span with its stored length; an edge drag
  // moves that edge from where its handle was at the press, never making the
  // span shorter than its larger gap.
  function moveSpan(d: Extract<BoxDrag, { kind: 'span' }>, deltaS: number) {
    const bar = d.box;
    const event = bar.scriptEvent;
    const events = laneEvents(d.channelId);

    if (d.mode === 'body') {
      // The length as stored, and the end from it: a raw end − start of
      // off-grid times could save the end a step into the next event.
      const length = storedLengthS(d.fromTime, d.fromEnd);
      const start = clampSpanMove(events, event.id, d.fromTime, d.fromTime + deltaS, length);
      event.time = start;
      event.endTime = snapToGrid(start + length);
    } else {
      // clampSpanEdge reads the span from events: give it the span as it was
      // at the press, so a span stored shorter than its gaps (it may grow,
      // not shrink) can still go back to its own length.
      const atPress = events.map((e) =>
        e.id === event.id ? { id: e.id, time: d.fromTime, endTime: d.fromEnd } : e,
      );
      const gaps = (event.event ?? {}) as SpanGaps;
      const minLengthS = spanEdgeMinLengthS(gaps.minGapMs, gaps.maxGapMs);
      const time = clampSpanEdge(atPress, event.id, d.mode, d.edgeFrom + deltaS, minLengthS);
      if (d.mode === 'start') event.time = time;
      else event.endTime = time;
    }

    bar.updatePosition(TIMELINE_WIDTH.value);
    refreshLaneLayers(d.channelId);
  }

  /**
   * Ends a drag where the button is let go: the release is judged as one
   * last move first, since moves where nothing is under the pointer (below
   * the rows, above the canvas) never reach the drag, but the release does
   * (Jeff, 2026-12-05). The drag flag stays set DRAG_FLAG_CLEAR_MS longer, so the
   * release's own tap still sees it: one on the dragged box doesn't open it,
   * and one on a row doesn't add an event. A release that reaches no tap
   * handler (over another lane, the channel list or off the canvas) then
   * leaves nothing to swallow the next click (the T-023 QA walk's case 25).
   * The drag ends even if that last move throws (the raise on a first move
   * runs outside its clamps' catch); the error still goes on up.
   */
  function endEventBoxDrag(globalX: number) {
    if (!drag) return;
    const ending = drag;
    try {
      handleEventBoxDrag(globalX);
    } finally {
      ending.box.cursor = 'grab';
      drag = null;

      if (hasEventBoxDragged.value) {
        clearTimeout(flagTimer);
        flagTimer = setTimeout(() => {
          hasEventBoxDragged.value = false;
        }, DRAG_FLAG_CLEAR_MS);
      }
    }
  }

  /**
   * The event whose box `target` is, or is inside; null for anything else on
   * the timeline. For a hit test: the topmost box there.
   */
  function scriptEventAt(target: Container | null): ScriptEvent | null {
    for (let node = target; node; node = node.parent) {
      if (isEventBox(node)) return node.scriptEvent;
    }
    return null;
  }

  /**
   * Gives the press in progress, if any, to the event menu: the box no longer
   * moves with it, and the release's tap opens nothing (T-049). A right press
   * starts no drag, so there is usually none; a Mac's Ctrl-click is a left
   * press, and has started one. False, changing nothing, when the press has
   * already moved its box: the drag goes on, and the menu must not open.
   */
  function takePressForMenu(): boolean {
    if (!drag) return true;
    if (drag.moved) return false;
    // The release ends it as it ends any drag, the flag's timer included.
    drag.stopped = true;
    hasEventBoxDragged.value = true;
    return true;
  }

  return {
    // State
    channelEventBoxes,
    hasEventBoxDragged,

    // Methods
    addEventBox,
    removeEventBox,
    removeAllEventBoxesForChannel,
    rebuildEventBox,
    updateEventBoxPositions,
    updateAllEventBoxPositions,
    handleEventBoxDrag,
    endEventBoxDrag,
    raiseEventBox,
    isDraggingEventBox,
    scriptEventAt,
    takePressForMenu,
    laneStretches,
    laneGroups,
    laneLayerOrder,
  };
}
