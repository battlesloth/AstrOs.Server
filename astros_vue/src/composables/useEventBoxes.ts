import { ref, shallowRef, type Ref } from 'vue';
import { Container, FederatedPointerEvent, type ContainerChild } from 'pixi.js';
import { PixiChannelEvent } from '@/pixiComponents/pixiChannelEvent';
import { PixiSpanEvent } from '@/pixiComponents/pixiSpanEvent';
import type { ScriptEvent } from '@/models';
import type { ScriptChannelType } from '@/enums';
import { isSpanEvent } from '@/utils/spanRules';

// A box on a channel's row: a point event's box, or a random span's bar.
export type EventBox = PixiChannelEvent | PixiSpanEvent;

/**
 * Composable for managing event boxes on the timeline
 * Applicaiton.stage.eventMode must be set to 'static' for pointer events to work correctly
 */
export function useEventBoxes(
  TIMELINE_WIDTH: Ref<number>,
  TIMELINE_DURATION_SECONDS: number,
  rowHeight: number,
  onEditEvent: (event: ScriptEvent) => void,
  // A point box's pointerdown doesn't start a drag while the timeline pans.
  isDraggingTimeline: Readonly<Ref<boolean>>,
  // A bar's text: spanSummary with the app's t.
  summarizeSpan: (event: ScriptEvent) => string,
) {
  // shallowRef (not ref): these hold Pixi instances (point boxes and span
  // bars; a dragged box is always a point box). A deep reactive proxy from
  // ref() wraps every property access, so a box read back out of the map
  // (e.g. in rebuildEventBox) is a Vue Proxy, not the raw object in the Pixi
  // scene graph. rebuild() then mutates the proxy's children, and PixiJS's
  // render-group dirty-tracking — which keys on the raw object's identity —
  // never picks up the change, so an edited event vanishes until an
  // unrelated transform (zoom) forces a full re-render. Keeping these shallow
  // stores the raw instances. See AstrosPixiView.vue's shallowRef note.
  const channelEventBoxes = shallowRef<Map<string, EventBox[]>>(new Map());
  const isDraggingEventBox = ref(false);
  const draggedEventBox = shallowRef<PixiChannelEvent | null>(null);
  const eventBoxDragStartX = ref(0);
  const eventBoxStartTime = ref(0);
  const hasEventBoxDragged = ref(false);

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
  // only, or one with no tap handler.)
  //
  // A bar can't be dragged until T-024, so hasEventBoxDragged set here is
  // left over from a point box drag released off its box and row; it stays
  // set until the next point box press or left tap on a row. The tap clears
  // it rather than being swallowed by it.
  const onSpanPointerTap = (event: FederatedPointerEvent, scriptEvent: ScriptEvent) => {
    event.stopPropagation();
    if (event.button !== 0) return;
    hasEventBoxDragged.value = false;
    onEditEvent(scriptEvent);
  };

  const onEventPointerDown = (event: FederatedPointerEvent, eventBox: PixiChannelEvent) => {
    console.log('Event box pointerdown', { isDraggingTimeline: isDraggingTimeline.value });
    if (isDraggingTimeline.value) return;

    isDraggingEventBox.value = true;
    draggedEventBox.value = eventBox;
    eventBoxDragStartX.value = event.global.x;
    eventBoxStartTime.value = eventBox.deciseconds;
    hasEventBoxDragged.value = false; // Reset at start
    eventBox.cursor = 'grabbing';
    console.log('Set isDraggingEventBox to true', {
      eventBoxDragStartX: eventBoxDragStartX.value,
    });
    event.stopPropagation();
  };

  // A span gets a bar, which has no pointerdown, so it can't be dragged
  // until T-024; a point gets a box.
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
      onPointerDown: onEventPointerDown,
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
    // at its span's start and is resized to its length, but at least 40 px.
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

  /**
   * Handles drag movement for event boxes
   */
  function handleEventBoxDrag(globalX: number) {
    if (!isDraggingEventBox.value || !draggedEventBox.value) return;

    const deltaX = globalX - eventBoxDragStartX.value;

    // Mark as dragged if moved more than a small threshold
    if (Math.abs(deltaX) > 2) {
      hasEventBoxDragged.value = true;
    }

    const deltaTimeSeconds = (deltaX / TIMELINE_WIDTH.value) * TIMELINE_DURATION_SECONDS;
    let newTime = Math.max(
      0,
      Math.min(TIMELINE_DURATION_SECONDS, eventBoxStartTime.value + deltaTimeSeconds),
    );

    // Round to 0.1 second precision
    newTime = Math.round(newTime * 10) / 10;

    // Update the event box time and position
    draggedEventBox.value.deciseconds = newTime;
    draggedEventBox.value.scriptEvent.time = newTime;
    const pixelPosition = (newTime / TIMELINE_DURATION_SECONDS) * TIMELINE_WIDTH.value;
    draggedEventBox.value.x = pixelPosition;
  }

  /**
   * Ends event box drag operation
   */
  function endEventBoxDrag() {
    if (isDraggingEventBox.value && draggedEventBox.value) {
      isDraggingEventBox.value = false;
      draggedEventBox.value.cursor = 'grab';
      draggedEventBox.value = null;
    }
  }

  return {
    // State
    channelEventBoxes,
    isDraggingEventBox,
    draggedEventBox,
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
