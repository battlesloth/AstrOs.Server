import { ScriptChannelType } from '@/enums';
import type { RandomMaestroEvent, ScriptEvent } from '@/models';
import {
  Assets,
  Container,
  FederatedPointerEvent,
  Graphics,
  Sprite,
  Text,
  TextStyle,
  Texture,
  type PointData,
} from 'pixi.js';
import {
  SPAN_HANDLE_WIDTH,
  SPAN_ICON_ZONE_END,
  SPAN_ICON_ZONE_WIDTH,
  spanBandY,
  spanBarGeometry,
  spanBarParts,
} from '@/utils/spanBarLayout';
import { spanDragMode, type SpanDragMode } from '@/utils/spanRules';
import { wrapText } from './helpers';

// A random span on the timeline: a bar from its start to its end (T-023;
// spec .docs/specs/20261022-0748-random-span-events-design.md § The bar,
// mockup option A). The icon zone holds the random glyph and the
// channel-type icon, the summary is written out beside it, and a bar on a
// servo lane shades its min–max position range in the zone, behind the
// icons. Every bar has an 8 px handle inside each end, and is at least as
// wide as its two handles and the icon zone between them (T-028; layers
// spec § 1); past a shorter span's true end it is greyed out. A press drags
// the span's body, or resizes it by a handle (T-024, T-028); useEventBoxes
// runs the drag.

export interface PixiSpanEventOptions {
  // Only a span gets a bar (isSpanEvent).
  scriptEvent: ScriptEvent & { endTime: number };
  scriptChannelType: ScriptChannelType;
  rowHeight: number;
  timelineWidth: number;
  timelineDurationSeconds: number;
  // The bar's text: spanSummary with the app's t. The bar passes its own lane
  // type, the one its icons and band use, so the two can't disagree.
  summarize: (scriptEvent: ScriptEvent, channelType: ScriptChannelType) => string;
  onPointerTap: (event: FederatedPointerEvent, scriptEvent: ScriptEvent) => void;
  // A press: useEventBoxes starts the drag dragModeAt names.
  onPointerDown: (event: FederatedPointerEvent, bar: PixiSpanEvent) => void;
}

// The light box and dark border of a point event's box (PixiChannelEvent).
const BOX_COLOR = 0xf5f5f5;
const BORDER_COLOR = 0x3a3a3a;
const DIVIDER_COLOR = 0xbbbbbb;
const TEXT_COLOR = 0x222222;
const TEXT_SIZE = 12;
const TEXT_TOP = 6;
const MAX_TEXT_LINES = 3;
// The part of a bar drawn past its span's true end (a span shorter than
// the minimum width): the box colour, see-through, so it reads as greyed
// out against the dark row.
const EXTENSION_ALPHA = 0.45;
const BAND_COLOR = 0x3b82f6;
const BAND_FILL_ALPHA = 0.18;
const BAND_LINE_ALPHA = 0.7;
// Vertical inset of the band and divider, clear of the 2 px border.
const INSET = 4;
// The inside of the 2 px border, which is centred on the bar's edges.
const BORDER_INSIDE = 1;
// The handles (T-028; the layers mockup's look): a light strip with a grip
// of two 1 px lines.
const HANDLE_COLOR = 0xc9d3df;
const GRIP_COLOR = 0x556070;
const GRIP_LENGTH = 20;
// Icons: a white tint leaves an SVG's own white fill and black outline.
const NO_TINT = 0xffffff;
const GPIO_HIGH_TINT = 0x00e500;
const GPIO_LOW_TINT = 0xbbbbbb;
const GLYPH_SIZE = 24;
const SERVO_ICON_SIZE = 26;
// The arm sits above the body's centre, in a point box's proportions
// (10 px at its 115 px icon).
const SERVO_ARM_OFFSET = (SERVO_ICON_SIZE * 10) / 115;
const ARROW_SIZE = 16;
// Children are destroyed with their GraphicsContext: a Graphics destroyed
// with options keeps it otherwise, and the renderer holds its GPU data until
// the app goes. Textures are left alone, since the icons share them with
// every other bar and box through the Assets cache.
const DESTROY_CHILDREN = { children: true, context: true } as const;

export class PixiSpanEvent extends Container {
  // Wider than the option: a dialog edits the event in place, so it can
  // briefly be a point until useEventBoxes swaps this bar for a box.
  readonly scriptEvent: ScriptEvent;
  readonly scriptChannelType: ScriptChannelType;
  readonly boxHeight: number;
  private readonly options: PixiSpanEventOptions;
  // The widths last laid out: drawn, and the span's own (spanBarGeometry).
  private laidOutWidth = 0;
  private laidOutSpanWidth = 0;
  private timelineWidth: number;
  private isDestroyed = false;
  // Bumped by rebuild(), so an icon load still in flight from the old
  // content can't add its icon to the new one.
  private contentGeneration = 0;
  private summary = '';
  // Set by setContainerContent(), which the constructor calls.
  private extension!: Graphics;
  private background!: Graphics;
  private band: Graphics | null = null;
  private divider!: Graphics;
  private endHandle!: Graphics;
  private trueEnd!: Graphics;
  private icons!: Container;
  private summaryText!: Text;

  constructor(options: PixiSpanEventOptions) {
    super();
    this.scriptEvent = options.scriptEvent;
    this.scriptChannelType = options.scriptChannelType;
    this.options = options;
    this.timelineWidth = options.timelineWidth;

    this.boxHeight = options.rowHeight - 10;
    this.y = 5;

    // A left tap opens the span's dialog (onPointerTap filters the buttons),
    // and a left press drags it (onPointerDown filters too).
    this.eventMode = 'static';
    this.cursor = 'grab';

    this.setContainerContent();

    this.on('pointertap', (event: FederatedPointerEvent) => {
      options.onPointerTap(event, this.scriptEvent);
    });

    this.on('pointerdown', (event: FederatedPointerEvent) => {
      options.onPointerDown(event, this);
    });

    // The cursor offers what a press would drag. Not while a button is held:
    // a drag sets its own, and a drag of another box may pass over.
    this.on('pointermove', (event: FederatedPointerEvent) => {
      if (event.buttons !== 0) return;
      this.cursor = this.dragModeAt(event.global) === 'body' ? 'grab' : 'ew-resize';
    });
  }

  // The drawn width last laid out: at least SPAN_MIN_WIDTH, so wider than a
  // short span (see spanBarGeometry). Not the span's length.
  get boxWidth(): number {
    return this.laidOutWidth;
  }

  /**
   * What a press at `global` would drag: the start edge on the start handle,
   * the end edge on the end handle, or the body between them. Judged on the
   * drawn width as last laid out (spanDragMode), so a widened bar's end
   * handle is at its drawn end, and everything between the handles, the
   * greyed-out part included, is body (T-028).
   */
  dragModeAt(global: PointData): SpanDragMode {
    return spanDragMode(this.toLocal(global).x, this.laidOutWidth);
  }

  /**
   * The time at the bar's drawn right edge, as last laid out: the span's end,
   * unless the bar is drawn widened past it, when it's the start plus the
   * drawn width at the current scale. Where a widened bar's end handle takes
   * the span's end when dragged (useEventBoxes; T-028, Jeff's option A).
   * NaN when that isn't a finite number (bad stored data, a timeline width
   * of 0), so the drag's clamp stops the drag and logs it.
   */
  drawnEndS(): number {
    const { time, endTime } = this.scriptEvent;
    const widened = this.laidOutSpanWidth < this.laidOutWidth;
    const pxPerS = this.timelineWidth / this.options.timelineDurationSeconds;
    const end = !widened && endTime != null ? endTime : time + this.laidOutWidth / pxPerS;
    return Number.isFinite(end) ? end : NaN;
  }

  /**
   * Places and sizes the bar from the span's times for a timeline width.
   * Called on every zoom and after an edit. The content is laid out again
   * only when the drawn width or the span's own width changes: a bar at
   * its minimum width keeps its width while its true end moves.
   */
  updatePosition(timelineWidth: number) {
    if (this.isDestroyed) return;
    this.timelineWidth = timelineWidth;
    const { x, width, spanWidth } = this.geometry();
    this.x = x;
    if (width !== this.laidOutWidth || spanWidth !== this.laidOutSpanWidth) {
      this.laidOutWidth = width;
      this.laidOutSpanWidth = spanWidth;
      this.layout();
    }
  }

  /**
   * Rebuilds the bar from scriptEvent. Call this after the span is edited.
   */
  rebuild() {
    if (this.isDestroyed) return;
    this.contentGeneration++;

    // Destroy and remove all existing children to avoid leaking Pixi objects
    while (this.children.length > 0) {
      const child = this.removeChildAt(0);
      child.destroy(DESTROY_CHILDREN);
    }

    this.setContainerContent();
  }

  /**
   * Override of Pixi's Container.destroy so we can mark the instance as
   * destroyed (which short-circuits any in-flight Assets.load callbacks) and
   * explicitly detach pointer listeners before the normal teardown runs.
   *
   * The children's GraphicsContexts are always freed (DESTROY_CHILDREN).
   * No options, or true, mean DESTROY_CHILDREN, so even destroy(true) spares
   * the shared icon textures; false keeps the children, as in Pixi; options
   * given are kept, apart from context.
   *
   * Idempotent — safe to call more than once.
   */
  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    if (this.isDestroyed) return;
    this.isDestroyed = true;
    this.removeAllListeners();
    if (options === false) {
      super.destroy(false);
      return;
    }
    const given = typeof options === 'object' ? options : {};
    super.destroy({ ...DESTROY_CHILDREN, ...given, context: true });
  }

  private geometry() {
    // endTime is null only while an edit turns the span into a point, before
    // the bar is swapped; it has no length then, and draws at the minimum.
    const { time, endTime } = this.scriptEvent;
    return spanBarGeometry(
      time,
      endTime ?? time,
      this.timelineWidth,
      this.options.timelineDurationSeconds,
    );
  }

  // The lane's type, not the payload's isServo, as the summary's: a bar
  // shows one kind (Jeff, 2026-12-05).
  private isServoLane(): boolean {
    return this.scriptChannelType === ScriptChannelType.SERVO;
  }

  private setContainerContent() {
    this.summary = this.options.summarize(this.scriptEvent, this.scriptChannelType);

    this.extension = new Graphics({ label: 'extension' });
    this.background = new Graphics({ label: 'background' });
    this.band = this.isServoLane() ? new Graphics({ label: 'band' }) : null;

    this.divider = new Graphics({ label: 'divider' });
    this.divider
      .moveTo(SPAN_ICON_ZONE_END, INSET)
      .lineTo(SPAN_ICON_ZONE_END, this.boxHeight - INSET)
      .stroke({ width: 1, color: DIVIDER_COLOR });

    const startHandle = this.makeHandle('start-handle');
    this.endHandle = this.makeHandle('end-handle');
    this.trueEnd = new Graphics({ label: 'true-end' });

    this.icons = new Container({ label: 'icons' });
    this.loadIcons();

    this.summaryText = new Text({
      label: 'summary',
      text: '',
      style: new TextStyle({ fontFamily: 'Arial', fontSize: TEXT_SIZE, fill: TEXT_COLOR }),
    });
    this.summaryText.y = TEXT_TOP;

    // The extension goes under the background, so the border stays dark
    // all the way round. The handles go over both, so a widened bar's end
    // handle shows at full strength over the greyed-out part. The true-end
    // line goes over the handles, which would hide it on a span under 8 px
    // on screen or 48–55 px; the icons stay over it.
    this.addChild(this.extension, this.background);
    if (this.band) this.addChild(this.band);
    this.addChild(
      this.divider,
      startHandle,
      this.endHandle,
      this.trueEnd,
      this.icons,
      this.summaryText,
    );

    const { x, width, spanWidth } = this.geometry();
    this.x = x;
    this.laidOutWidth = width;
    this.laidOutSpanWidth = spanWidth;
    this.layout();
  }

  // Draws the parts that depend on the drawn width and the span's own, and
  // hides what doesn't fit. spanBarGeometry keeps spanWidth ≤ width.
  private layout() {
    const width = this.laidOutWidth;
    const spanWidth = this.laidOutSpanWidth;
    const widened = spanWidth < width;
    const parts = spanBarParts(width);

    // Past the span's true end: greyed out, with a dark line at the end.
    this.extension.clear();
    this.extension.visible = widened;
    if (widened) {
      this.extension
        .rect(spanWidth, 0, width - spanWidth, this.boxHeight)
        .fill({ color: BOX_COLOR, alpha: EXTENSION_ALPHA });
    }

    this.background.clear();
    if (spanWidth > 0) this.background.rect(0, 0, spanWidth, this.boxHeight).fill(BOX_COLOR);
    this.background.rect(0, 0, width, this.boxHeight).stroke({ width: 2, color: BORDER_COLOR });

    this.trueEnd.clear();
    this.trueEnd.visible = widened;
    if (widened) {
      this.trueEnd
        .moveTo(spanWidth, 0)
        .lineTo(spanWidth, this.boxHeight)
        .stroke({ width: 2, color: BORDER_COLOR });
    }

    this.drawBand();

    this.endHandle.x = width - SPAN_HANDLE_WIDTH;

    this.divider.visible = parts.divider;

    this.summaryText.visible = parts.text !== null;
    if (parts.text) {
      this.summaryText.x = parts.text.x;
      this.summaryText.text = wrapText(
        this.summary,
        this.summaryText.style,
        parts.text.width,
        MAX_TEXT_LINES,
      );
    }
  }

  // The servo's min–max position range, 100 % at the top, in the icon zone
  // behind the icons, so the summary stays clear of it (Jeff, 2026-12-04):
  // across the zone, from the start handle to where the divider is. A bar
  // is never narrower than its two handles and the zone, so this holds at
  // every width.
  private drawBand() {
    if (!this.band) return;
    this.band.clear();

    const payload = this.scriptEvent.event as Partial<RandomMaestroEvent> | undefined;
    const y = spanBandY(
      payload?.minPos ?? NaN,
      payload?.maxPos ?? NaN,
      INSET,
      this.boxHeight - 2 * INSET,
    );
    const start = SPAN_HANDLE_WIDTH;
    const end = SPAN_ICON_ZONE_END;
    if (!y) return;

    this.band
      .rect(start, y.top, end - start, y.bottom - y.top)
      .fill({ color: BAND_COLOR, alpha: BAND_FILL_ALPHA });
    this.band
      .moveTo(start, y.top)
      .lineTo(end, y.top)
      .moveTo(start, y.bottom)
      .lineTo(end, y.bottom)
      .stroke({ width: 1, color: BAND_COLOR, alpha: BAND_LINE_ALPHA });
  }

  // An 8 px handle inside one end of the bar (T-028): filled the bar's full
  // height inside the border, with a grip of two 1 px lines centred on the
  // fill. The start handle's fill starts at BORDER_INSIDE, inside the left
  // border; the end handle's ends at SPAN_HANDLE_WIDTH - BORDER_INSIDE,
  // inside the right border, which is centred on the bar's edge at x
  // SPAN_HANDLE_WIDTH in the handle's own space. layout() places the end
  // handle.
  private makeHandle(label: 'start-handle' | 'end-handle'): Graphics {
    const handle = new Graphics({ label });
    const left = label === 'start-handle' ? BORDER_INSIDE : 0;
    const width = SPAN_HANDLE_WIDTH - BORDER_INSIDE;
    const centre = left + width / 2;
    const top = this.boxHeight / 2 - GRIP_LENGTH / 2;
    handle.rect(left, BORDER_INSIDE, width, this.boxHeight - 2 * BORDER_INSIDE).fill(HANDLE_COLOR);
    handle
      .moveTo(centre - 1, top)
      .lineTo(centre - 1, top + GRIP_LENGTH)
      .moveTo(centre + 1, top)
      .lineTo(centre + 1, top + GRIP_LENGTH)
      .stroke({ width: 1, color: GRIP_COLOR });
    return handle;
  }

  private loadIcons() {
    const centre = SPAN_HANDLE_WIDTH + SPAN_ICON_ZONE_WIDTH / 2;
    const glyphY = this.boxHeight * 0.32;
    const channelY = this.boxHeight * 0.68;

    this.loadAsset('random', (texture) => {
      this.addIcon(texture, centre, glyphY, GLYPH_SIZE, NO_TINT);
    });

    switch (this.scriptChannelType) {
      case ScriptChannelType.SERVO:
        // The body with its arm upright, as a point box draws a servo at 50 %.
        this.loadAsset('servo', (texture) => {
          this.addIcon(texture, centre, channelY, SERVO_ICON_SIZE, NO_TINT);
          this.loadAsset('servo_arm', (arm) => {
            const icon = this.addIcon(arm, centre, channelY - SERVO_ARM_OFFSET, SERVO_ICON_SIZE);
            icon.anchor.set(0.5, 0.4);
          });
        });
        break;
      case ScriptChannelType.GPIO:
        this.loadAsset('arrowUp', (texture) => {
          this.addIcon(texture, centre - ARROW_SIZE / 2, channelY, ARROW_SIZE, GPIO_HIGH_TINT);
        });
        this.loadAsset('arrowDown', (texture) => {
          this.addIcon(texture, centre + ARROW_SIZE / 2, channelY, ARROW_SIZE, GPIO_LOW_TINT);
        });
        break;
      default:
        // Spans exist on servo and GPIO channels only; the glyph is enough.
        break;
    }
  }

  /**
   * Loads a texture asynchronously and applies it via the callback, but
   * aborts if the bar has been destroyed or rebuilt in the meantime, so a
   * late `.then()` never adds an icon to a destroyed container or a second
   * copy to rebuilt content.
   */
  private loadAsset(asset: string, apply: (texture: Texture) => void) {
    const generation = this.contentGeneration;
    // The rejection handler sees load failures only; an error thrown by apply
    // stays an unhandled rejection rather than being reported as a load.
    Assets.load(asset).then(
      (texture: Texture | null) => {
        if (this.isDestroyed || generation !== this.contentGeneration) return;
        // Pixi resolves an alias it has no asset for (a typo, an unregistered
        // icon) with null, after only its own warning.
        if (!texture) {
          console.error(`PixiSpanEvent: icon '${asset}' loaded as nothing`, this.scriptEvent.id);
          return;
        }
        apply(texture);
      },
      (err: unknown) => {
        console.error(`PixiSpanEvent: failed to load icon '${asset}'`, this.scriptEvent.id, err);
      },
    );
  }

  private addIcon(texture: Texture, x: number, y: number, size: number, tint = NO_TINT): Sprite {
    const icon = new Sprite(texture);
    icon.anchor.set(0.5);
    icon.width = size;
    icon.height = size;
    icon.tint = tint;
    icon.x = x;
    icon.y = y;
    this.icons.addChild(icon);
    return icon;
  }
}
