// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// AstrosPixiView can't be mounted here (Pixi, the TDD exception), so its
// wiring of "an event you work on comes to the top" (T-029) is read from the
// source: an add or an edit in the dialog raises the event's box, and a
// script's load path doesn't, so a loaded lane keeps the default order.
const view = readFileSync(
  fileURLToPath(new URL('../../components/scripter/AstrosPixiView.vue', import.meta.url)),
  'utf8',
).replace(/\s+/g, ' ');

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
// a row destroys its children: it must leave every row before one goes.
describe('AstrosPixiView’s ▲▼ control and its rows', () => {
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

  // The pointer's target, walked up: the control keeps its boxes (also where
  // another stretch lies under it), a lane shows its overlap, anything else
  // hides it.
  it('walks up from the pointer’s target: the control, a lane, or neither', () => {
    const walk = view.match(/function trackLayerHover\([^)]*\) \{(.*?)\} \/\/ A wheel zoom/)?.[1];
    if (!walk) throw new Error('no trackLayerHover in AstrosPixiView.vue');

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

  it('tells the control where the lanes show below the header, the rows’ height, and the renderer’s resolution', () => {
    expect(view).toMatch(
      /const layerControlPixi = new PixiLayerControl\(\{ (?:(?!\}\);).)*lanesTop: ADD_CHANNEL_BUTTON_HEIGHT, rowHeight: ROW_HEIGHT, pixelRatio: \(\) => app\.value\?\.renderer\.resolution \?\? 1, \}\);/,
    );
  });

  // The control is an affordance: a throw in it is logged and hides it, and
  // never stops an edit, a drag, Pixi's event dispatch or the ticker.
  it('goes into the control through one guard on every way in that can show it, which logs and hides', () => {
    const guard = view.match(
      /function guardLayerControl\(what: string, run: \(\) => void\) \{(.*?)\} \/\/ /,
    )?.[1];
    if (!guard) throw new Error('no guardLayerControl in AstrosPixiView.vue');
    expect(guard).toMatch(
      /try \{ run\(\); \} catch \(error\) \{ console\.error\(.*\); layerControl\.hide\(\); \}/,
    );

    expect(view).toContain(
      "(channelId) => guardLayerControl('follow a lane', () => layerControl.layersChanged(channelId))",
    );
    expect(view).toContain(
      "onUp: () => guardLayerControl('raise a box', () => layerControl.cycle('up'))",
    );
    expect(view).toContain(
      "onDown: () => guardLayerControl('raise a box', () => layerControl.cycle('down'))",
    );
    expect(view).toMatch(
      /function trackLayerHover\([^)]*\) \{ guardLayerControl\('follow the pointer', \(\) => \{/,
    );
    expect(view).toMatch(
      /function rehoverLayerControl\(.*?guardLayerControl\('follow the wheel', \(\) => \{/,
    );
  });

  it('hides the control before unmounting destroys the rows, then destroys it', () => {
    // to the function after it: its body holds `});` of its own
    const unmount = view.match(/onUnmounted\(\(\) => \{(.*?)\}\); function /)?.[1];
    if (!unmount) throw new Error('no onUnmounted in AstrosPixiView.vue');

    const hide = unmount.indexOf('layerControl.hide();');
    expect(hide).toBeGreaterThan(-1);
    expect(hide).toBeLessThan(unmount.indexOf('layerControlPixi.destroy('));
    expect(hide).toBeLessThan(unmount.indexOf('rowContainer.destroy('));
  });
});
