// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// AstrosPixiView can't be mounted here (Pixi, the TDD exception), so its
// wiring is read from the source. T-029: an add or an edit in the dialog
// raises the event's box, and a script's load path doesn't, so a loaded lane
// keeps the default order. T-030: how the ▲▼ control is fed, guarded, kept
// out of rows that go, and hidden when what it was placed for changes.
//
// Line comments are taken out first (the view has no `//` in a string and no
// block comments), so code commented out doesn't count; then whitespace is
// collapsed.
const view = readFileSync(
  fileURLToPath(new URL('../../components/scripter/AstrosPixiView.vue', import.meta.url)),
  'utf8',
)
  .split('\n')
  .map((line) => line.replace(/\/\/.*$/, ''))
  .join('\n')
  .replace(/\s+/g, ' ');

// The stripping above cuts a line at a `//` in a string (a URL, say), and
// keeps block comments: fail loudly if the view ever has either.
describe('AstrosPixiView’s source, as this file reads it', () => {
  it('has no `//` but line comments, and no block comments', () => {
    const raw = readFileSync(
      fileURLToPath(new URL('../../components/scripter/AstrosPixiView.vue', import.meta.url)),
      'utf8',
    );
    expect(raw).not.toMatch(/:\/\/|\/\*|<!--|['"`][^'"`\n]*\/\//);
  });
});

// The body of a function declaration, up to the next one.
function functionBody(signature: RegExp, name: string): string {
  const match = view.match(new RegExp(`${signature.source} \\{(.*?)\\} function `));
  if (!match) throw new Error(`no ${name} in AstrosPixiView.vue`);
  return match[1]!;
}

// The body of an exposed arrow function, `const name = (…) => { … };`.
function body(name: string): string {
  const match = view.match(new RegExp(`const ${name} = \\([^)]*\\) => \\{(.*?)\\};`));
  if (!match) throw new Error(`no ${name} in AstrosPixiView.vue`);
  return match[1]!;
}

describe('AstrosPixiView’s layer raises', () => {
  it('adds a loaded channel’s events with doAddEvent, not addEvent, and raises none', () => {
    const addChannel = body('addChannel');

    expect(addChannel).toContain('doAddEvent(event, channel.channelType)');
    expect(addChannel).not.toMatch(/\baddEvent\(/);
    expect(addChannel).not.toContain('raiseEventBox');
  });

  // The ▲▼ control (T-030) raises too, through the raiseEventBox it is
  // handed, which is no call here.
  it('calls raiseEventBox in two places only, the dialog’s add and edit, so doAddEvent itself raises nothing', () => {
    expect(view.match(/\braiseEventBox\(/g)).toHaveLength(2);
  });

  it('raises an event added in the dialog, after adding its box', () => {
    expect(body('addEvent')).toMatch(
      /doAddEvent\(event, scriptChannelType\);.*raiseEventBox\(event\.scriptChannel, event\.id\);/,
    );
  });

  it('raises an event edited in the dialog, after rebuilding its box', () => {
    expect(body('updateEvent')).toMatch(
      /rebuildEventBox\(chlId, eventId\);.*raiseEventBox\(chlId, eventId\);/,
    );
  });
});

// The ▲▼ control (T-030) lives in a lane's row while it shows, and destroying
// a row destroys its children: it must leave every row before one goes. The
// rest of this block pins how the view feeds it, guards it, and hides it
// when what it was placed for changes.
describe('AstrosPixiView’s ▲▼ control', () => {
  it('hides the control before removing a channel destroys its row', () => {
    const remove = view.match(/function doRemoveChannel\([^)]*\) \{(.*?)\} function /)?.[1];
    if (!remove) throw new Error('no doRemoveChannel in AstrosPixiView.vue');

    const hide = remove.indexOf('layerControl.hide();');
    expect(hide).toBeGreaterThan(-1);
    expect(hide).toBeLessThan(remove.indexOf('removeAllEventBoxesForChannel(chId);'));
    expect(hide).toBeLessThan(remove.indexOf('rowContainer.destroy('));
  });

  // Pixi sends a release's tap to the nearest container holding both ends,
  // so a press on the control let go on its lane taps the row.
  it('adds no event for a row’s tap from a press that began on the control', () => {
    expect(view).not.toContain('onClick: emitAddEvent');
    expect(view).toMatch(
      /onClick: \(channelId, time\) => \{ if \(!layerControlPixi\.ownsPress\) emitAddEvent\(channelId, time\); \}/,
    );
  });

  it('feeds every pointer move to the walk, with the element under the pointer', () => {
    expect(view).toMatch(
      /stage\.on\('pointermove', \(event\) => \{(?:(?!\}\); ).)*trackLayerHover\( event\.nativeEvent\?\.target \?\? null, event\.target instanceof Container \? event\.target : null, event\.global, \); \}\);/,
    );
  });

  // Pixi hit-tests moves anywhere on the page, and the rows run past the
  // canvas's edges; then the pointer's target, walked up: the control keeps
  // its boxes (also where another group lies under it) unless a drag or a
  // pan is in progress, a lane shows its overlap, anything else hides it.
  it('hides off the canvas, then walks up from the pointer’s target: the control, a lane, or neither', () => {
    const walk = view.match(
      /function trackLayerHover\(over: EventTarget \| null, target: Container \| null, global: PointData\) \{(.*?)\} let rehoverPending/,
    )?.[1];
    if (!walk) throw new Error('no trackLayerHover in AstrosPixiView.vue');

    expect(walk).toMatch(
      /^ guardLayerControl\('follow the pointer', \(\) => \{ if \(!app\.value \|\| over !== app\.value\.canvas\) \{ layerControl\.hide\(\); return; \} for /,
    );
    expect(walk).toContain(
      'if (node instanceof PixiLayerControl) { layerControl.pointerOverControl(); return; }',
    );
    expect(walk).toContain(
      'if (node instanceof PixiChannelEventRow) { layerControl.pointerOverLane(node.channelId, node.toLocal(global).x); return; }',
    );
    expect(walk).toMatch(/\} layerControl\.hide\(\); \}\); $/);
  });

  it('hides the control when the pointer leaves its lane’s row', () => {
    expect(view).toContain(
      "eventRow.on('pointerleave', () => layerControl.pointerLeftLane(channelId));",
    );
  });

  it('hides the control, and drops a waiting re-hover, when the pointer leaves the canvas’s box', () => {
    expect(view).toContain(
      "layerControlElement = pixiContainer.value; layerControlElement.addEventListener('pointerleave', layerPointerLeftCanvas);",
    );
    expect(view).toMatch(
      /function layerPointerLeftCanvas\(\) \{ rehoverPending = false; layerControl\.hide\(\); \}/,
    );
  });

  // One control for each stripe, over every box on it (Jeff, 2026-12-08). A
  // group has a stretch's fields; its brand makes handing the control the
  // stretches a type error, which the build sees and a test run doesn't.
  it('hands the control each lane’s groups, not its stretches', () => {
    expect(view).toMatch(/const layerControl = useLayerControl\(\{ (?:(?!\}\);).)*\blaneGroups, /);
    expect(view).not.toContain('laneStretches');
  });

  // A missing app once gave a range of negative width, and a control placed
  // at the scroll position with nothing logged.
  it('throws for the visible lanes when there is no app, so the guard logs and hides', () => {
    expect(view).toContain(
      "visibleLaneRange: () => { if (!app.value) throw new Error('No canvas for the ▲▼ control to place itself in');",
    );
  });

  it('counts a box drag, a timeline pan and either scrollbar’s thumb drag as busy', () => {
    expect(view).toContain(
      'isBusy: () => isDraggingTimeline.value || isDraggingEventBox() || !!horizontalScrollBar.value?.isDragging() || !!verticalScrollBar.value?.isDragging(),',
    );
  });

  it('tells the control where the lanes show below the header, the rows’ height, and the renderer’s resolution', () => {
    expect(view).toMatch(
      /const layerControlPixi = new PixiLayerControl\(\{ (?:(?!\}\);).)*lanesTop: ADD_CHANNEL_BUTTON_HEIGHT, rowHeight: ROW_HEIGHT, pixelRatio: \(\) => app\.value\?\.renderer\?\.resolution \?\? 1, \}\);/,
    );
  });

  it('throws for a channel with no row, so the guard hides rather than count a control nobody sees', () => {
    expect(view).toContain(
      'if (!row) throw new Error(`No row for channel ${channelId}`); layerControlPixi.showIn(row, left, n, m);',
    );
  });

  // A resize can clamp the scroll, moving the rows under a shown control, and
  // changes the visible lanes it was placed in; the next move over an
  // overlap places it again.
  it('hides the control on a resize', () => {
    expect(functionBody(/function handleResize\(\)/, 'handleResize')).toContain(
      'layerControl.hide();',
    );
  });

  // A zoom changes the row px the control remembered its x in. Past the
  // bounds checks, so a wheel at a zoom limit leaves it as it is.
  it('hides the control on a zoom, once the zoom is sure to happen', () => {
    const zoom = functionBody(/function zoom\(direction: 'in' \| 'out'\)/, 'zoom');
    const hide = zoom.indexOf('layerControl.hide();');

    expect(hide).toBeGreaterThan(
      zoom.indexOf("if (direction === 'in' && zoomLevel.value <= 0) return;"),
    );
    expect(hide).toBeLessThan(zoom.indexOf('zoomLevel.value = direction'));
  });

  // After a wheel that moved the lanes, once they are drawn where they went
  // (UTILITY, after the app's render), at Pixi's latest pointer.
  it('places the control again after a wheel that moved the lanes, from Pixi’s latest pointer, after the render', () => {
    expect(view).toContain('if (zoomLevel.value !== fromZoom) rehoverLayerControl();');
    expect(view).toContain('if (currentWorldY.value !== fromWorldY) rehoverLayerControl();');

    const rehover = view.match(
      /function rehoverLayerControl\(\) \{(.*?)\} let layerControlElement/,
    )?.[1];
    if (!rehover) throw new Error('no rehoverLayerControl in AstrosPixiView.vue');
    // One callback per render, however many wheel steps come first; it runs
    // once, and not after the pointer left the canvas's box.
    expect(rehover).toMatch(
      /^ if \(!app\.value\) return; layerControl\.hide\(\); if \(rehoverPending\) return; rehoverPending = true; app\.value\.ticker\.addOnce\( \(\) => \{ if \(!rehoverPending \|\| !app\.value\) return; rehoverPending = false;/,
    );
    expect(rehover).toMatch(
      /guardLayerControl\('follow the wheel', \(\) => \{ const \{ events \} = pixiApp\.renderer; const \{ pointer \} = events; trackLayerHover\( pointer\.nativeEvent\?\.target \?\? null, events\.rootBoundary\.hitTest\(pointer\.global\.x, pointer\.global\.y\), pointer\.global, \); \}\);/,
    );
    expect(rehover).toMatch(/undefined, UPDATE_PRIORITY\.UTILITY, \);/);
  });

  // The control is an affordance: a throw in it is logged (once per failure)
  // and hides it, and never stops an edit, a drag, Pixi's event dispatch or
  // the ticker.
  it('goes into the control through one guard on every way in that can show it, which logs and hides', () => {
    const guard = view.match(
      /function guardLayerControl\(what: string, run: \(\) => void\) \{(.*?)\} function trackLayerHover\(/,
    )?.[1];
    if (!guard) throw new Error('no guardLayerControl in AstrosPixiView.vue');
    expect(guard).toMatch(
      /try \{ run\(\); \} catch \(error\) \{ const failure = `\$\{what\}: \$\{error instanceof Error \? error\.message : String\(error\)\}`; if \(!loggedLayerControlFailures\.has\(failure\)\) \{ loggedLayerControlFailures\.add\(failure\); console\.error\(.*\); \} layerControl\.hide\(\); \}/,
    );

    expect(view).toContain(
      '(channelId) => guardLayerControl(`follow lane ${channelId}`, () => layerControl.layersChanged(channelId))',
    );
    expect(view).toContain(
      "onUp: () => guardLayerControl('raise a box with ▲', () => layerControl.cycle('up'))",
    );
    expect(view).toContain(
      "onDown: () => guardLayerControl('raise a box with ▼', () => layerControl.cycle('down'))",
    );
    expect(view).toMatch(
      /function trackLayerHover\([^)]*\) \{ guardLayerControl\('follow the pointer', \(\) => \{/,
    );
    expect(view).toMatch(
      /function rehoverLayerControl\(\) \{(?:(?!function ).)*guardLayerControl\('follow the wheel', \(\) => \{/,
    );
  });

  it('hides the control before unmounting destroys the rows, then destroys it, and takes the canvas listener away', () => {
    // to the function after it: its body holds `});` of its own
    const unmount = view.match(/onUnmounted\(\(\) => \{(.*?)\}\); function /)?.[1];
    if (!unmount) throw new Error('no onUnmounted in AstrosPixiView.vue');

    const hide = unmount.indexOf('layerControl.hide();');
    expect(hide).toBeGreaterThan(-1);
    expect(hide).toBeLessThan(unmount.indexOf('layerControlPixi.destroy('));
    expect(hide).toBeLessThan(unmount.indexOf('rowContainer.destroy('));
    expect(unmount).toContain(
      "layerControlElement?.removeEventListener('pointerleave', layerPointerLeftCanvas);",
    );
  });
});
