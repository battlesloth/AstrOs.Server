import 'pixi.js/events';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  CanvasTextMetrics,
  Container,
  EventBoundary,
  FederatedPointerEvent,
  Graphics,
  Rectangle,
  Text,
  updateRenderGroupTransforms,
} from 'pixi.js';
import { createI18n } from 'vue-i18n';
import enUS from '@/locales/enUS.json';
import { PixiLayerControl } from '@/pixiComponents/pixiLayerControl';

// The ▲▼ control (T-030), the real class under jsdom. Measuring text needs a
// canvas, which jsdom lacks, so every character measures 6 px wide here.
beforeEach(() => {
  vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
    (text: string) => ({ width: 6 * text.length, height: 13 }) as unknown as CanvasTextMetrics,
  );
});

const AMBER = 0xf59e0b;
const WHITE = 0xffffff;

function makeControl(overrides: Partial<ConstructorParameters<typeof PixiLayerControl>[0]> = {}) {
  return new PixiLayerControl({
    onUp: vi.fn(),
    onDown: vi.fn(),
    label: (n, m) => `${n} of ${m}`,
    lanesTop: 0,
    rowHeight: 96,
    pixelRatio: () => 1,
    ...overrides,
  });
}

function part(control: PixiLayerControl, label: string): Container {
  const found = control.getChildByLabel(label, true);
  if (!found) throw new Error(`no ${label} in the control`);
  return found;
}

// The label's three texts, before n, n and after n, as drawn.
function labelTexts(control: PixiLayerControl): [string, string, string] {
  return (['label-before', 'label-n', 'label-after'] as const).map(
    (label) => (part(control, label) as Text).text,
  ) as [string, string, string];
}

// The label's drawn extent in the control: [left, right].
function labelExtent(control: PixiLayerControl): [number, number] {
  const label = part(control, 'label');
  const b = label.getBounds();
  const origin = control.getGlobalPosition();
  return [b.minX - origin.x, b.maxX - origin.x];
}

describe('PixiLayerControl', () => {
  // Presses go through a real EventBoundary, as Pixi sends them, with the hit
  // test stubbed to the part under the pointer. Pixi sends a release's tap
  // to the nearest container holding both the press and the release, so a
  // press on the control released elsewhere taps that container: the row,
  // when both ends are in it.
  describe('a press', () => {
    // Each scene's control, destroyed after the test so a press it still
    // holds takes its window listeners with it.
    const controls: PixiLayerControl[] = [];
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      for (const control of controls.splice(0)) control.destroy({ children: true });
      vi.useRealTimers();
    });

    function scene() {
      const stage = new Container({ label: 'stage' });
      // the scrollable lanes: a middle press there pans the timeline
      const lanes = new Container({ label: 'lanes' });
      const row = new Container({ label: 'row' });
      const box = new Container({ label: 'box' });
      const otherRow = new Container({ label: 'other row' });
      for (const node of [stage, lanes, row, box, otherRow]) node.eventMode = 'static';
      stage.addChild(lanes);
      lanes.addChild(row, otherRow);
      row.addChild(box);

      const onUp = vi.fn();
      const onDown = vi.fn();
      const control = makeControl({ onUp, onDown });
      controls.push(control);
      control.showIn(row, 0, 2, 2);

      // What the containers under the control hear, and whether the control
      // held the press when a tap came.
      const heard: string[] = [];
      for (const node of [lanes, row, box, otherRow]) {
        node.on('pointerdown', (e: FederatedPointerEvent) =>
          heard.push(`${node.label} down ${e.button}`),
        );
        node.on('pointertap', (e: FederatedPointerEvent) =>
          heard.push(`${node.label} tap ${e.button}${control.ownsPress ? ', the control’s' : ''}`),
        );
      }

      const boundary = new EventBoundary(stage);
      let under: Container = stage;
      boundary.hitTest = () => under;
      // A release off the canvas (at null) is mapped with no hit test.
      const pointer = (type: string, at: Container | null, button: number, ctrlKey = false) => {
        under = at ?? stage;
        const e = new FederatedPointerEvent(boundary);
        e.type = type;
        e.pointerId = 1;
        e.pointerType = 'mouse';
        e.button = button;
        e.ctrlKey = ctrlKey;
        e.global.set(10, 10);
        boundary.mapEvent(e);
      };
      // The browser's pointerdown reaches window listeners before Pixi's
      // canvas listener maps it here.
      const press = (at: Container, button = 0, ctrlKey = false) => {
        globalThis.dispatchEvent(new Event('pointerdown'));
        pointer('pointerdown', at, button, ctrlKey);
      };
      // The browser's pointerup reaches window listeners before Pixi maps
      // it here: the worst order for the control.
      const release = (at: Container | null, button = 0, ctrlKey = false) => {
        globalThis.dispatchEvent(new Event('pointerup'));
        pointer(at ? 'pointerup' : 'pointerupoutside', at, button, ctrlKey);
      };
      return { control, row, box, otherRow, heard, onUp, onDown, pointer, press, release };
    }

    describe.each(['background', 'up', 'down'])('on the %s', (label) => {
      it.each([0, 1, 2])('reaches nothing under the control, button %i', (button) => {
        const s = scene();
        const target = part(s.control, label);

        s.press(target, button);
        s.release(target, button);

        expect(s.heard).toEqual([]);
      });
    });

    it.each([
      ['up', 'down'],
      ['down', 'up'],
      ['up', 'background'],
      ['background', 'down'],
    ])('released on another part of the control (%s → %s): nothing happens', (from, to) => {
      const s = scene();

      s.press(part(s.control, from));
      s.release(part(s.control, to));

      expect(s.heard).toEqual([]);
      expect([s.onUp.mock.calls.length, s.onDown.mock.calls.length]).toEqual([0, 0]);
    });

    it('calls onUp on a left tap on ▲, and onDown on a left tap on ▼', () => {
      const s = scene();

      s.press(part(s.control, 'up'));
      s.release(part(s.control, 'up'));
      expect([s.onUp.mock.calls.length, s.onDown.mock.calls.length]).toEqual([1, 0]);

      s.press(part(s.control, 'down'));
      s.release(part(s.control, 'down'));
      expect([s.onUp.mock.calls.length, s.onDown.mock.calls.length]).toEqual([1, 1]);
    });

    it('calls neither on a middle, right or Ctrl tap on ▲ or ▼, or a tap on the background', () => {
      const s = scene();

      for (const label of ['up', 'down']) {
        for (const button of [1, 2]) {
          s.press(part(s.control, label), button);
          s.release(part(s.control, label), button);
        }
        s.press(part(s.control, label), 0, true);
        s.release(part(s.control, label), 0, true);
      }
      s.press(part(s.control, 'background'));
      s.release(part(s.control, 'background'));

      expect(s.onUp).not.toHaveBeenCalled();
      expect(s.onDown).not.toHaveBeenCalled();
    });

    it.each([
      ['on the lane below it', 'row'],
      ['on a box in its row', 'box'],
    ] as const)(
      'released %s: the row’s tap comes while the control holds the press',
      (_where, at) => {
        const s = scene();

        s.press(part(s.control, 'up'));
        s.release(s[at]);

        expect(s.heard).toEqual(['row tap 0, the control’s', 'lanes tap 0, the control’s']);
        expect(s.onUp).not.toHaveBeenCalled();
      },
    );

    it('released on its row after the control hid: the row’s tap still comes while it holds the press', () => {
      const s = scene();

      s.press(part(s.control, 'up'));
      s.control.hide();
      s.release(s.row);

      expect(s.heard).toEqual(['row tap 0, the control’s', 'lanes tap 0, the control’s']);
    });

    it('holds no press before one, or for a press on the lane', () => {
      const s = scene();
      expect(s.control.ownsPress).toBe(false);

      s.press(s.row);

      expect(s.control.ownsPress).toBe(false);
    });

    it.each([
      ['on the control', (s: ReturnType<typeof scene>) => s.release(part(s.control, 'up'))],
      ['on its row', (s: ReturnType<typeof scene>) => s.release(s.row)],
      ['in another row', (s: ReturnType<typeof scene>) => s.release(s.otherRow)],
      ['off the canvas', (s: ReturnType<typeof scene>) => s.release(null)],
      [
        'in another row, after the control hid',
        (s: ReturnType<typeof scene>) => {
          s.control.hide();
          s.release(s.otherRow);
        },
      ],
    ])('lets go of the press once a release %s is dispatched', (_where, letGo) => {
      const s = scene();
      s.press(part(s.control, 'up'));
      expect(s.control.ownsPress).toBe(true);

      letGo(s);
      vi.runAllTimers();
      expect(s.control.ownsPress).toBe(false);
      s.heard.length = 0;
      s.press(s.row);
      s.release(s.row);

      expect(s.control.ownsPress).toBe(false);
      expect(s.heard).toEqual(['row down 0', 'lanes down 0', 'row tap 0', 'lanes tap 0']);
    });

    // Each press adds window listeners; letting go must take them away, or
    // every press would leave its listeners on window for the session.
    it.each([
      ['its release', (s: ReturnType<typeof scene>) => s.release(part(s.control, 'up'))],
      [
        'the browser cancelling it',
        () => {
          globalThis.dispatchEvent(new Event('pointercancel'));
        },
      ],
      ['the next press anywhere', (s: ReturnType<typeof scene>) => s.press(s.box)],
      ['destroy', (s: ReturnType<typeof scene>) => s.control.destroy({ children: true })],
    ])('takes the press’s window listeners away when it lets go on %s', (_, letGo) => {
      const s = scene();
      const add = vi.spyOn(globalThis, 'addEventListener');

      s.press(part(s.control, 'up'));
      const signals = add.mock.calls.map(
        ([, , options]) => (options as AddEventListenerOptions).signal!,
      );
      add.mockRestore();
      expect(signals).toHaveLength(3);
      expect(signals.every((signal) => !signal.aborted)).toBe(true);

      letGo(s);
      vi.runAllTimers();

      expect(signals.every((signal) => signal.aborted)).toBe(true);
    });

    // The page can miss a release: the window loses focus mid-press, say.
    it('lets go of a press whose release the page never sees at the next press anywhere', () => {
      const s = scene();
      s.press(part(s.control, 'up'), 2);
      expect(s.control.ownsPress).toBe(true);

      s.press(s.row);
      s.release(s.row);

      expect(s.heard).toEqual(['row down 0', 'lanes down 0', 'row tap 0', 'lanes tap 0']);
    });

    it('lets go of a press the browser cancels', () => {
      const s = scene();
      s.press(part(s.control, 'up'));

      globalThis.dispatchEvent(new Event('pointercancel'));
      vi.runAllTimers();

      expect(s.control.ownsPress).toBe(false);
    });

    it('a second press on it holds the press until its own release', () => {
      const s = scene();
      s.press(part(s.control, 'up'));
      s.release(part(s.control, 'up'));

      s.press(part(s.control, 'down'));
      vi.runAllTimers();

      expect(s.control.ownsPress).toBe(true);
    });

    it('lets go of a press, and takes its window listeners away, when it is destroyed', () => {
      const s = scene();
      s.press(part(s.control, 'up'));
      const abort = vi.spyOn(AbortController.prototype, 'abort');

      s.control.destroy({ children: true });

      expect(s.control.ownsPress).toBe(false);
      expect(abort).toHaveBeenCalledTimes(1);
    });

    // Input can come before a timer under load: a click on the lane while
    // the let-go's task still waits.
    it('a click on the lane before a release’s let-go has run is the lane’s', () => {
      const s = scene();
      s.press(part(s.control, 'up'));
      s.release(part(s.control, 'up'));

      s.press(s.row);
      s.release(s.row);

      expect(s.heard).toEqual(['row down 0', 'lanes down 0', 'row tap 0', 'lanes tap 0']);
    });

    // As a browser dispatches them: Pixi maps pointerdown in a capture
    // listener on the canvas and pointerup in one on window, both added when
    // the app starts. The control's window listeners are added during the
    // press's own dispatch, which then bubbles up to window.
    it('holds a press on ▲ let go on the lane, with the DOM events dispatched as a browser does', () => {
      const s = scene();
      const canvas = document.createElement('canvas');
      document.body.appendChild(canvas);
      let at: Container = part(s.control, 'up');
      const mapDown = () => s.pointer('pointerdown', at, 0);
      const mapUp = () => s.pointer('pointerup', at, 0);
      canvas.addEventListener('pointerdown', mapDown, true);
      globalThis.addEventListener('pointerup', mapUp, true);
      try {
        canvas.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        expect(s.control.ownsPress).toBe(true);

        at = s.row;
        canvas.dispatchEvent(new Event('pointerup', { bubbles: true }));

        expect(s.heard).toEqual(['row tap 0, the control’s', 'lanes tap 0, the control’s']);
      } finally {
        canvas.removeEventListener('pointerdown', mapDown, true);
        globalThis.removeEventListener('pointerup', mapUp, true);
        canvas.remove();
      }
    });
  });

  it.each(['background', 'up', 'down'])('takes the pointer on the %s', (label) => {
    expect(part(makeControl(), label).eventMode).toBe('static');
  });

  // What a press at a place lands on: Pixi's own hit test, with the
  // transforms worked out as a render would.
  describe('what the pointer lands on', () => {
    function landsOn(controlX: number, controlY: number): string | undefined {
      const stage = new Container({ label: 'stage', isRenderGroup: true });
      stage.eventMode = 'static';
      const row = new Container({ label: 'row', x: 100, y: 50 });
      row.eventMode = 'static';
      row.hitArea = new Rectangle(0, 0, 1000, 96);
      stage.addChild(row);
      const control = makeControl();
      control.showIn(row, 200, 2, 2);
      updateRenderGroupTransforms(stage.renderGroup, true);
      const hit = new EventBoundary(stage).hitTest(100 + 200 + controlX, 50 + 2 + controlY);
      control.destroy({ children: true });
      return hit?.label;
    }

    // ▲ spans x 4–26 and ▼ 70–92 of the control's 96; between them, the label.
    it.each([
      [4.5, 'up'],
      [25.5, 'up'],
      [3.5, 'background'],
      [26.5, 'background'],
      [48, 'background'],
      [69.5, 'background'],
      [70.5, 'down'],
      [91.5, 'down'],
      [92.5, 'background'],
      [96.5, 'row'],
    ])('at x %d across the control, half way down, on the %s', (x, label) => {
      expect(landsOn(x, 10)).toBe(label);
    });

    it.each([
      ['▲', 15, 0.5, 'up'],
      ['▲', 15, 19.5, 'up'],
      ['▲', 15, -0.5, 'row'],
      ['▲', 15, 20.5, 'row'],
      ['▼', 81, 0.5, 'down'],
      ['▼', 81, 19.5, 'down'],
      ['▼', 81, -0.5, 'row'],
      ['▼', 81, 20.5, 'row'],
    ])('at y %d down %s, on the %s', (_, x, y, label) => {
      expect(landsOn(x, y)).toBe(label);
    });
  });

  describe('showIn and hide', () => {
    it('refuses to show once destroyed, and stays out of the row', () => {
      const row = new Container();
      const control = makeControl();
      control.destroy({ children: true });

      expect(() => control.showIn(row, 0, 2, 2)).toThrow(/destroyed/);
      expect(row.children).not.toContain(control);
    });

    it('goes in the row as its last child, at x and 2 px down', () => {
      const row = new Container();
      row.addChild(new Graphics(), new Container());
      const control = makeControl();

      control.showIn(row, 453, 2, 2);

      expect(row.children[row.children.length - 1]).toBe(control);
      expect([control.x, control.y]).toEqual([453, 2]);
    });

    it('moves to the end of a row it is already in', () => {
      const row = new Container();
      const control = makeControl();
      control.showIn(row, 0, 2, 2);
      row.addChild(new Container());

      control.showIn(row, 10, 2, 2);

      expect(row.children[row.children.length - 1]).toBe(control);
      expect(row.children.filter((child) => child === control)).toHaveLength(1);
    });

    it('moves from one row to another', () => {
      const rowA = new Container();
      const rowB = new Container();
      const control = makeControl();
      control.showIn(rowA, 0, 2, 2);

      control.showIn(rowB, 0, 2, 2);

      expect(rowA.children).not.toContain(control);
      expect(control.parent).toBe(rowB);
    });

    it('leaves its row on hide', () => {
      const row = new Container();
      const control = makeControl();
      control.showIn(row, 0, 2, 2);
      expect(control.parent).toBe(row);

      control.hide();

      expect(control.parent).toBeNull();
      expect(row.children).not.toContain(control);
    });

    it('is still whole after a row it was hidden from is destroyed, and shows in another', () => {
      const rowA = new Container();
      const rowB = new Container();
      const control = makeControl();
      control.showIn(rowA, 0, 2, 2);
      control.hide();

      rowA.destroy({ children: true });
      control.showIn(rowB, 20, 1, 3);

      expect(control.destroyed).toBe(false);
      expect(control.parent).toBe(rowB);
      expect(labelTexts(control)).toEqual(['', '1', ' of 3']);
    });
  });

  // The lanes as the view has them: a container scrolled by (x, y), with
  // rows 96 px tall stacked in it, and the timeline header over the canvas
  // above lanesTop.
  describe('where it lands', () => {
    function lanes(scrollX: number, scrollY: number) {
      const content = new Container({ x: 256 - scrollX, y: 65 - scrollY });
      const rows = [0, 1, 2].map((i) => new Container({ y: i * 96 }));
      content.addChild(...rows);
      return rows;
    }
    function globalTopLeft(control: PixiLayerControl): [number, number] {
      const g = control.getGlobalPosition();
      return [g.x, g.y];
    }

    it.each([
      ['its row’s top shows, well below the header', -200, 2],
      ['its row’s top is just at the header', 0, 2],
      ['its row’s top 34 px are under the header', 34, 36],
      ['all but the 24 px the control needs is under the header', 72, 74],
      ['less of its row shows than it needs: at the row’s bottom, no lower', 90, 74],
    ])('stays in view below the timeline header: %s', (_name, hidden, y) => {
      // Row 1's top is under the header by `hidden` px when scrolled 96 + hidden.
      const [, row] = lanes(0, 96 + hidden);
      const control = makeControl({ lanesTop: 65 });

      control.showIn(row!, 100, 2, 2);

      expect(control.y).toBe(y);
    });

    it('lands its top just below the header when lowered', () => {
      const [, row] = lanes(0, 96 + 34);
      const control = makeControl({ lanesTop: 65 });

      control.showIn(row!, 100, 2, 2);

      expect(globalTopLeft(control)).toEqual([356, 67]);
    });

    it('lands on whole pixels where the lanes are scrolled between pixels', () => {
      const [row] = lanes(0.7, 0.4);
      const control = makeControl();

      control.showIn(row!, 10.25, 2, 2);

      // Asked for 255.3 + 10.25 = 265.55 across and 64.6 + 2 = 66.6 down.
      const [x, y] = globalTopLeft(control);
      expect(x).toBeCloseTo(266, 9);
      expect(y).toBeCloseTo(67, 9);
    });

    it('lands on whole device pixels on a screen with two to a canvas pixel', () => {
      const [, row] = lanes(0.7, 96 - 20.4);
      const control = makeControl({ pixelRatio: () => 2 });

      control.showIn(row!, 10.25, 2, 2);

      // Across 265.55 → 531.1 device px → 531. Down: row 1's top is at
      // 65 − 75.6 + 96 = 85.4, so 87.4 → 174.8 device px → 175.
      const [x, y] = globalTopLeft(control);
      expect(x).toBeCloseTo(265.5, 9);
      expect(y).toBeCloseTo(87.5, 9);
    });

    it('draws its border inside its edge, and its texts on device pixels', () => {
      const control = makeControl();
      control.showIn(new Container(), 0, 2, 2);

      const background = part(control, 'background') as Graphics;
      const stroke = background.context.instructions.find((i) => i.action === 'stroke');
      expect(stroke?.data.style.alignment).toBe(1);
      for (const label of ['label-before', 'label-n', 'label-after']) {
        expect((part(control, label) as Text).roundPixels).toBe(true);
      }
    });
  });

  describe('the label', () => {
    it('draws n on its own in amber, and the rest around it in white', () => {
      const control = makeControl();

      control.showIn(new Container(), 0, 2, 3);

      expect(labelTexts(control)).toEqual(['', '2', ' of 3']);
      expect((part(control, 'label-n') as Text).style.fill).toBe(AMBER);
      expect(
        (['label-before', 'label-after'] as const).map(
          (label) => (part(control, label) as Text).style.fill,
        ),
      ).toEqual([WHITE, WHITE]);
    });

    it('finds n wherever the translation puts it, even where m’s digits hold n', () => {
      const control = makeControl({ label: (n, m) => `${m} 中第 ${n}` });

      control.showIn(new Container(), 0, 2, 12);

      expect(labelTexts(control)).toEqual(['12 中第 ', '2', '']);
    });

    it('draws n again where the translation repeats it, after the amber one', () => {
      const control = makeControl({ label: (n, m) => `${n}/${m} (#${n})` });
      control.showIn(new Container(), 0, 2, 3);

      expect(labelTexts(control)).toEqual(['', '2', '/3 (#2)']);
    });

    it('draws a label that leaves n out whole, in white', () => {
      const control = makeControl({ label: (_n, m) => `stack of ${m}` });

      control.showIn(new Container(), 0, 2, 3);

      expect(labelTexts(control)).toEqual(['stack of 3', '', '']);
      expect((part(control, 'label-before') as Text).style.fill).toBe(WHITE);
    });

    it('takes its text from scripter_view.layer_position in enUS', () => {
      const { t } = createI18n({
        legacy: false,
        locale: 'enUS',
        fallbackLocale: 'enUS',
        messages: { enUS },
      }).global;
      const control = makeControl({
        label: (n, m) => t('scripter_view.layer_position', { n, m }),
      });

      control.showIn(new Container(), 0, 2, 2);

      expect(labelTexts(control).join('')).toBe('2 of 2');
      expect(labelTexts(control)[1]).toBe('2');
    });

    it('lays the three texts out side by side, centred in the control', () => {
      const control = makeControl();
      control.showIn(new Container(), 0, 2, 2);

      // '' + '2' + ' of 2': 0 + 6 + 30 px
      expect([part(control, 'label-n').x, part(control, 'label-after').x]).toEqual([0, 6]);
      const [left, right] = labelExtent(control);
      expect([left, right]).toEqual([control.controlWidth / 2 - 18, control.controlWidth / 2 + 18]);
    });

    it('keeps a long label between the buttons, scaled down to fit', () => {
      const control = makeControl();
      control.showIn(new Container(), 0, 120, 120);

      const [left, right] = labelExtent(control);
      const upRight = part(control, 'up').x + 22;
      const downLeft = part(control, 'down').x;

      expect(left).toBeGreaterThanOrEqual(upRight);
      expect(right).toBeLessThanOrEqual(downLeft);
      expect(right - left).toBeGreaterThan(0);
    });

    it('lays a short label out again at full size after a long one', () => {
      const control = makeControl();
      control.showIn(new Container(), 0, 120, 120);

      control.showIn(new Container(), 0, 2, 2);

      const [left, right] = labelExtent(control);
      expect(right - left).toBe(36);
    });
  });
});
