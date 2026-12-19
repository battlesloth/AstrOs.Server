import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createI18n } from 'vue-i18n';
import AstrosCopyEventModal from '../AstrosCopyEventModal.vue';
import type { CopyEventModalProps } from '../types';
import type { CopyTarget } from '@/models';
import enUS from '@/locales/enUS.json';

const i18n = createI18n({ legacy: false, locale: 'enUS', messages: { enUS } });

const free = (channelId: string, name: string, locationName = 'body'): CopyTarget => ({
  channelId,
  name,
  locationName,
  conflict: null,
});

const blocked = (
  channelId: string,
  name: string,
  time: number,
  endTime: number | null,
): CopyTarget => ({ channelId, name, locationName: 'dome', conflict: { id: 'x', time, endTime } });

// jsdom has no modal dialogs: showModal only marks it open.
const showModal = vi.fn(function (this: HTMLDialogElement) {
  this.setAttribute('open', '');
});

beforeEach(() => {
  showModal.mockClear();
  HTMLDialogElement.prototype.showModal = showModal;
});

let wrapper: VueWrapper | null = null;

async function mountModal(props: Partial<CopyEventModalProps> = {}) {
  wrapper = mount(AstrosCopyEventModal, {
    props: {
      channelName: 'Pie panel 1',
      time: 12.5,
      endTime: null,
      targets: [
        free('a', 'Pie panel 2'),
        free('b', 'Pie panel 3', ''),
        blocked('c', 'Arm', 10, 15),
      ],
      ...props,
    },
    attachTo: document.body,
    global: { plugins: [i18n] },
  });
  await nextTick();
  return wrapper;
}

const rows = (w: VueWrapper) => w.findAll('[data-testid="copy-event-target"]');
const boxes = (w: VueWrapper) => w.findAll<HTMLInputElement>('input[type="checkbox"]');
const copyButton = (w: VueWrapper) => w.get('[data-testid="copy-event-copy"]');
const reason = (w: VueWrapper) => w.get('[data-testid="copy-event-reason"]').text();

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe('AstrosCopyEventModal', () => {
  it('names the event in its heading, which labels the dialog and takes the focus', async () => {
    const modal = await mountModal();

    const dialog = modal.get('dialog');
    const heading = modal.get('h2');
    expect(heading.text()).toBe('Copy the event at 12.5 s on Pie panel 1');
    expect(dialog.attributes('aria-labelledby')).toBe(heading.attributes('id'));
    expect(document.activeElement).toBe(heading.element);
  });

  // The browser then keeps the focus inside, and Escape works wherever it is.
  it('opens as a modal dialog', async () => {
    const modal = await mountModal();

    expect(showModal).toHaveBeenCalledOnce();
    expect(showModal.mock.contexts[0]).toBe(modal.get('dialog').element);
  });

  it('gives a span’s start and end', async () => {
    const modal = await mountModal({ time: 10, endTime: 15.5, targets: [] });

    expect(modal.get('h2').text()).toBe('Copy the span at 10–15.5 s on Pie panel 1');
  });

  it('lists each channel with its location, in the order given', async () => {
    const modal = await mountModal();

    expect(modal.get('fieldset legend').text()).toBe('Channels to copy to');

    expect(rows(modal).map((r) => r.get('[data-testid="copy-event-channel"]').text())).toEqual([
      'Pie panel 2 (body)',
      'Pie panel 3',
      'Arm (dome)',
    ]);
  });

  it('emits the channels ticked, in list order', async () => {
    const modal = await mountModal();

    await boxes(modal)[1]!.setValue(true);
    await boxes(modal)[0]!.setValue(true);
    await copyButton(modal).trigger('click');

    expect(modal.emitted('copy')).toEqual([[['a', 'b']]]);
  });

  it('has Copy disabled until a channel is ticked, and again once none is', async () => {
    const modal = await mountModal();
    expect(copyButton(modal).attributes('disabled')).toBeDefined();

    await boxes(modal)[0]!.setValue(true);
    expect(copyButton(modal).attributes('disabled')).toBeUndefined();

    await boxes(modal)[0]!.setValue(false);
    expect(copyButton(modal).attributes('disabled')).toBeDefined();
  });

  it('disables a blocked channel and marks it in red, and no other', async () => {
    const modal = await mountModal();

    expect(boxes(modal).map((b) => b.element.disabled)).toEqual([false, false, true]);
    expect(rows(modal).map((r) => r.attributes('data-blocked'))).toEqual([
      undefined,
      undefined,
      'true',
    ]);
    expect(rows(modal).map((r) => r.classes().includes('text-red-700'))).toEqual([
      false,
      false,
      true,
    ]);
    expect(modal.findAll('[data-testid="copy-event-reason"]')).toHaveLength(1);
  });

  it.each([
    ['a point under a span', 12.5, null, 10, 15, 'Overlaps a span, 10–15 s'],
    ['a point on a point', 12.5, null, 12.5, null, 'There’s already an event at 12.5 s'],
    ['a span over a span', 10, 20, 15, 25, 'Overlaps a span, 15–25 s'],
    ['a span over a point', 10, 20, 12.5, null, 'Overlaps an event at 12.5 s'],
  ])('says why: %s', async (_name, time, endTime, atTime, atEnd, text) => {
    const modal = await mountModal({
      time,
      endTime,
      targets: [blocked('c', 'Arm', atTime, atEnd)],
    });

    expect(reason(modal)).toBe(text);
    // part of the checkbox's own name, so the colour isn't the only sign
    const label = modal.get('label');
    expect(label.attributes('for')).toBe(boxes(modal)[0]!.attributes('id'));
    expect(label.text()).toContain(text);
  });

  it('shows times as stored, on the 0.1 s grid', async () => {
    const modal = await mountModal({
      time: 0.1 + 0.2,
      targets: [blocked('c', 'Arm', 0.1 + 0.2, null)],
    });

    expect(modal.get('h2').text()).toContain('at 0.3 s');
    expect(reason(modal)).toBe('There’s already an event at 0.3 s');
  });

  it('says so when the script has no other channel of the type', async () => {
    const modal = await mountModal({ targets: [] });

    expect(modal.get('[data-testid="copy-event-empty"]').text()).toBe(
      'There’s no other channel of this type in the script.',
    );
    expect(boxes(modal)).toHaveLength(0);
    expect(copyButton(modal).attributes('disabled')).toBeDefined();
  });

  it.each([
    ['Cancel', (w: VueWrapper) => w.get('[data-testid="copy-event-cancel"]').trigger('click')],
    // what the browser sends a modal dialog for Escape
    ['Escape', (w: VueWrapper) => w.get('dialog').trigger('cancel')],
  ])('closes on %s, copying nothing', async (_name, act) => {
    const modal = await mountModal();
    await boxes(modal)[0]!.setValue(true);

    await act(modal);

    expect(modal.emitted('close')).toEqual([[]]);
    expect(modal.emitted('copy')).toBeUndefined();
  });
});
