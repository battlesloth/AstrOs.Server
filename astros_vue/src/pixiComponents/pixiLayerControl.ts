import {
  Container,
  Graphics,
  Point,
  Rectangle,
  Text,
  TextStyle,
  type DestroyOptions,
  type FederatedPointerEvent,
} from 'pixi.js';

// The ▲ n of m ▼ control over an overlap on a lane (the timeline event layers
// spec, § 4; T-030), as the mockup draws it: a dark pill with an amber
// border at the top of the lane, n in amber. useLayerControl decides where
// along the lane it goes and what its buttons do; this draws it, keeps it
// below the timeline header, and takes the presses.

const HEIGHT = 20;
// Its top in the row: over the stripe (0–5) and the boxes' top edge (5).
// Also its gap below the timeline header when its row's top is under it,
// and above the row's bottom when it is lowered as far as it goes.
const TOP = 2;
const PADDING = 4;
const BUTTON_WIDTH = 22;
// Room between the buttons for "99 of 99" at 11 px, with 2 px either side;
// a longer label is scaled down to fit.
const LABEL_SLOT = 44;
const LABEL_MAX_WIDTH = LABEL_SLOT - 4;
// Fixed, so the hover can place the control before its label is set.
const CONTROL_WIDTH = PADDING + BUTTON_WIDTH + LABEL_SLOT + BUTTON_WIDTH + PADDING;

const FILL = 0x111111;
const AMBER = 0xf59e0b;
const WHITE = 0xffffff;
const TEXT_SIZE = 11;

// The text with NaN, which no real n is, in n's place, split around it, so
// a translation can put n anywhere. A label that doesn't show the marker is
// drawn whole, with no n of its own; one that shows n twice has its first n
// in amber and the rest in the text around it.
function labelParts(
  label: (n: number, m: number) => string,
  n: number,
  m: number,
): [before: string, n: string, after: string] {
  const marked = label(NaN, m);
  const at = marked.indexOf('NaN');
  if (at === -1) return [label(n, m), '', ''];
  return [
    marked.slice(0, at),
    String(n),
    marked
      .slice(at + 'NaN'.length)
      .split('NaN')
      .join(String(n)),
  ];
}

function triangle(points: number[]): Graphics {
  const g = new Graphics().poly(points).fill(WHITE);
  g.eventMode = 'none';
  return g;
}

function text(label: string, fill: number, bold = false): Text {
  const t = new Text({
    label,
    text: '',
    style: new TextStyle({
      fontFamily: 'Arial',
      fontSize: TEXT_SIZE,
      fill,
      fontWeight: bold ? 'bold' : 'normal',
    }),
  });
  t.anchor.y = 0.5;
  t.y = HEIGHT / 2;
  // Centring puts the texts between pixels; Pixi draws them on whole ones.
  t.roundPixels = true;
  return t;
}

export class PixiLayerControl extends Container {
  readonly controlWidth = CONTROL_WIDTH;

  private readonly labelFor: (n: number, m: number) => string;
  private readonly lanesTop: number;
  private readonly rowHeight: number;
  private readonly pixelRatio: () => number;
  private readonly labelBox: Container;
  private readonly before: Text;
  private readonly n: Text;
  private readonly after: Text;
  // The press the control holds: from its pointerdown until a task after
  // the browser's pointerup or pointercancel, at once at the next pointerdown
  // anywhere, or on destroy. Aborting it takes the window listeners away.
  private heldPress: AbortController | null = null;

  constructor(options: {
    /**
     * A left click on ▲ / ▼. They run inside Pixi's event dispatch, where a
     * throw stops the event for everything after it: the view guards them.
     */
    onUp: () => void;
    onDown: () => void;
    /**
     * The "n of m" text. It is also called with NaN for n, to find where n
     * goes, so it must not choose its wording by n.
     */
    label: (n: number, m: number) => string;
    /** where the lanes come into view below the timeline header, in canvas px down the canvas */
    lanesTop: number;
    /** a row's height, which the control stays inside */
    rowHeight: number;
    /** the renderer's pixels to a canvas px (its resolution), the grid the control snaps to */
    pixelRatio: () => number;
  }) {
    super({ label: 'layer-control' });
    this.labelFor = options.label;
    this.lanesTop = options.lanesTop;
    this.rowHeight = options.rowHeight;
    this.pixelRatio = options.pixelRatio;

    // Every press stops at the control, on any button, so it starts no box
    // drag or timeline pan. So does the release's tap: Pixi sends it to the
    // nearest container holding both the press and the release, so a press
    // on ▲ let go on ▼ taps the control itself, which must not pass it on to
    // the row. A press let go off the control taps the row (or a container
    // above it); ownsPress tells the row's add path to leave that one.
    this.eventMode = 'static';
    this.on('pointerdown', (event: FederatedPointerEvent) => {
      event.stopPropagation();
      this.holdPress();
    });
    this.on('pointertap', (event: FederatedPointerEvent) => event.stopPropagation());

    // The parts take the pointer, so a press on them lands on the control.
    // The border is inside the edge: on whole pixels, as the control is, a
    // 1 px line fills one row of pixels rather than half of two.
    const background = new Graphics({ label: 'background' })
      .roundRect(0, 0, CONTROL_WIDTH, HEIGHT, HEIGHT / 2)
      .fill(FILL)
      .stroke({ width: 1, color: AMBER, alignment: 1 });
    background.eventMode = 'static';
    // No 'pointer' from the row: a click here adds nothing.
    background.cursor = 'default';

    const centreY = HEIGHT / 2;
    const half = BUTTON_WIDTH / 2;
    const up = new Container({ label: 'up', x: PADDING });
    up.addChild(triangle([half - 4, centreY + 3, half + 4, centreY + 3, half, centreY - 3]));
    const down = new Container({ label: 'down', x: CONTROL_WIDTH - PADDING - BUTTON_WIDTH });
    down.addChild(triangle([half - 4, centreY - 3, half + 4, centreY - 3, half, centreY + 3]));
    // The buttons act on a left tap only: the tap of a press let go on the
    // same button.
    for (const [button, onLeftTap] of [
      [up, options.onUp],
      [down, options.onDown],
    ] as const) {
      button.eventMode = 'static';
      button.hitArea = new Rectangle(0, 0, BUTTON_WIDTH, HEIGHT);
      button.cursor = 'pointer';
      button.on('pointertap', (event: FederatedPointerEvent) => {
        if (event.button === 0) onLeftTap();
      });
    }

    this.before = text('label-before', WHITE);
    this.n = text('label-n', AMBER, true);
    this.after = text('label-after', WHITE);
    this.labelBox = new Container({ label: 'label', x: CONTROL_WIDTH / 2 });
    this.labelBox.eventMode = 'none';
    this.labelBox.addChild(this.before, this.n, this.after);

    this.addChild(background, this.labelBox, up, down);
  }

  /**
   * Shows "n of m" with its left edge at `left` (row px) along the row's
   * top, as the row's last child, so it is over every box; moved there if it
   * is already in that row. Where the row's top is under the timeline
   * header, it goes just below the header instead, but no lower than the
   * row's bottom (below it, the next row would cover it). It lands on whole
   * device pixels.
   */
  showIn(row: Container, left: number, n: number, m: number) {
    // Destroyed (with a row it was left in), it has lost its parts and its
    // presses: say so, rather than fail half way into the row.
    if (this.destroyed) throw new Error('The ▲▼ control was used after it was destroyed');
    if (this.parent === row) row.setChildIndex(this, row.children.length - 1);
    else row.addChild(this);
    const underHeader = this.lanesTop - row.toGlobal(new Point(0, 0)).y;
    const y = Math.min(Math.max(TOP, underHeader + TOP), this.rowHeight - HEIGHT - TOP);
    // The rows scroll by fractions of a pixel, so a whole x in the row
    // isn't enough.
    const ratio = this.pixelRatio();
    const asked = row.toGlobal(new Point(left, y));
    const snap = (v: number) => Math.round(v * ratio) / ratio;
    this.position.copyFrom(row.toLocal(new Point(snap(asked.x), snap(asked.y))));
    this.layOutLabel(n, m);
  }

  /** Takes the control out of its row, so a row destroyed later can't destroy it. */
  hide() {
    this.removeFromParent();
  }

  /**
   * A press began on the control and its release is still to come, or is
   * being dispatched: wherever it is let go, even with the control hidden
   * meanwhile, its tap adds no event.
   */
  get ownsPress(): boolean {
    return this.heldPress !== null;
  }

  override destroy(options?: DestroyOptions) {
    this.heldPress?.abort();
    this.heldPress = null;
    super.destroy(options);
  }

  // Held until the browser's release has been dispatched in full. Pixi maps
  // it, and sends its tap, in its own window listener, registered when the
  // app starts and so run before these; the press is let go a task later
  // all the same, whatever the order. A release the page never sees (a
  // right press opens the browser's menu on Linux and macOS, and the menu
  // takes the release) ends with the next press anywhere: a window listener
  // hears it before Pixi's canvas listener does, so that press's own tap is
  // the lane's, or the control holds it afresh.
  private holdPress() {
    this.heldPress?.abort();
    const press = new AbortController();
    this.heldPress = press;
    const letGo = () => {
      press.abort();
      if (this.heldPress === press) this.heldPress = null;
    };
    // The listeners stay until the let-go: a press that comes before its
    // task runs (input can come before a timer) still lets go at once.
    const release = (letGoNow: boolean) => () => {
      if (letGoNow) letGo();
      else setTimeout(letGo, 0);
    };
    const options = { capture: true, signal: press.signal };
    globalThis.addEventListener('pointerup', release(false), options);
    globalThis.addEventListener('pointercancel', release(false), options);
    globalThis.addEventListener('pointerdown', release(true), options);
  }

  // The three texts side by side, centred between the buttons, and scaled
  // down if they are wider than the room there.
  private layOutLabel(n: number, m: number) {
    [this.before.text, this.n.text, this.after.text] = labelParts(this.labelFor, n, m);
    this.n.x = this.before.width;
    this.after.x = this.n.x + this.n.width;
    const width = this.after.x + this.after.width;
    this.labelBox.pivot.x = width / 2;
    this.labelBox.scale.set(width > LABEL_MAX_WIDTH ? LABEL_MAX_WIDTH / width : 1);
  }
}
