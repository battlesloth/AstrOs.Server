import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createI18n } from 'vue-i18n';
import AstrosScriptEventMenu from '../AstrosScriptEventMenu.vue';
import enUS from '@/locales/enUS.json';

const i18n = createI18n({ legacy: false, locale: 'enUS', messages: { enUS } });

let wrapper: VueWrapper | null = null;

async function mountMenu(props = { x: 100, y: 200 }) {
  wrapper = mount(AstrosScriptEventMenu, {
    props,
    attachTo: document.body,
    global: { plugins: [i18n] },
  });
  await nextTick();
  return wrapper;
}

// jsdom lays nothing out: give the menu a size.
function menuSize(width: number, height: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width,
    height,
  } as DOMRect);
}

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
});

describe('AstrosScriptEventMenu', () => {
  it('is a named menu with one item, which has the focus', async () => {
    const menu = await mountMenu();

    expect(menu.get('[role="menu"]').attributes('aria-label')).toBe('Event actions');
    const items = menu.findAll('[role="menuitem"]');
    expect(items.map((i) => i.text())).toEqual(['Copy to…']);
    expect(document.activeElement).toBe(items[0]!.element);
  });

  it('emits copy, once, when the item is chosen', async () => {
    const menu = await mountMenu();

    await menu.get('[role="menuitem"]').trigger('click');

    expect(menu.emitted('copy')).toEqual([[]]);
    expect(menu.emitted('close')).toBeUndefined();
  });

  it('opens at the pointer', async () => {
    menuSize(160, 50);
    const menu = await mountMenu({ x: 100, y: 200 });

    expect(menu.get('[role="menu"]').attributes('style')).toContain('left: 100px; top: 200px;');
  });

  it('stays inside the window at its right and bottom edges', async () => {
    menuSize(160, 50);
    const menu = await mountMenu({ x: window.innerWidth - 5, y: window.innerHeight - 5 });

    expect(menu.get('[role="menu"]').attributes('style')).toContain(
      `left: ${window.innerWidth - 160 - 8}px; top: ${window.innerHeight - 50 - 8}px;`,
    );
  });

  it('shows its top left corner in a window smaller than itself', async () => {
    menuSize(window.innerWidth + 100, window.innerHeight + 100);
    const menu = await mountMenu();

    expect(menu.get('[role="menu"]').attributes('style')).toContain('left: 0px; top: 0px;');
  });

  it.each([
    ['Escape', false, () => document.activeElement!.dispatchEvent(key('Escape'))],
    ['Tab', false, () => document.activeElement!.dispatchEvent(key('Tab'))],
    ['a press outside it', true, () => press(document.body)],
    ['the wheel', false, () => window.dispatchEvent(new Event('wheel'))],
    ['a window resize', false, () => window.dispatchEvent(new Event('resize'))],
  ])('closes on %s (by a press: %s)', async (_name, byPress, act) => {
    const menu = await mountMenu();

    act();

    expect(menu.emitted('close')).toEqual([[byPress]]);
  });

  it('closes on a press outside it whose propagation is stopped there', async () => {
    const menu = await mountMenu();
    const outside = document.createElement('div');
    outside.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(outside);

    press(outside);

    expect(menu.emitted('close')).toEqual([[true]]);
    outside.remove();
  });

  it('stays open for a press on itself, and shows no browser menu there', async () => {
    const menu = await mountMenu();
    const item = menu.get('[role="menuitem"]').element;

    press(item);
    const contextMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    item.dispatchEvent(contextMenu);

    expect(menu.emitted('close')).toBeUndefined();
    expect(contextMenu.defaultPrevented).toBe(true);
  });

  // By the calls: an unmounted component's emit does nothing, so a listener
  // left behind wouldn't show in emitted().
  it('leaves no listener behind when it goes', async () => {
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');
    const menu = await mountMenu();
    const types = ['pointerdown', 'wheel', 'resize'];
    const ours = added.mock.calls.filter(([type]) => types.includes(type));
    expect(ours.map(([type]) => type)).toEqual(types);

    menu.unmount();
    wrapper = null;

    for (const [type, listener] of ours) {
      expect(removed).toHaveBeenCalledWith(type, listener, { capture: true });
    }
  });
});

function key(name: string) {
  return new KeyboardEvent('keydown', { key: name, bubbles: true });
}

function press(target: EventTarget) {
  target.dispatchEvent(new Event('pointerdown', { bubbles: true }));
}
