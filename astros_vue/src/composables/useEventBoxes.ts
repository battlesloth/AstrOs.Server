import { ref, shallowRef, type Ref } from 'vue';
import { Container, FederatedPointerEvent, type ContainerChild } from 'pixi.js';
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
  // a clamp threw: no more moves until the release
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
  const channelEventBoxes = shallowRef<Map<string, EventBox[]>>(new Map());
  // Set once a drag moves past the threshold, so the release's tap neither
  // opens the box nor adds an event on the row it lands on. Cleared by that
  // tap, by the next press that starts a drag, or DRAG_FLAG_CLEAR_MS after
  // the release (flagTimer).
  const hasEventBoxDragged = ref(false);
  let drag: BoxDrag | null = null;
  let flagTimer: ReturnType<typeof setTimeout> | undefined;

  const onEventPointerTap = (event: FederatedPointerEvent, scriptEvent: ScriptEvent) => {
    event.stopPropagation(); // Always stop propagation to prevent row click
    if (hasEventBoxDragged.value) {
      hasEventBoxDragged.value = false;
      return;
    }
    onEditEvent(scriptEvent);
  };

  // A bar consumes every tap, so a click inside a span never adds an event,
  // but only a left tap edits. Pixi sends a tap of any button to the
  // deepest object that got both the press and the release, so a right
  // click, or a middle-button pan that starts and ends on the same bar,
  // lands here and must not open it. (One that ends elsewhere goes to the
  // nearest container holding both ends: the row, which takes left taps
  // only, or one with no tap handler.) A left tap that ends the bar's own
  // drag is swallowed, as a point box's is.
  const onSpanPointerTap = (event: FederatedPointerEvent, scriptEvent: ScriptEvent) => {
    event.stopPropagation();
    if (event.button !== 0) return;
    if (hasEventBoxDragged.value) {
      hasEventBoxDragged.value = false;
      return;
    }
    onEditEvent(scriptEvent);
  };

  // A point box drags on a press of any button, as it always has.
  const onEventPointerDown = (
    event: FederatedPointerEvent,
    eventBox: PixiChannelEvent,
    channelId: string,
  ) => {
    if (isDraggingTimeline.value) return;

    startDrag(event, { kind: 'point', box: eventBox, channelId });
    eventBox.cursor = 'grabbing';
    event.stopPropagation();
  };

  // A bar drags on a left press only, so a middle-button press goes on to
  // the timeline and pans it, as it did before bars could be dragged. Where
  // the press lands picks the drag: its body, or a handle (spanDragMode).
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
        onPointerTap: onSpanPointerTap,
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
      onPointerTap: onEventPointerTap,
      onPointerDown: (event, box) => onEventPointerDown(event, box, channelId),
    });
  }

  // Bars go under the row's point boxes, so a point on a span's end time
  // stays on top, where all of it can be clicked.
  function addToRow(rowContainer: Container, eventBox: EventBox) {
    if (eventBox instanceof PixiSpanEvent) {
      const firstPoint = rowContainer.children.findIndex(
        (child) => child instanceof PixiChannelEvent,
      );
      if (firstPoint !== -1) {
        rowContainer.addChildAt(eventBox, firstPoint);
        return;
      }
    }
    rowContainer.addChild(eventBox);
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
   * row and tracks it.
   */
  function addEventBox(
    rowContainer: Container,
    channelId: string,
    scriptEvent: ScriptEvent,
    scriptChannelType: ScriptChannelType,
  ) {
    const eventBox = createEventBox(channelId, scriptEvent, scriptChannelType);
    addToRow(rowContainer, eventBox);

    // Store the event box in the map for tracking
    if (!channelEventBoxes.value.has(channelId)) {
      channelEventBoxes.value.set(channelId, []);
    }
    channelEventBoxes.value.get(channelId)!.push(eventBox);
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
    }
  }

  /**
   * Removes and destroys every event box for a channel. Called when the
   * channel itself is being removed — ensures all of the channel's boxes and
   * bars have their listeners cleaned up and their in-flight Assets.load
   * callbacks short-circuited.
   */
  function removeAllEventBoxesForChannel(channelId: string) {
    const eventBoxes = channelEventBoxes.value.get(channelId);
    if (!eventBoxes) return;

    for (const box of eventBoxes) {
      destroyEventBox(box);
    }
    channelEventBoxes.value.delete(channelId);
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
      return;
    }

    const rowContainer = eventBox.parent;
    if (!rowContainer) {
      console.error(`Event box with id ${eventId} in channel ${channelId} is not on a row.`);
      return;
    }
    const replacement = createEventBox(channelId, eventBox.scriptEvent, eventBox.scriptChannelType);
    addToRow(rowContainer, replacement);
    eventBoxes[index] = replacement;
    destroyEventBox(eventBox);
  }

  /**
   * Updates positions of event boxes for a specific channel
   */
  function updateEventBoxPositions(channelId: string) {
    const events = channelEventBoxes.value.get(channelId) || [];

    // Update positions of all event boxes based on current timeline width.
    // A point box's position is its centre (thanks to pivot); a bar starts
    // at its span's start and is resized to its length, but at least
    // SPAN_MIN_WIDTH (56 px).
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
   * 600 s. A clamp that throws (a caller or data bug) stops the drag where
   * the last move left it, and is logged; the release cleans up as usual.
   */
  function handleEventBoxDrag(globalX: number) {
    if (!drag || drag.stopped) return;

    const deltaX = globalX - drag.startX;
    if (!drag.moved) {
      if (Math.abs(deltaX) <= DRAG_THRESHOLD_PX) return;
      drag.moved = true;
      hasEventBoxDragged.value = true;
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
   */
  function endEventBoxDrag(globalX: number) {
    if (!drag) return;
    handleEventBoxDrag(globalX);
    drag.box.cursor = 'grab';
    drag = null;

    if (hasEventBoxDragged.value) {
      clearTimeout(flagTimer);
      flagTimer = setTimeout(() => {
        hasEventBoxDragged.value = false;
      }, DRAG_FLAG_CLEAR_MS);
    }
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
  };
}
