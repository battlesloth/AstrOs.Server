<script setup lang="ts">
import { Application, Container, Graphics, Point, UPDATE_PRIORITY, type PointData } from 'pixi.js';
import { onUnmounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

// Import composables
import { useZoomState, ZOOM_LEVELS } from '@/composables/useZoomState';
import { useScrollState } from '@/composables/useScrollState';
import { useDragState } from '@/composables/useDragState';
import { useEventBoxes } from '@/composables/useEventBoxes';
import { useLayerControl } from '@/composables/useLayerControl';

import {
  ROW_HEIGHT,
  TIMELINE_HEIGHT,
  SCROLL_BAR_HEIGHT,
  ADD_CHANNEL_BUTTON_HEIGHT,
  CHANNEL_LIST_WIDTH,
  VERTICAL_SCROLL_BAR_WIDTH,
  MIN_VERTICAL_SCROLL_THUMB_HEIGHT,
  MIN_SCROLL_THUMB_WIDTH,
  PIXELS_PER_SECOND,
  TIMELINE_DURATION_SECONDS,
  PIXELS_PER_MAJOR_TICK,
  DRAG_THRESHOLD_PIXELS,
  ZOOM_SCROLL_TICKS_REQUIRED,
  ZOOM_SNAP_THRESHOLD_START,
  ZOOM_SNAP_THRESHOLD_END,
  ZOOM_FOCUS_EDGE_WEIGHT,
  ZOOM_FOCUS_START_WEIGHT,
  ZOOM_FOCUS_EDGE_BIAS_MULTIPLIER,
} from '@/composables/timelineConstants';
import type { Channel } from '@/models';

// Import utilities
import { createCircularButton, drawPlusIcon, drawMinusIcon } from '@/pixiComponents/pixiButtons';
import {
  calculateMaxScroll,
  calculateScrollOffset,
  calculateWorldPosition,
  clampWorldPosition,
  calculateViewportRatio,
  calculateThumbSize,
} from '@/utils/scrollCalculations';
import { timelineScrollWidth } from '@/utils/timelineScroll';
import { PixiScrollBar } from '@/pixiComponents/pixiScrollBar';
import { ScrollBarDirection } from '@/pixiComponents/pixiScrollBarOptions';
import { PixiChannelData } from '@/pixiComponents/pixiChannelData';
import { loadAssets } from '@/pixiComponents/assets/assetLoader';
import {
  PixiChannelEventRow,
  type PixiChannelEventRowOptions,
} from '@/pixiComponents/pixiChannelEventRow';
import { PixiTimeline, type PixiTimelineOptions } from '@/pixiComponents/pixiTimeline';
import { PixiChannelList } from '@/pixiComponents/pixiChannelList';
import { PixiLayerControl } from '@/pixiComponents/pixiLayerControl';
import { ScriptChannelType } from '@/enums';
import type { ScriptEvent } from '@/models';
import { spanSummary } from '@/utils/spanSummary';

// ============================================================================
// APPLICATION REFS
// ============================================================================

// Pixi objects must use shallowRef. Deep reactive proxies (from ref()) wrap
// every nested property access through Vue's Proxy machinery, which breaks
// PixiJS internal identity checks like `texture === Texture.WHITE` at render
// time and causes `createPattern` to be called with a raw Uint8Array fallback.
const app = shallowRef<Application | null>(null);
const pixiContainer = ref<HTMLDivElement | null>(null);
const channels = ref<Channel[]>([]);

// ============================================================================
// PIXI CONTAINERS & GRAPHICS REFS
// ============================================================================

const mainContainer = shallowRef<Container | null>(null);
const scrollableContentContainer = shallowRef<Container | null>(null);
const uiLayer = shallowRef<Container | null>(null);
const channelListContainer = shallowRef<PixiChannelList | null>(null);
const timeline = shallowRef<PixiTimeline | null>(null);
const channelRowContainers = shallowRef(new Map<string, PixiChannelEventRow>());

// Scrollbar graphics
const horizontalScrollBar = shallowRef<PixiScrollBar | null>(null);
const verticalScrollBar = shallowRef<PixiScrollBar | null>(null);

// UI buttons
const plusButton = shallowRef<Container | null>(null);
const minusButton = shallowRef<Container | null>(null);

// ============================================================================
// Exposed Methods
// ============================================================================

const initializePixi = async (scriptChannels: Channel[]) => {
  await init();
  if (isDestroyed) return;
  for (const channel of scriptChannels) {
    addChannel(channel);
  }
};

const addChannel = (channel: Channel) => {
  if (isDestroyed) return;
  console.log('adding channel', channel);
  doAddChannel(channel);
  // Not addEvent, which raises the event it adds: a loaded lane keeps the
  // default order (T-029).
  if (channel.events.length > 0) {
    for (const event of channel.events) {
      doAddEvent(event, channel.channelType);
    }
  }
};

const removeChannel = (chId: string) => {
  doRemoveChannel(chId);
};

const swapChannel = (chA: Channel, chB: Channel) => {
  doSwapChannel(chA, chB);
};

// An event added in the dialog, or copied (T-049), comes to the top of its
// lane (T-029). False when its lane has no row, so it isn't on the timeline.
const addEvent = (event: ScriptEvent, scriptChannelType: ScriptChannelType) => {
  if (isDestroyed) return false;
  const drawn = doAddEvent(event, scriptChannelType);
  if (drawn) raiseEventBox(event.scriptChannel, event.id);
  return drawn;
};

const removeEvent = (chlId: string, eventId: string) => {
  doRemoveEvent(chlId, eventId);
};

const updateEvent = (chlId: string, eventId: string) => {
  console.log('updating event', eventId, 'from channel', chlId);

  // Rebuild the event box to reflect updated visual properties
  rebuildEventBox(chlId, eventId);

  // Also update positions in case time changed
  updateEventBoxPositions(chlId);

  // An event edited in the dialog comes to the top of its lane (T-029).
  raiseEventBox(chlId, eventId);
};

defineExpose({
  initializePixi,
  addChannel,
  removeChannel,
  swapChannel,
  addEvent,
  removeEvent,
  updateEvent,
});

// ============================================================================
// emitters
// ===========================================================================

const emit = defineEmits<{
  (e: 'addChannel'): void;
  (e: 'removeChannel', chId: string, name: string): void;
  (e: 'swapChannel', chId: string, type: ScriptChannelType): void;
  (e: 'testChannel', chId: string): void;
  (e: 'addEvent', chlId: string, time: number): void;
  (e: 'removeEvent', chlId: string, eventId: number): void;
  (e: 'editEvent', event: ScriptEvent): void;
  // a right-click on an event; `at` is in client pixels
  (e: 'eventMenu', event: ScriptEvent, at: { x: number; y: number }): void;
}>();

function emitAddChannel() {
  emit('addChannel');
}
function emitChannelDelete(chId: string, name: string) {
  emit('removeChannel', chId, name);
}

function emitChannelSwap(chId: string, type: ScriptChannelType) {
  emit('swapChannel', chId, type);
}

function emitChannelTest(chId: string) {
  emit('testChannel', chId);
}

function emitAddEvent(chlId: string, time: number) {
  emit('addEvent', chlId, time);
}
//function emitRemoveEvent(chlId: string, eventId: number) {
//  emit('removeEvent', chlId, eventId);
//}
function emitEditEvent(event: ScriptEvent) {
  emit('editEvent', event);
}

// ============================================================================
// STATE (using composables)
// ============================================================================

const { zoomLevel, zoomScrollAccumulator, TIMELINE_WIDTH } = useZoomState(
  PIXELS_PER_SECOND,
  TIMELINE_DURATION_SECONDS,
);

const {
  horizontalScrollOffset,
  currentWorldX,
  verticalScrollOffset,
  currentWorldY,
  updateHorizontalScrollByDelta,
  updateVerticalScrollByDelta,
  clampHorizontalScroll,
  clampVerticalScroll,
  updateVerticalScrollByWheel,
} = useScrollState();

const { t } = useI18n();

const { isDraggingTimeline, dragStartX, dragStartY, dragStartWorldX, dragStartWorldY, hasDragged } =
  useDragState();

// Performance optimization flags
const eventBoxPositionsDirty = ref(false);
const rowBackgroundsDirty = ref(false);
const lastTimelineWidth = ref(
  (PIXELS_PER_SECOND * TIMELINE_DURATION_SECONDS) / ZOOM_LEVELS[0]!.scaleMultiplier,
);

// Event boxes composable
const {
  hasEventBoxDragged,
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
  laneGroups,
  laneLayerOrder,
} = useEventBoxes(
  TIMELINE_WIDTH,
  TIMELINE_DURATION_SECONDS,
  ROW_HEIGHT,
  (event) => {
    emitEditEvent(event);
  },
  isDraggingTimeline,
  (event, channelType) => spanSummary(event, channelType, t),
  // layerControl is made below; the boxes only change once rows exist.
  (channelId) =>
    guardLayerControl(`follow lane ${channelId}`, () => layerControl.layersChanged(channelId)),
);

// The ▲▼ control over an overlap (T-030): one for the view, put into the row
// of the lane under the pointer, and out of every row while hidden. A plain
// const, not a ref: it is a Pixi object.
const layerControlPixi = new PixiLayerControl({
  onUp: () => guardLayerControl('raise a box with ▲', () => layerControl.cycle('up')),
  onDown: () => guardLayerControl('raise a box with ▼', () => layerControl.cycle('down')),
  label: (n, m) => t('scripter_view.layer_position', { n, m }),
  // The lanes show below the horizontal scrollbar and the timeline header.
  lanesTop: ADD_CHANNEL_BUTTON_HEIGHT,
  rowHeight: ROW_HEIGHT,
  pixelRatio: () => app.value?.renderer?.resolution ?? 1,
});

const layerControl = useLayerControl({
  laneGroups,
  laneLayerOrder,
  raiseEventBox,
  // The rows' own x runs along the timeline, so the visible part of a lane
  // starts at the scroll position and is as wide as the canvas between the
  // channel list and the vertical scrollbar.
  // No app means no lanes on screen: the guard logs it and hides.
  visibleLaneRange: () => {
    if (!app.value) throw new Error('No canvas for the ▲▼ control to place itself in');
    const left = currentWorldX.value;
    const width = app.value.screen.width - CHANNEL_LIST_WIDTH - VERTICAL_SCROLL_BAR_WIDTH;
    return { left, right: left + width };
  },
  // A scrollbar thumb dragged across the lanes counts too.
  isBusy: () =>
    isDraggingTimeline.value ||
    isDraggingEventBox() ||
    !!horizontalScrollBar.value?.isDragging() ||
    !!verticalScrollBar.value?.isDragging(),
  view: {
    width: layerControlPixi.controlWidth,
    // Every channel the control is shown on has a row; the guard logs and
    // hides if one doesn't.
    showAt: (channelId, left, n, m) => {
      const row = channelRowContainers.value.get(channelId);
      if (!row) throw new Error(`No row for channel ${channelId}`);
      layerControlPixi.showIn(row, left, n, m);
    },
    hide: () => layerControlPixi.hide(),
  },
});

// Other
let resizeObserver: ResizeObserver | null = null;

// Tracks whether the component has been unmounted. Set in onUnmounted and
// checked after every await in init() / initializePixi() to prevent adding
// children to destroyed containers if the user navigates away mid-load.
let isDestroyed = false;

// ============================================================================
// WATCHERS
// ============================================================================

// Watch for timeline width changes to mark event positions dirty
watch(TIMELINE_WIDTH, (newWidth, oldWidth) => {
  if (newWidth !== oldWidth) {
    eventBoxPositionsDirty.value = true;
    rowBackgroundsDirty.value = true;
    lastTimelineWidth.value = newWidth;
  }
});

// Watch scroll offset and update main container position
watch(horizontalScrollOffset, (newOffset) => {
  if (scrollableContentContainer.value && timeline.value && app.value) {
    const canvasWidth = app.value.screen.width;
    const scrollbarWidth = canvasWidth - CHANNEL_LIST_WIDTH;
    const maxScroll = calculateMaxScroll(timelineScrollWidth(TIMELINE_WIDTH.value), scrollbarWidth);
    const worldX = calculateWorldPosition(newOffset, maxScroll);
    currentWorldX.value = worldX; // Store current world position

    // Apply horizontal scroll to scrollable content and timeline
    updateContainerPositions(worldX, currentWorldY.value);

    // Update scrollbar thumb position if not currently being dragged
    if (horizontalScrollBar.value && !horizontalScrollBar.value.isDragging()) {
      horizontalScrollBar.value.updateThumbFromOffset(newOffset);
    }
  }
});

// Watch vertical scroll offset and update container Y position
watch(verticalScrollOffset, (newOffset) => {
  if (scrollableContentContainer.value && app.value) {
    const canvasHeight = app.value.screen.height;
    const availableHeight = canvasHeight - ADD_CHANNEL_BUTTON_HEIGHT;
    const totalContentHeight = channels.value.length * ROW_HEIGHT;
    const maxScrollY = calculateMaxScroll(totalContentHeight, availableHeight);
    const worldY = calculateWorldPosition(newOffset, maxScrollY);
    currentWorldY.value = worldY;

    // Apply vertical scroll to scrollable content
    updateContainerPositions(currentWorldX.value, worldY);

    // Update scrollbar thumb position if not currently being dragged
    if (verticalScrollBar.value && !verticalScrollBar.value.isDragging()) {
      verticalScrollBar.value.updateThumbFromOffset(newOffset);
    }
  }
});

// ============================================================================
// Initialize / Unmounted
// ============================================================================

async function init() {
  if (!pixiContainer.value) return;

  console.log('AstrosPixiView mounted, initializing PIXI...');

  app.value = new Application();

  await loadAssets();
  if (isDestroyed) return;

  await app.value.init({
    width: pixiContainer.value.clientWidth || 800,
    height: pixiContainer.value.clientHeight || 600,
    backgroundColor: 0x000000,
    antialias: true,
    resolution: window.devicePixelRatio || 1,
  });
  if (isDestroyed || !pixiContainer.value) return;

  pixiContainer.value.appendChild(app.value.canvas);

  // Make canvas responsive
  if (app.value.canvas) {
    app.value.canvas.style.width = '100%';
    app.value.canvas.style.height = '100%';
    app.value.canvas.style.display = 'block';
  }

  // Create main container for content
  mainContainer.value = new Container();
  app.value.stage.eventMode = 'static';
  app.value.stage.addChild(mainContainer.value as Container);

  // Create scrollable content container inside main container
  scrollableContentContainer.value = new Container();
  scrollableContentContainer.value.x = CHANNEL_LIST_WIDTH;
  scrollableContentContainer.value.y = ADD_CHANNEL_BUTTON_HEIGHT;
  scrollableContentContainer.value.eventMode = 'static';

  // Add pointer down handler for drag scrolling (middle mouse button only)
  scrollableContentContainer.value.on('pointerdown', (event) => {
    // Only enable drag scrolling with middle mouse button (button 1)
    if (event.button !== 1) return;

    isDraggingTimeline.value = true;
    hasDragged.value = false;
    const globalPos = event.global;
    dragStartX.value = globalPos.x;
    dragStartY.value = globalPos.y;
    dragStartWorldX.value = currentWorldX.value;
    dragStartWorldY.value = currentWorldY.value;

    // Change cursor to grabbing
    if (app.value?.canvas) {
      app.value.canvas.style.cursor = 'grabbing';
    }
  });

  mainContainer.value.addChild(scrollableContentContainer.value as Container);

  // Create UI layer (always on top)
  uiLayer.value = new Container();
  app.value.stage.addChild(uiLayer.value as Container);
  createHorizontalScrollbar();
  createVerticalScrollbar();
  createTimeline();
  createZoomButtons();
  createChannelList();

  uiLayer.value.addChild(channelListContainer.value as unknown as Container);

  resizeObserver = new ResizeObserver((entries) => {
    // Use requestAnimationFrame to ensure layout is complete
    requestAnimationFrame(() => {
      if (entries && entries.length > 0) {
        const entry = entries[0];
        const width = entry?.contentRect.width;
        const height = entry?.contentRect.height;

        if (width && height && width > 0 && height > 0) {
          handleResize();
        }
      }
    });
  });

  if (pixiContainer.value) {
    resizeObserver.observe(pixiContainer.value);
  }

  addAppStageListeners();

  // Global mouse move and up events for continuous dragging
  window.addEventListener('mousemove', handleGlobalMouseMove);
  window.addEventListener('mouseup', (event) => handleGlobalMouseUp(event));

  // Add wheel event listener for scrolling
  if (pixiContainer.value) {
    pixiContainer.value.addEventListener('wheel', handleWheel, { passive: false });
    // Kept: the template ref is already null when onUnmounted runs.
    layerControlElement = pixiContainer.value;
    layerControlElement.addEventListener('pointerleave', layerPointerLeftCanvas);
  }

  console.log('PIXI initialized.');
}

onUnmounted(() => {
  // Flip the destroy flag first so any in-flight awaits or pending
  // Assets.load callbacks short-circuit before touching torn-down state.
  isDestroyed = true;

  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
  window.removeEventListener('mousemove', handleGlobalMouseMove);
  window.removeEventListener('mouseup', handleGlobalMouseUp);

  if (pixiContainer.value) {
    pixiContainer.value.removeEventListener('wheel', handleWheel);
  }
  layerControlElement?.removeEventListener('pointerleave', layerPointerLeftCanvas);
  layerControlElement = null;

  // Out of its row before the rows go, then destroyed on its own.
  layerControl.hide();
  layerControlPixi.destroy({ children: true });

  // Destroy each channel row (PixiChannelEventRow) before the Pixi app tears
  // down. Its children cascade runs the custom destroy() of every
  // PixiChannelEvent box and PixiSpanEvent bar on it, which removes listeners
  // and turns pending icon loads into no-ops. The channel list's PixiChannelData rows go
  // with app.destroy below.
  for (const rowContainer of channelRowContainers.value.values()) {
    rowContainer.destroy({ children: true });
  }
  channelRowContainers.value.clear();

  // Do NOT pass texture/textureSource — the SVG icons (swapIcon, deleteIcon,
  // etc.) are owned by PixiJS's Assets cache and must be released through
  // `Assets.unload*()`, not destroyed via the app cascade. The cache also
  // intentionally outlives this Application instance so revisits to the
  // scripter don't re-decode every SVG. `children: true` still tears down
  // every Container/Graphics/Sprite we created.
  app.value?.destroy(true, {
    children: true,
    context: true,
  });
  app.value = null;
  channels.value = [];
  mainContainer.value = null;
  scrollableContentContainer.value = null;
  uiLayer.value = null;
  channelListContainer.value = null;
  horizontalScrollBar.value = null;
  timeline.value = null;
  verticalScrollBar.value = null;
});

function addAppStageListeners() {
  if (app?.value?.stage) {
    app.value.stage.on('pointerup', (event) => {
      horizontalScrollBar.value?.endDrag();
      verticalScrollBar.value?.endDrag();
      // An event box's drag lands where the button is let go
      endEventBoxDrag(event.global.x);
    });

    app.value.stage.on('pointermove', (event) => {
      if (horizontalScrollBar?.value?.isDragging()) {
        horizontalScrollOffset.value = horizontalScrollBar.value.drag(event.global.x);
      }

      if (verticalScrollBar?.value?.isDragging()) {
        verticalScrollOffset.value = verticalScrollBar.value.drag(event.global.y);
      }

      // Handle event box dragging
      handleEventBoxDrag(event.global.x);

      // The ▲▼ control follows the pointer; it hides while a box drags, the
      // timeline pans or a scrollbar thumb drags. (nativeEvent is typed as
      // always there; the ?. matches the re-hover's read of Pixi's pointer.)
      trackLayerHover(
        event.nativeEvent?.target ?? null,
        event.target instanceof Container ? event.target : null,
        event.global,
      );
    });

    // Global pointer up to catch mouse release anywhere
    app.value.stage.on('pointerupoutside', (event) => {
      horizontalScrollBar.value?.endDrag();
      verticalScrollBar.value?.endDrag();
      // An event box's drag lands where the button is let go, off the lanes too
      endEventBoxDrag(event.global.x);
    });
  }
}

// ============================================================================
// Create UI Components
// ============================================================================

function createHorizontalScrollbar() {
  if (!app.value || !uiLayer.value) return;

  const barWidth = app.value.screen.width - CHANNEL_LIST_WIDTH;
  const viewportRatio = calculateViewportRatio(barWidth, timelineScrollWidth(TIMELINE_WIDTH.value));
  const thumbSize = calculateThumbSize(barWidth, viewportRatio, MIN_SCROLL_THUMB_WIDTH);

  const options = {
    barWidth,
    barHeight: SCROLL_BAR_HEIGHT,
    xOffset: CHANNEL_LIST_WIDTH,
    yOffset: 0,
    direction: ScrollBarDirection.HORIZONTAL,
    fillColor: 0x333333,
    thumbSize,
    thumbFillColor: 0x888888,
    thumbFocusColor: 0xcccccc,
  };

  horizontalScrollBar.value = new PixiScrollBar(options);
  uiLayer.value.addChild(horizontalScrollBar.value as unknown as Container);
}

function createVerticalScrollbar() {
  if (!app.value || !uiLayer.value) return;

  const options = {
    barWidth: VERTICAL_SCROLL_BAR_WIDTH,
    barHeight: app.value.screen.height - ADD_CHANNEL_BUTTON_HEIGHT,
    xOffset: app.value.screen.width - VERTICAL_SCROLL_BAR_WIDTH,
    yOffset: ADD_CHANNEL_BUTTON_HEIGHT,
    direction: ScrollBarDirection.VERTICAL,
    fillColor: 0x333333,
    thumbSize: 0,
    thumbFillColor: 0x888888,
    thumbFocusColor: 0xaaaaaa,
  };

  verticalScrollBar.value = new PixiScrollBar(options);

  uiLayer.value.addChild(verticalScrollBar.value as unknown as Container);
}

function createTimeline() {
  if (!app.value || !uiLayer.value) return;

  const timelineOptions: PixiTimelineOptions = {
    xOffset: CHANNEL_LIST_WIDTH,
    yOffset: SCROLL_BAR_HEIGHT,
    width: TIMELINE_WIDTH.value,
    height: TIMELINE_HEIGHT,
    duration: TIMELINE_DURATION_SECONDS,
    zoomLevel: zoomLevel.value,
    pixelsPerMajorTick: PIXELS_PER_MAJOR_TICK,
  };

  const timelineInstance = new PixiTimeline(timelineOptions);
  timeline.value = timelineInstance;
  uiLayer.value.addChild(timeline.value as unknown as Container);
}

function createZoomButtons() {
  if (!app.value || !uiLayer.value) return;

  const canvasWidth = app.value.screen.width;
  const positions = getZoomButtonPositions(canvasWidth);

  // Each button at its own slot, as updateZoomButtonPositions places them
  // after a resize (getZoomButtonPositions sets the order)
  plusButton.value = createCircularButton(
    positions.plus.x,
    positions.plus.y,
    positions.radius,
    drawPlusIcon,
    () => zoom('in'),
  );

  minusButton.value = createCircularButton(
    positions.minus.x,
    positions.minus.y,
    positions.radius,
    drawMinusIcon,
    () => zoom('out'),
  );

  uiLayer.value.addChild(plusButton.value as unknown as Container);
  uiLayer.value.addChild(minusButton.value as unknown as Container);
}

function createChannelList() {
  if (!app.value) return;

  const canvasHeight = app.value.screen.height;

  if (channelListContainer.value == null) {
    channelListContainer.value = new PixiChannelList({
      width: CHANNEL_LIST_WIDTH,
      height: canvasHeight,
      buttonHeight: ADD_CHANNEL_BUTTON_HEIGHT,
      emitAddChannel: emitAddChannel,
    });
  } else {
    channelListContainer.value.redraw(canvasHeight);
  }

  channels.value.forEach((channel, index) => {
    const options = {
      channelId: channel.id.toString(),
      channelName: channel.name,
      channelType: channel.channelType,
      rowIdx: index,
      height: ROW_HEIGHT,
      width: CHANNEL_LIST_WIDTH,
      onSwap: emitChannelSwap,
      onTest: emitChannelTest,
      onDelete: emitChannelDelete,
    };

    const channelData = new PixiChannelData(options);

    channelListContainer.value?.addChannelRow(channelData);
  });
}

function createChannelRowContainer(
  channelId: string,
  channelType: ScriptChannelType,
  rowIndex: number,
) {
  if (!scrollableContentContainer.value || !app.value) return;

  const options: PixiChannelEventRowOptions = {
    channelId: channelId,
    channelType: channelType,
    rowIdx: rowIndex,
    height: ROW_HEIGHT,
    timeLineDuration: TIMELINE_DURATION_SECONDS,
    timeLineWidth: TIMELINE_WIDTH,
    hasDragged: hasDragged,
    hasEventBoxDragged: hasEventBoxDragged,
    resetDraggedFlag: () => {
      hasEventBoxDragged.value = false;
    },
    // A tap from a press that began on the ▲▼ control isn't the lane's: Pixi
    // sends it to the row when the press is let go there.
    onClick: (channelId, time) => {
      if (!layerControlPixi.ownsPress) emitAddEvent(channelId, time);
    },
  };

  const eventRow = new PixiChannelEventRow(options);
  // Also onto empty canvas, where no pointermove comes (nothing is hit).
  eventRow.on('pointerleave', () => layerControl.pointerLeftLane(channelId));

  scrollableContentContainer.value.addChild(eventRow as unknown as Container);

  channelRowContainers.value.set(channelId, eventRow);

  // Update positions of any existing event boxes for this channel
  updateEventBoxPositions(channelId);
}

function doAddChannel(channel: Channel) {
  const newIndex = channels.value.length;
  channels.value.push(channel);

  // Create the corresponding row container under the timeline
  createChannelRowContainer(channel.id, channel.channelType, newIndex);
  // Update vertical scrollbar to account for new content
  updateVerticalScrollbar();

  const options = {
    channelId: channel.id,
    channelName: channel.name,
    channelType: channel.channelType,
    rowIdx: newIndex,
    height: ROW_HEIGHT,
    width: CHANNEL_LIST_WIDTH,
    onSwap: emitChannelSwap,
    onTest: emitChannelTest,
    onDelete: emitChannelDelete,
  };

  const channelData = new PixiChannelData(options);
  channelListContainer.value?.addChannelRow(channelData);

  // Update the background height to accommodate the new channel
  if (channelListContainer.value && channelListContainer.value.children[0]) {
    const background = channelListContainer.value.children[0] as Graphics;
    if (app.value) {
      background.clear().rect(0, 0, CHANNEL_LIST_WIDTH, app.value.screen.height).fill(0x2a2a2a);
    }
  }
}

function doRemoveChannel(chId: string) {
  const channelIndex = channels.value.findIndex((ch) => ch.id === chId);
  if (channelIndex === -1) {
    console.error('Channel not found for ID:', chId);
    return;
  }

  channels.value.splice(channelIndex, 1);

  // Out of every row before this one goes: the ▲▼ control is never
  // destroyed with a row.
  layerControl.hide();

  // Destroy all of this channel's event boxes and span bars before tearing
  // down the row container. This short-circuits any in-flight Assets.load
  // callbacks on the events and removes their pointer listeners.
  removeAllEventBoxesForChannel(chId);

  // Remove the corresponding row container under the timeline
  const rowContainer = channelRowContainers.value.get(chId);
  if (rowContainer && scrollableContentContainer.value) {
    scrollableContentContainer.value.removeChild(rowContainer as unknown as Container);
    channelRowContainers.value.delete(chId);
    rowContainer.destroy({ children: true });
  }

  // Destroys the PixiChannelData inside the list as a side effect.
  channelListContainer.value?.removeChannelRow(chId);

  // Update remaining row indices to match their position in the channels array
  channels.value.forEach((channel, index) => {
    const rowContainer = channelRowContainers.value.get(channel.id);
    if (rowContainer && rowContainer.rowIdx !== index) {
      // Calculate the difference and update
      rowContainer.updateIdx(index);
      channelListContainer.value?.updateChannelIndex(channel.id, index);
    }
  });

  // Update vertical scrollbar to account for removed content
  updateVerticalScrollbar();

  // Update the background height to accommodate the removed channel
  if (channelListContainer.value && channelListContainer.value.children[0]) {
    const background = channelListContainer.value.children[0] as Graphics;
    if (app.value) {
      background.clear().rect(0, 0, CHANNEL_LIST_WIDTH, app.value.screen.height).fill(0x2a2a2a);
    }
  }
}

function doSwapChannel(chA: Channel, chB: Channel) {
  const indexA = channels.value.findIndex((ch) => ch.id === chA.id);
  const indexB = channels.value.findIndex((ch) => ch.id === chB.id);

  if (indexA === -1) {
    console.error('Channels not found for swap:', chA.id, chB.id);
    return;
  }

  channels.value[indexA]!.name = chB.name;

  channelListContainer.value?.updateChannel(chA.id, chB.name);

  if (indexB === -1) {
    console.log('swapped Channel A out for Channel B');
    return;
  }

  channels.value[indexB]!.name = chA.name;

  channelListContainer.value?.updateChannel(chB.id, chA.name);
}

function doAddEvent(event: ScriptEvent, scriptChannelType: ScriptChannelType): boolean {
  const rowContainer = channelRowContainers.value.get(event.scriptChannel);
  if (!rowContainer || !app.value) {
    console.error('Channel row container not found for channel ID:', event.scriptChannel);
    return false;
  }
  addEventBox(rowContainer as unknown as Container, event.scriptChannel, event, scriptChannelType);
  return true;
}

function doRemoveEvent(chlId: string, eventId: string) {
  const rowContainer = channelRowContainers.value.get(chlId);
  if (!rowContainer) {
    console.error('Channel row container not found for channel ID:', chlId);
    return;
  }

  removeEventBox(chlId, eventId);
}

// ============================================================================
// UI Update Functions
// ============================================================================

function zoom(direction: 'in' | 'out') {
  // Check bounds
  if (direction === 'out' && zoomLevel.value >= ZOOM_LEVELS.length - 1) return;
  if (direction === 'in' && zoomLevel.value <= 0) return;
  // The ▲▼ control's remembered x is in row px, which a zoom changes: it
  // hides rather than re-read the lane at the old x. A wheel zoom places it
  // again from the pointer once the lanes are drawn (rehoverLayerControl).
  layerControl.hide();

  // Update zoom level
  zoomLevel.value = direction === 'out' ? zoomLevel.value + 1 : zoomLevel.value - 1;

  // Get scale multiplier from configuration
  const scaleMultiplier = ZOOM_LEVELS[zoomLevel.value]!.scaleMultiplier;

  // Update timeline width based on scale
  const oldTimelineWidth = TIMELINE_WIDTH.value;
  TIMELINE_WIDTH.value = (PIXELS_PER_SECOND * TIMELINE_DURATION_SECONDS) / scaleMultiplier;

  // Mark event positions as dirty since timeline width changed
  if (oldTimelineWidth !== TIMELINE_WIDTH.value) {
    eventBoxPositionsDirty.value = true;
    rowBackgroundsDirty.value = true;
    lastTimelineWidth.value = TIMELINE_WIDTH.value;
  }

  // Calculate the focus point before zoom based on scroll position
  if (app.value) {
    const canvasWidth = app.value.screen.width;
    const scrollbarWidth = canvasWidth - CHANNEL_LIST_WIDTH;

    // Calculate the old max scroll to determine position in timeline
    const oldMaxScroll = calculateMaxScroll(timelineScrollWidth(oldTimelineWidth), scrollbarWidth);

    // Determine the focus point based on current scroll position
    let focusPointX: number;

    if (oldMaxScroll === 0) {
      // The timeline and its overscroll (timelineScrollWidth) fit in the viewport: use the center
      focusPointX = scrollbarWidth / 2;
    } else {
      // How far through the scroll range we are (0 = start, 1 = end, past 600 s by the overscroll)
      const scrollProgress = currentWorldX.value / oldMaxScroll;

      // If at the end (>95%), keep the end visible
      if (scrollProgress > ZOOM_SNAP_THRESHOLD_END) {
        // Focus on a point near the right edge of viewport
        focusPointX = scrollbarWidth * ZOOM_FOCUS_EDGE_WEIGHT;
      }
      // If at the beginning (<5%), keep the beginning visible
      else if (scrollProgress < ZOOM_SNAP_THRESHOLD_START) {
        // Focus on a point near the left edge of viewport
        focusPointX = scrollbarWidth * ZOOM_FOCUS_START_WEIGHT;
      }
      // Otherwise, use a weighted focus point
      else {
        // Blend between center and edges based on scroll progress
        // scrollProgress 0.5 (middle) -> use center
        // scrollProgress > 0.5 (toward end) -> bias right
        // scrollProgress < 0.5 (toward start) -> bias left
        const centerWeight = 1 - Math.abs(scrollProgress - 0.5) * 2; // 1 at middle, 0 at edges
        const edgeBias =
          scrollProgress > 0.5
            ? (scrollProgress - 0.5) * 2 // 0 to 1 as we move toward end
            : -(0.5 - scrollProgress) * 2; // -1 to 0 as we move toward start

        focusPointX =
          scrollbarWidth * (0.5 + edgeBias * ZOOM_FOCUS_EDGE_BIAS_MULTIPLIER * (1 - centerWeight));
      }
    }

    // Calculate the time at the focus point
    const focusTimeInSeconds =
      ((currentWorldX.value + focusPointX) / oldTimelineWidth) * TIMELINE_DURATION_SECONDS;

    // Calculate where that time should be in the new timeline
    const newFocusPositionX =
      (focusTimeInSeconds / TIMELINE_DURATION_SECONDS) * TIMELINE_WIDTH.value;

    // Calculate new scroll position to keep the focus time at the focus point
    const newWorldX = newFocusPositionX - focusPointX;
    const newMaxScroll = calculateMaxScroll(
      timelineScrollWidth(TIMELINE_WIDTH.value),
      scrollbarWidth,
    );

    if (newMaxScroll > 0) {
      // If we were at the beginning before (<5%), snap to the beginning after zoom
      if (oldMaxScroll > 0 && currentWorldX.value / oldMaxScroll < ZOOM_SNAP_THRESHOLD_START) {
        currentWorldX.value = 0;
        horizontalScrollOffset.value = 0;
      }
      // If we were at the end before (>95%), snap to the end after zoom
      else if (oldMaxScroll > 0 && currentWorldX.value / oldMaxScroll > ZOOM_SNAP_THRESHOLD_END) {
        currentWorldX.value = newMaxScroll;
        horizontalScrollOffset.value = 1;
      } else {
        currentWorldX.value = clampWorldPosition(newWorldX, newMaxScroll);
        horizontalScrollOffset.value = calculateScrollOffset(currentWorldX.value, newMaxScroll);
      }
    } else {
      currentWorldX.value = 0;
      horizontalScrollOffset.value = 0;
    }
  }

  // Recreate timeline with new scale
  if (timeline.value && uiLayer.value) {
    uiLayer.value.removeChild(timeline.value as unknown as Container);
    timeline.value = null;
  }

  createTimeline();

  // Re-add buttons and channel list so they stay on top of timeline
  if (plusButton.value && minusButton.value && uiLayer.value) {
    uiLayer.value.removeChild(plusButton.value as unknown as Container);
    uiLayer.value.removeChild(minusButton.value as unknown as Container);
    uiLayer.value.addChild(plusButton.value as unknown as Container);
    uiLayer.value.addChild(minusButton.value as unknown as Container);
  }

  // Re-add channel list container so it stays on top
  if (channelListContainer.value && uiLayer.value) {
    uiLayer.value.removeChild(channelListContainer.value as unknown as Container);
    uiLayer.value.addChild(channelListContainer.value as unknown as Container);
  }

  // Update scrollbar to match new timeline width
  updateHorizontalScrollbar();

  // Update the timeline and scrollable content positions based on new scroll values
  if (app.value) {
    const canvasWidth = app.value.screen.width;
    const scrollbarWidth = canvasWidth - CHANNEL_LIST_WIDTH;
    const maxScroll = calculateMaxScroll(timelineScrollWidth(TIMELINE_WIDTH.value), scrollbarWidth);
    const worldX = calculateWorldPosition(horizontalScrollOffset.value, maxScroll);
    currentWorldX.value = worldX;
    updateContainerPositions(worldX, currentWorldY.value);
  }

  // Update all event box positions based on new timeline width
  updateAllEventBoxPositions();

  // Update all row backgrounds based on new timeline width
  updateAllRowBackgrounds();
}

function handleResize() {
  if (!app.value || !pixiContainer.value || !horizontalScrollBar.value) return;
  // The ▲▼ control was placed for the lanes as they were: a resize can
  // clamp the scroll under it and changes the visible lanes. The next move
  // over an overlap places it again.
  layerControl.hide();

  // Force a reflow to get accurate dimensions
  const containerWidth = pixiContainer.value.getBoundingClientRect().width;
  const containerHeight = pixiContainer.value.getBoundingClientRect().height;

  // Resize the canvas using getBoundingClientRect for accuracy
  app.value.renderer.resize(Math.floor(containerWidth) || 800, Math.floor(containerHeight) || 600);

  const newCanvasWidth = app.value.screen.width;
  const scrollbarWidth = newCanvasWidth - CHANNEL_LIST_WIDTH;

  // Calculate new scroll offset based on the stored world position
  const newMaxScroll = calculateMaxScroll(
    timelineScrollWidth(TIMELINE_WIDTH.value),
    scrollbarWidth,
  );

  // If the viewport now holds the timeline and its overscroll, reset to start
  if (newMaxScroll <= 0) {
    horizontalScrollOffset.value = 0;
    currentWorldX.value = 0;
  } else {
    // Clamp the world position to not exceed the new maximum scroll
    const clampedWorldX = clampHorizontalScroll({
      contentSize: timelineScrollWidth(TIMELINE_WIDTH.value),
      viewportSize: scrollbarWidth,
    });
    // Manually update the container position since watch might not trigger if scrollOffset doesn't change
    updateContainerPositions(clampedWorldX, currentWorldY.value);
  }

  // Handle vertical scroll clamping on resize
  const canvasHeight = app.value.screen.height;
  const availableHeight = canvasHeight - ADD_CHANNEL_BUTTON_HEIGHT;
  const totalContentHeight = channels.value.length * ROW_HEIGHT;
  const newMaxScrollY = calculateMaxScroll(totalContentHeight, availableHeight);

  // If the viewport is now larger than or equal to the content, reset to top
  if (newMaxScrollY <= 0) {
    verticalScrollOffset.value = 0;
    currentWorldY.value = 0;
  } else {
    // Clamp the world position to not exceed the new maximum scroll
    const clampedWorldY = clampVerticalScroll({
      contentSize: totalContentHeight,
      viewportSize: availableHeight,
    });
    // Manually update the container position since watch might not trigger if scrollOffset doesn't change
    updateContainerPositions(currentWorldX.value, clampedWorldY);
  }

  updateHorizontalScrollbar();
  updateVerticalScrollbar();
  updateZoomButtonPositions();
  createChannelList();
}

function updateHorizontalScrollbar() {
  if (!app.value || !horizontalScrollBar.value) return;

  const canvasWidth = app.value.screen.width;
  const scrollbarWidth = canvasWidth - CHANNEL_LIST_WIDTH;

  const viewportRatio = calculateViewportRatio(
    scrollbarWidth,
    timelineScrollWidth(TIMELINE_WIDTH.value),
  );
  const newThumbWidth = calculateThumbSize(scrollbarWidth, viewportRatio, MIN_SCROLL_THUMB_WIDTH);

  horizontalScrollBar.value.resize(scrollbarWidth, newThumbWidth, 0, horizontalScrollOffset.value);
}

function updateVerticalScrollbar() {
  if (!app.value || !verticalScrollBar.value) return;

  const canvasHeight = app.value.screen.height;
  const scrollbarHeight = canvasHeight - ADD_CHANNEL_BUTTON_HEIGHT;
  const totalContentHeight = channels.value.length * ROW_HEIGHT;
  const availableHeight = scrollbarHeight;

  // Calculate thumb height based on content ratio
  const viewportRatio = calculateViewportRatio(availableHeight, totalContentHeight);
  const newThumbHeight = calculateThumbSize(
    scrollbarHeight,
    viewportRatio,
    MIN_VERTICAL_SCROLL_THUMB_HEIGHT,
  );

  verticalScrollBar.value.resize(
    scrollbarHeight,
    newThumbHeight,
    app.value.screen.width - VERTICAL_SCROLL_BAR_WIDTH,
    verticalScrollOffset.value,
  );
}

function updateZoomButtonPositions() {
  if (!app.value || !plusButton.value || !minusButton.value) return;

  const canvasWidth = app.value.screen.width;
  const positions = getZoomButtonPositions(canvasWidth);

  plusButton.value.x = positions.plus.x;
  plusButton.value.y = positions.plus.y;

  minusButton.value.x = positions.minus.x;
  minusButton.value.y = positions.minus.y;
}

function updateAllRowBackgrounds() {
  // Skip if backgrounds haven't changed
  if (!rowBackgroundsDirty.value) return;

  // Update background width for all channel rows
  channelRowContainers.value.forEach((rowContainer, channelId) => {
    // The first child is the background graphics
    if (rowContainer.children.length > 0) {
      const rowBg = rowContainer.children[0] as Graphics;
      const rowIndex = Array.from(channelRowContainers.value.keys()).indexOf(channelId);
      const rowColor = rowIndex % 2 === 0 ? 0x2a2a2a : 0x1a1a1a;

      rowBg.clear();
      rowBg.rect(0, 0, TIMELINE_WIDTH.value, ROW_HEIGHT).fill(rowColor);
      rowBg.rect(0, ROW_HEIGHT - 1, TIMELINE_WIDTH.value, 1).fill(0x444444);
    }
  });

  // Clear dirty flag
  rowBackgroundsDirty.value = false;
}

// ============================================================================
// Mouse Handlers
// ============================================================================

function handleGlobalMouseMove(event: MouseEvent) {
  if (!app.value || !pixiContainer.value) return;

  const rect = pixiContainer.value.getBoundingClientRect();
  const canvasX = event.clientX - rect.left;
  const canvasY = event.clientY - rect.top;

  // Handle timeline dragging (grab and drag to scroll)
  if (isDraggingTimeline.value) {
    const deltaX = dragStartX.value - canvasX;
    const deltaY = dragStartY.value - canvasY;

    // Mark as dragged if moved more than threshold
    if (Math.abs(deltaX) > DRAG_THRESHOLD_PIXELS || Math.abs(deltaY) > DRAG_THRESHOLD_PIXELS) {
      hasDragged.value = true;
    }

    // Calculate horizontal scroll offset
    const canvasWidth = app.value.screen.width;
    const scrollbarWidth = canvasWidth - CHANNEL_LIST_WIDTH;
    updateHorizontalScrollByDelta(
      deltaX,
      {
        contentSize: timelineScrollWidth(TIMELINE_WIDTH.value),
        viewportSize: scrollbarWidth,
      },
      dragStartWorldX.value,
    );

    // Calculate vertical scroll offset
    const canvasHeight = app.value.screen.height;
    const availableHeight = canvasHeight - ADD_CHANNEL_BUTTON_HEIGHT;
    const totalContentHeight = channels.value.length * ROW_HEIGHT;
    updateVerticalScrollByDelta(
      deltaY,
      {
        contentSize: totalContentHeight,
        viewportSize: availableHeight,
      },
      dragStartWorldY.value,
    );
  }

  if (horizontalScrollBar.value?.isDragging()) {
    horizontalScrollOffset.value = horizontalScrollBar.value.drag(canvasX);
  }

  if (verticalScrollBar.value?.isDragging()) {
    verticalScrollOffset.value = verticalScrollBar.value.drag(canvasY);
  }
}

function handleGlobalMouseUp(event?: MouseEvent) {
  if (isDraggingTimeline.value) {
    isDraggingTimeline.value = false;

    // Check what's under the cursor and set appropriate cursor
    if (app.value?.canvas && pixiContainer.value && event) {
      const rect = pixiContainer.value.getBoundingClientRect();
      const canvasX = event.clientX - rect.left;
      const canvasY = event.clientY - rect.top;

      // Check if cursor is over a channel row (in the scrollable content area)
      const isOverChannelRows =
        canvasX >= CHANNEL_LIST_WIDTH && canvasY >= ADD_CHANNEL_BUTTON_HEIGHT;

      app.value.canvas.style.cursor = isOverChannelRows ? 'pointer' : '';
    }

    // Reset the drag flag after a short delay to allow pointertap to check it first
    setTimeout(() => {
      hasDragged.value = false;
    }, 50);
  }

  horizontalScrollBar.value?.endDrag();

  verticalScrollBar.value?.endDrag();
}

// A right-click, or whatever else asks for a context menu (a Mac's
// Ctrl-click): the browser's own menu never shows on the timeline, and on an
// event's box (the topmost there) the event menu opens instead (T-049). From
// the DOM event rather than a Pixi tap, as platforms differ in which button
// asks, and in whether they ask on the press or on the release.
function handleContextMenu(event: MouseEvent) {
  event.preventDefault();
  // No renderer when the app failed to start, and no scene to hit-test until
  // Pixi hears its first pointer event.
  const events = app.value?.renderer?.events;
  if (!events?.rootBoundary.rootTarget) return;
  const point = new Point();
  events.mapPositionToPoint(point, event.clientX, event.clientY);
  const scriptEvent = scriptEventAt(events.rootBoundary.hitTest(point.x, point.y));
  if (!scriptEvent || !takePressForMenu()) return;
  emit('eventMenu', scriptEvent, { x: event.clientX, y: event.clientY });
}

function handleWheel(event: WheelEvent) {
  event.preventDefault();

  // Check if mouse is over timeline specifically
  const isOverTimeline =
    !event.ctrlKey &&
    pixiContainer.value &&
    event.offsetX >= CHANNEL_LIST_WIDTH &&
    event.offsetY >= SCROLL_BAR_HEIGHT &&
    event.offsetY < ADD_CHANNEL_BUTTON_HEIGHT;

  // Check if Ctrl key is held OR mouse is over timeline
  if (event.ctrlKey || isOverTimeline) {
    // Accumulate scroll delta
    if (event.deltaY < 0) {
      zoomScrollAccumulator.value--;
    } else if (event.deltaY > 0) {
      zoomScrollAccumulator.value++;
    }

    // Check if we've accumulated required scroll events
    const fromZoom = zoomLevel.value;
    if (zoomScrollAccumulator.value <= -ZOOM_SCROLL_TICKS_REQUIRED) {
      zoom('in');
      zoomScrollAccumulator.value = 0;
    } else if (zoomScrollAccumulator.value >= ZOOM_SCROLL_TICKS_REQUIRED) {
      zoom('out');
      zoomScrollAccumulator.value = 0;
    }
    if (zoomLevel.value !== fromZoom) rehoverLayerControl();
    return;
  }

  if (!app.value || !verticalScrollBar.value) return;

  const canvasHeight = app.value.screen.height;
  const availableHeight = canvasHeight - ADD_CHANNEL_BUTTON_HEIGHT;
  const totalContentHeight = channels.value.length * ROW_HEIGHT;

  // Use scroll state manager to handle wheel scrolling
  const fromWorldY = currentWorldY.value;
  const didScroll = updateVerticalScrollByWheel(
    event.deltaY,
    {
      contentSize: totalContentHeight,
      viewportSize: availableHeight,
    },
    0.5,
  );

  if (!didScroll) return;
  verticalScrollBar.value.setDragging(true);
  verticalScrollBar.value?.drag(
    verticalScrollOffset.value * (canvasHeight - ADD_CHANNEL_BUTTON_HEIGHT),
  );
  verticalScrollBar.value.endDrag();
  if (currentWorldY.value !== fromWorldY) rehoverLayerControl();
}

// The ▲▼ control is an affordance (T-030): if it fails, it logs and hides,
// and never stops an edit or a drag (the layers callback runs inside them),
// Pixi's event dispatch, or the ticker (a throw in a ticker callback stops
// it asking for the next frame, and with it every render). Every way in
// that can show the control goes through here; the ones that only hide it
// end in removeFromParent. Each failure is logged once: one that repeats
// would otherwise log on every pointer move over the overlap.
const loggedLayerControlFailures = new Set<string>();
function guardLayerControl(what: string, run: () => void) {
  try {
    run();
  } catch (error) {
    const failure = `${what}: ${error instanceof Error ? error.message : String(error)}`;
    if (!loggedLayerControlFailures.has(failure)) {
      loggedLayerControlFailures.add(failure);
      console.error(`The ▲▼ control could not ${what}:`, error);
    }
    layerControl.hide();
  }
}

// The ▲▼ control follows the pointer (T-030): over a lane (a box or the row
// itself) it shows on the overlap there, on the control it keeps its boxes
// (or hides, during a drag or a pan), and anywhere else it hides. Walks up from the pointer's target. Pixi hears
// moves anywhere on the page and hit-tests them, and the rows run past the
// canvas's edges, so a pointer not over the canvas itself (beside it, or on
// a dialog over it) hides the control whatever it hits. Pixi's EventsTicker
// replays a still pointer's move on `document`, which this would read as off
// the canvas, but only over 'dynamic' objects, and the scene has none: one
// added later would make the control hide about every ten frames.
function trackLayerHover(over: EventTarget | null, target: Container | null, global: PointData) {
  guardLayerControl('follow the pointer', () => {
    if (!app.value || over !== app.value.canvas) {
      layerControl.hide();
      return;
    }
    for (let node = target; node; node = node.parent) {
      // On the control it keeps the boxes it opened with, unless a drag or
      // a pan is in progress.
      if (node instanceof PixiLayerControl) {
        layerControl.pointerOverControl();
        return;
      }
      if (node instanceof PixiChannelEventRow) {
        layerControl.pointerOverLane(node.channelId, node.toLocal(global).x);
        return;
      }
    }
    layerControl.hide();
  });
}

// A wheel zoom or scroll that moved the lanes under a still pointer, where
// no pointermove follows. The control hides, and Pixi's latest pointer (it
// takes every move on the page, onto empty canvas too, and every press,
// release, and entry to or exit from the canvas) is hit-tested again once
// the lanes are drawn where they went: a vertical scroll moves the rows in a
// watcher, and Pixi's hit test reads transforms that a render updates. The
// handler calls it only when the wheel moved something, so a wheel at a zoom
// or scroll limit leaves the control where it is. Pixi's pointer after a
// fast exit from the window can be the canvas's own pointerleave, whose
// target is the canvas, so the leave below must cancel a waiting re-hover.
let rehoverPending = false;
function rehoverLayerControl() {
  if (!app.value) return;
  layerControl.hide();
  if (rehoverPending) return;
  rehoverPending = true;
  // UTILITY runs after the app's render (LOW) in the same tick.
  app.value.ticker.addOnce(
    () => {
      if (!rehoverPending || !app.value) return;
      rehoverPending = false;
      const pixiApp = app.value;
      // Inside the guard: a throw here would otherwise stop the ticker.
      guardLayerControl('follow the wheel', () => {
        const { events } = pixiApp.renderer;
        const { pointer } = events;
        // No nativeEvent until Pixi hears its first pointer event: hidden then.
        trackLayerHover(
          pointer.nativeEvent?.target ?? null,
          events.rootBoundary.hitTest(pointer.global.x, pointer.global.y),
          pointer.global,
        );
      });
    },
    undefined,
    UPDATE_PRIORITY.UTILITY,
  );
}

// The pointer left the canvas's box: for the page, a dialog over it, or the
// window. Pixi may have nothing under it to tell, so the control hides here,
// and a re-hover still waiting for a render is dropped.
let layerControlElement: HTMLElement | null = null;
function layerPointerLeftCanvas() {
  rehoverPending = false;
  layerControl.hide();
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

function updateContainerPositions(worldX: number, worldY: number) {
  if (scrollableContentContainer.value) {
    scrollableContentContainer.value.x = CHANNEL_LIST_WIDTH - worldX;
    scrollableContentContainer.value.y = ADD_CHANNEL_BUTTON_HEIGHT - worldY;
  }

  if (timeline.value) {
    timeline.value.x = CHANNEL_LIST_WIDTH - worldX;
  }

  if (channelListContainer.value) {
    channelListContainer.value.setScrollableY(worldY);
  }
}

function getZoomButtonPositions(canvasWidth: number) {
  const buttonRadius = 15;
  const buttonSpacing = 8;
  const rightMargin = VERTICAL_SCROLL_BAR_WIDTH + 10;
  const topMargin = SCROLL_BAR_HEIGHT + 10;

  // Plus on the left, minus on the right
  return {
    plus: {
      x: canvasWidth - rightMargin - buttonRadius * 4 - buttonSpacing,
      y: topMargin,
    },
    minus: {
      x: canvasWidth - rightMargin - buttonRadius * 2,
      y: topMargin,
    },
    radius: buttonRadius,
  };
}
</script>

<template>
  <div class="h-full w-full overflow-hidden flex flex-col">
    <div
      id="scripter"
      class="flex-1 min-h-0 border border-gray-300 m-4"
    >
      <div
        ref="pixiContainer"
        class="w-full h-full bg-black"
        @contextmenu="handleContextMenu"
      ></div>
    </div>
  </div>
</template>
