import { describe, it, expect, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import enUS from '@/locales/enUS.json';
import AstrosFirmwareControllerRow from '../AstrosFirmwareControllerRow.vue';
import type { FirmwareControllerView } from '@/types/firmware';

function createTestI18n() {
  return createI18n({
    legacy: false,
    locale: 'enUS',
    fallbackLocale: 'enUS',
    messages: { enUS },
  });
}

function mountRow(props: Record<string, unknown>) {
  return mount(AstrosFirmwareControllerRow, {
    props: props as never,
    global: { plugins: [createTestI18n()] },
  });
}

const upgradeController: FirmwareControllerView = {
  id: 'body',
  label: 'Body',
  glyph: 'B',
  isMaster: true,
  current: 'v1.3.0',
  status: 'up',
};

const downgradeController: FirmwareControllerView = {
  id: 'core',
  label: 'Core',
  glyph: 'C',
  isMaster: false,
  current: 'v1.4.0',
  status: 'up',
};

const offlineController: FirmwareControllerView = {
  id: 'dome',
  label: 'Dome',
  glyph: 'D',
  isMaster: false,
  current: 'v1.3.0',
  status: 'down',
};

describe('AstrosFirmwareControllerRow allow-downgrade interaction', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('disables the checkbox on downgrade when allowDowngrade is omitted', () => {
    // Optional prop defaults to falsy; the row should treat that as "policy
    // still blocks." A separate test below covers explicit `false`.
    const wrapper = mountRow({
      controller: downgradeController,
      target: 'v1.3.5',
      mode: 'select',
      selected: false,
    });
    const checkbox = wrapper.find('input[type="checkbox"]');
    expect(checkbox.attributes('disabled')).toBeDefined();
  });

  it('disables the checkbox on downgrade when allowDowngrade is explicitly false', () => {
    const wrapper = mountRow({
      controller: downgradeController,
      target: 'v1.3.5',
      mode: 'select',
      selected: false,
      allowDowngrade: false,
    });
    const checkbox = wrapper.find('input[type="checkbox"]');
    expect(checkbox.attributes('disabled')).toBeDefined();
  });

  it('enables the checkbox on downgrade when allowDowngrade is true', () => {
    // Pin the opt-in: a regression that hard-coded `pillKind === 'downgrade'`
    // back into `blocked` (ignoring the prop) would re-disable the row.
    const wrapper = mountRow({
      controller: downgradeController,
      target: 'v1.3.5',
      mode: 'select',
      selected: false,
      allowDowngrade: true,
    });
    const checkbox = wrapper.find('input[type="checkbox"]');
    expect(checkbox.attributes('disabled')).toBeUndefined();
  });

  it('keeps the checkbox disabled on offline rows even when allowDowngrade is true', () => {
    // Hard-block (status === 'down') is reality, not policy; the toggle
    // must NOT override it. Pinning so a future "always selectable when
    // toggle on" mutation doesn't accidentally let operators try to flash
    // an unreachable controller.
    const wrapper = mountRow({
      controller: offlineController,
      target: 'v1.4.2',
      mode: 'select',
      selected: false,
      allowDowngrade: true,
    });
    const checkbox = wrapper.find('input[type="checkbox"]');
    expect(checkbox.attributes('disabled')).toBeDefined();
  });

  it('leaves the checkbox enabled on plain upgrade rows regardless of allowDowngrade', () => {
    const wrapper = mountRow({
      controller: upgradeController,
      target: 'v1.4.2',
      mode: 'select',
      selected: false,
      allowDowngrade: false,
    });
    const checkbox = wrapper.find('input[type="checkbox"]');
    expect(checkbox.attributes('disabled')).toBeUndefined();
  });
});

describe('AstrosFirmwareControllerRow rendering', () => {
  // Boards report their version without the `v` that release tags carry.
  const onTarget: FirmwareControllerView = {
    id: 'body',
    label: 'Body',
    glyph: 'B',
    isMaster: true,
    current: '1.3.0-RC.1',
    status: 'up',
  };
  const rightColumn = (w: ReturnType<typeof mountRow>) =>
    w.find('.astros-firmware-controller-row__right');
  const checkbox = (w: ReturnType<typeof mountRow>) => w.find('input[type="checkbox"]');

  it('shows a board on the v-prefixed target as up to date, with the pill and an enabled checkbox', () => {
    const w = mountRow({
      controller: onTarget,
      target: 'v1.3.0-RC.1',
      mode: 'select',
      selected: false,
    });
    expect(w.find('.astros-firmware-version-delta__current').text()).toBe('1.3.0-RC.1');
    expect(w.find('.astros-firmware-version-delta__suffix').exists()).toBe(true);
    expect(w.find('.astros-firmware-version-delta__arrow').exists()).toBe(false);
    expect(rightColumn(w).text()).toBe(enUS.firmware_view.controllers.pill.up_to_date);
    expect(checkbox(w).attributes('disabled')).toBeUndefined();
  });

  it('shows the bare version and no pill when no release is picked', () => {
    const w = mountRow({
      controller: { ...onTarget, current: '1.2.2' },
      target: null,
      mode: 'select',
      selected: false,
    });
    expect(w.find('.astros-firmware-version-delta').text()).toBe('1.2.2');
    expect(rightColumn(w).text()).toBe('');
  });

  it('shows current → local-build for the upload target, with no pill and an enabled checkbox', () => {
    const w = mountRow({
      controller: onTarget,
      target: 'local-build',
      mode: 'select',
      selected: false,
    });
    expect(w.find('.astros-firmware-version-delta__current').text()).toBe('1.3.0-RC.1');
    expect(w.find('.astros-firmware-version-delta__target').text()).toBe('local-build');
    expect(rightColumn(w).text()).toBe('');
    expect(checkbox(w).attributes('disabled')).toBeUndefined();
  });

  it('marks a bare-version board above the target as a downgrade and disables its checkbox', () => {
    const w = mountRow({
      controller: { ...onTarget, current: '1.4.0' },
      target: 'v1.3.0',
      mode: 'select',
      selected: false,
    });
    expect(w.find('.astros-firmware-version-delta').classes()).toContain('is-downgrade');
    expect(rightColumn(w).text()).toBe(enUS.firmware_view.controllers.pill.downgrade);
    expect(checkbox(w).attributes('disabled')).toBeDefined();
  });

  it('in progress mode, shows a board now on the target as up to date beside only the progress pill', () => {
    const w = mountRow({
      controller: onTarget,
      target: 'v1.3.0-RC.1',
      mode: 'progress',
      selected: false,
      progressStatus: 'done',
    });
    expect(w.find('.astros-firmware-version-delta__suffix').exists()).toBe(true);
    expect(rightColumn(w).text()).toBe(enUS.firmware_view.controllers.pill.done);
    expect(checkbox(w).exists()).toBe(false);
  });

  it.each([
    { status: 'up', label: 'Body: online' },
    { status: 'down', label: 'Body: offline' },
    { status: 'needsSynced', label: 'Body: needs sync' },
  ] as const)('labels the status dot $label when the board is $status', ({ status, label }) => {
    const w = mountRow({
      controller: { ...onTarget, status },
      target: null,
      mode: 'select',
      selected: false,
    });
    expect(w.get('[role="img"]').attributes('aria-label')).toBe(label);
  });
});
