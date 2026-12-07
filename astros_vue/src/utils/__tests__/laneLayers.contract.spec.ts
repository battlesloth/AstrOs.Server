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

  it('raises in two places only, the dialog’s add and edit, so doAddEvent itself raises nothing', () => {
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
