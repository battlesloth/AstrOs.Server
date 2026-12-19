import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { createI18n } from 'vue-i18n';

vi.mock('@/api/apiService', () => ({ default: { post: vi.fn(), get: vi.fn(), put: vi.fn() } }));
const route = vi.hoisted(() => ({ params: { id: 's1' } }));
vi.mock('vue-router', () => ({
  useRoute: () => route,
  onBeforeRouteLeave: vi.fn(),
}));
vi.mock('@/router', () => ({ default: { push: vi.fn() } }));

import apiService from '@/api/apiService';
import enUS from '@/locales/enUS.json';
import { useLocationStore } from '@/stores/location';
import { useScripterStore } from '@/stores/scripter';
import ScripterView from '../ScripterView.vue';

const apiPut = apiService.put as ReturnType<typeof vi.fn>;
const i18n = createI18n({ legacy: false, locale: 'enUS', messages: { enUS } });

// The timeline is Pixi; the view only calls this on it here.
const PixiViewStub = defineComponent({
  name: 'AstrosPixiView',
  setup(_, { expose }) {
    expose({ initializePixi: vi.fn() });
    return () => h('div');
  },
});

const LayoutStub = defineComponent({
  name: 'AstrosLayout',
  setup(_, { slots }) {
    return () => h('div', slots.main?.());
  },
});

let wrapper: VueWrapper | null = null;

// A script just saved, so nothing is unsaved.
async function mountView() {
  const store = useScripterStore();
  vi.spyOn(store, 'loadScripterData').mockImplementation(async () => {
    store.script = {
      id: 's1',
      scriptName: 'Wave',
      description: '',
      lastSaved: new Date('2026-12-01T00:00:00Z'),
      deploymentStatus: {},
      scriptChannels: [],
      durationDS: 0,
      playlistCount: 0,
      needsRepair: false,
    };
    return store.saveScript();
  });
  wrapper = mount(ScripterView, {
    attachTo: document.body,
    global: {
      plugins: [i18n],
      stubs: {
        AstrosLayout: LayoutStub,
        AstrosPixiView: PixiViewStub,
        AstrosScriptTestModal: { template: '<div data-testid="script-test"></div>' },
      },
    },
  });
  await flushPromises();
  return { view: wrapper, store };
}

function asksBeforeUnload(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

const rename = (view: VueWrapper, name: string) =>
  view.get('input[aria-label="Script Name"]').setValue(name);
const button = (view: VueWrapper, name: string) =>
  view.findAll('button').find((b) => b.text() === name)!;
const badge = (view: VueWrapper) => view.find('[data-testid="unsaved-badge"]');

describe('ScripterView — unsaved changes (T-051)', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    route.params.id = 's1';
    apiPut.mockReset();
    apiPut.mockResolvedValue({ message: 'success' });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    vi.restoreAllMocks();
  });

  it('asks before a reload or a closed tab only while something is unsaved', async () => {
    const { view, store } = await mountView();
    expect(asksBeforeUnload()).toBe(false);

    await rename(view, 'Wave twice');
    expect(asksBeforeUnload()).toBe(true);

    await store.saveScript();
    expect(asksBeforeUnload()).toBe(false);
  });

  // Browsers that ignore preventDefault here ask when returnValue is set. A
  // plain Event's own can't show that.
  it('asks through returnValue too', async () => {
    const { view } = await mountView();
    await rename(view, 'Wave twice');
    const event = new Event('beforeunload', { cancelable: true });
    Object.defineProperty(event, 'returnValue', { value: '', writable: true });

    window.dispatchEvent(event);

    expect(event.returnValue).toBe(true);
  });

  it('no longer asks once the page is left, with the changes discarded', async () => {
    const { view, store } = await mountView();
    await rename(view, 'Wave twice');

    view.unmount();

    expect(store.isDirty).toBe(true);
    expect(asksBeforeUnload()).toBe(false);
  });

  it('shows the badge while something is unsaved, until a save or the old name is back', async () => {
    const { view, store } = await mountView();
    expect(badge(view).exists()).toBe(false);

    await rename(view, 'Wave twice');
    expect(badge(view).text()).toBe('Unsaved changes');

    await rename(view, 'Wave');
    expect(badge(view).exists()).toBe(false);

    await rename(view, 'Wave twice');
    await store.saveScript();
    await flushPromises();
    expect(badge(view).exists()).toBe(false);
  });

  it('Save clears the badge, and Test saves and opens the test', async () => {
    const { view, store } = await mountView();
    await view.get('input[aria-label="Description"]').setValue('Both heads');
    expect(store.script).toMatchObject({ scriptName: 'Wave', description: 'Both heads' });
    expect(badge(view).exists()).toBe(true);

    await button(view, 'Save').trigger('click');
    await flushPromises();
    expect(badge(view).exists()).toBe(false);
    expect(view.find('[data-testid="script-test"]').exists()).toBe(false);

    await rename(view, 'Wave twice');
    await button(view, 'Test').trigger('click');
    await flushPromises();
    expect(badge(view).exists()).toBe(false);
    expect(view.find('[data-testid="script-test"]').exists()).toBe(true);
  });

  // On a new script the loading modal closes before its locations arrive.
  it('a new script shows nothing of the one discarded before it', async () => {
    const first = await mountView();
    await rename(first.view, 'Wave twice');
    first.view.unmount();
    route.params.id = '0';
    vi.spyOn(useLocationStore(), 'loadLocationsFromApi').mockReturnValue(
      new Promise(() => undefined),
    );

    const { view } = await mountView();

    expect(badge(view).exists()).toBe(false);
    expect(view.find('input[aria-label="Script Name"]').exists()).toBe(false);
    expect(asksBeforeUnload()).toBe(false);
  });

  // A screen reader hears what is added to a live region, not one that appears.
  it('has the badge’s live region there before the badge', async () => {
    const { view } = await mountView();
    const region = view.get('[role="status"]');
    expect(region.text()).toBe('');

    await rename(view, 'Wave twice');

    expect(region.text()).toBe('Unsaved changes');
    expect(view.get('[role="status"]').element).toBe(region.element);
  });
});
