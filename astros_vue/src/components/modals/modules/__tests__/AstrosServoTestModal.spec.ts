import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { nextTick } from 'vue';
import enUS from '@/locales/enUS.json';
import AstrosServoTestModal from '@/components/modals/modules/AstrosServoTestModal.vue';
import { useJobLockStore } from '@/stores/jobLock';
import { useSystemStatusStore } from '@/stores/systemStatus';
import { useControllerStore } from '@/stores/controller';
import { ControllerStatus, Location } from '@/enums';

const stubSendMessage = vi.fn();
vi.mock('@/composables/useWebsocket', () => ({
  useWebsocket: () => ({ wsSendMessage: stubSendMessage }),
}));

function createTestI18n() {
  return createI18n({
    legacy: false,
    locale: 'enUS',
    fallbackLocale: 'enUS',
    messages: { enUS },
  });
}

const defaultProps = {
  controllerAddress: 'aa:bb:cc:dd:ee:01',
  controllerName: 'Core',
  location: Location.CORE,
  moduleSubType: 1,
  moduleIdx: 0,
  channelNumber: 0,
  homePosition: 1500,
};

function mountModal(props: Record<string, unknown> = {}): VueWrapper {
  return mount(AstrosServoTestModal, {
    props: { ...defaultProps, ...props },
    global: { plugins: [createTestI18n()] },
  });
}

describe('AstrosServoTestModal — write-blocked gating (jobLock + readOnly)', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    stubSendMessage.mockClear();
  });

  it('renders normally and allows enabling when not locked', async () => {
    const wrapper = mountModal();
    const btn = wrapper.find('[data-testid="enable-test-button"]');
    expect(btn.attributes('disabled')).toBeUndefined();
    await btn.trigger('click');
    expect(stubSendMessage).toHaveBeenCalledTimes(1);
  });

  it('disables the Enable Test button when jobLock.locked is true', async () => {
    const lockStore = useJobLockStore();
    lockStore.setState({
      locked: true,
      owner: 'flash:job-A',
      since: '2026-05-14T08:00:00Z',
    });
    const wrapper = mountModal();
    await nextTick();
    const btn = wrapper.find('[data-testid="enable-test-button"]');
    expect(btn.attributes('disabled')).toBeDefined();
  });

  it('does NOT send servoTest when enableTest is invoked while locked', async () => {
    const lockStore = useJobLockStore();
    lockStore.setState({
      locked: true,
      owner: 'flash:job-A',
      since: '2026-05-14T08:00:00Z',
    });
    const wrapper = mountModal();
    await nextTick();
    const btn = wrapper.find('[data-testid="enable-test-button"]');
    await btn.trigger('click');
    expect(stubSendMessage).not.toHaveBeenCalled();
  });

  it('renders the lock-active notice region with role=status when locked', async () => {
    const lockStore = useJobLockStore();
    lockStore.setState({
      locked: true,
      owner: 'flash:job-A',
      since: '2026-05-14T08:00:00Z',
    });
    const wrapper = mountModal();
    await nextTick();
    const notice = wrapper.find('[data-testid="lock-active-notice"]');
    expect(notice.exists()).toBe(true);
    expect(notice.attributes('role')).toBe('status');
    expect(notice.attributes('aria-live')).toBe('polite');
  });

  it('disables both the slider and the number input when locked', async () => {
    const lockStore = useJobLockStore();
    lockStore.setState({
      locked: true,
      owner: 'flash:job-A',
      since: '2026-05-14T08:00:00Z',
    });
    const wrapper = mountModal();
    await nextTick();
    const slider = wrapper.find('input[type="range"]');
    const numberInput = wrapper.find('input[type="number"]');
    expect(slider.attributes('disabled')).toBeDefined();
    expect(numberInput.attributes('disabled')).toBeDefined();
  });

  it('auto-disables an active test if a lock acquires mid-session', async () => {
    const wrapper = mountModal();
    const btn = wrapper.find('[data-testid="enable-test-button"]');
    // Enable test while unlocked
    await btn.trigger('click');
    expect(stubSendMessage).toHaveBeenCalledTimes(1);
    stubSendMessage.mockClear();
    // Lock acquires
    const lockStore = useJobLockStore();
    lockStore.setState({
      locked: true,
      owner: 'flash:job-A',
      since: '2026-05-14T08:00:00Z',
    });
    await nextTick();
    // Slider change should be a no-op now
    const slider = wrapper.find('input[type="range"]');
    await slider.trigger('input');
    expect(stubSendMessage).not.toHaveBeenCalled();
  });

  it('keeps slider/number input disabled when readOnly flips on AFTER the test is enabled', async () => {
    // This test exercises the writesBlocked widening directly. Without the
    // `|| systemStatusReadOnly.value` clause, the initial disabled=true
    // ref already keeps both inputs disabled at mount, so a naive "disabled
    // when readonly is true" assertion passes vacuously. We instead enable
    // the test first (disabled flips to false), then flip readOnly true and
    // assert both inputs go back to disabled — which only holds if
    // writesBlocked feeds the :disabled bindings.
    const wrapper = mountModal();
    const btn = wrapper.find('[data-testid="enable-test-button"]');
    await btn.trigger('click');

    const slider = wrapper.find('input[type="range"]');
    const numberInput = wrapper.find('input[type="number"]');
    expect(slider.attributes('disabled')).toBeUndefined();
    expect(numberInput.attributes('disabled')).toBeUndefined();

    const systemStatus = useSystemStatusStore();
    systemStatus.setStatus({ readOnly: true, reasonCode: 'BACKUP_FAILED' });
    await nextTick();

    expect(slider.attributes('disabled')).toBeDefined();
    expect(numberInput.attributes('disabled')).toBeDefined();
  });

  it('does NOT send servoTest when enableTest is invoked while readonly', async () => {
    const systemStatus = useSystemStatusStore();
    systemStatus.setStatus({ readOnly: true, reasonCode: 'BACKUP_FAILED' });
    const wrapper = mountModal();
    await nextTick();
    const btn = wrapper.find('[data-testid="enable-test-button"]');
    await btn.trigger('click');
    expect(stubSendMessage).not.toHaveBeenCalled();
  });

  it('does NOT render the firmware-flash notice region when readonly-only (no jobLock)', async () => {
    const systemStatus = useSystemStatusStore();
    systemStatus.setStatus({ readOnly: true, reasonCode: 'BACKUP_FAILED' });
    const wrapper = mountModal();
    await nextTick();
    // The notice copy is firmware-flash-specific (firmware_view.lock_active).
    // AstrosWriteButton's own tooltip already explains readonly to the user;
    // we don't want a misleading "flash active" notice when there's no flash.
    const notice = wrapper.find('[data-testid="lock-active-notice"]');
    expect(notice.exists()).toBe(false);
  });

  it('after a mid-session lock the active test stays disabled even after the lock releases', async () => {
    // Pins the watcher's lock-release UX guarantee: when a flash interrupts an
    // active servo test, the slider must not auto-fire when the lock later
    // releases — the operator has to explicitly re-Enable. Without the
    // watcher at writesBlocked-true (which resets disabled.value to true +
    // label to 'enable_test'), this guarantee breaks because the handler-body
    // early-return guard `disabled.value || writesBlocked.value` evaluates to
    // false after the lock releases (both are false again), so the next slider
    // input fires a SERVO_TEST. The other existing tests don't catch this
    // because they only assert behavior during the locked window, when the
    // writesBlocked half of the guard short-circuits.
    const wrapper = mountModal();
    const btn = wrapper.find('[data-testid="enable-test-button"]');
    await btn.trigger('click');
    stubSendMessage.mockClear();

    const lockStore = useJobLockStore();
    lockStore.setState({
      locked: true,
      owner: 'flash:job-A',
      since: '2026-05-14T08:00:00Z',
    });
    await nextTick();
    lockStore.setState({ locked: false, owner: null, since: null });
    await nextTick();

    const slider = wrapper.find('input[type="range"]');
    await slider.trigger('input');
    expect(stubSendMessage).not.toHaveBeenCalled();
    // Label should also have reset to 'enable_test' (the watcher resets both).
    expect(btn.text()).toContain('Enable');
  });

  it('auto-disables an active test if readOnly flips on mid-session', async () => {
    const wrapper = mountModal();
    const btn = wrapper.find('[data-testid="enable-test-button"]');
    await btn.trigger('click');
    expect(stubSendMessage).toHaveBeenCalledTimes(1);
    stubSendMessage.mockClear();

    const systemStatus = useSystemStatusStore();
    systemStatus.setStatus({ readOnly: true, reasonCode: 'BACKUP_FAILED' });
    await nextTick();

    const slider = wrapper.find('input[type="range"]');
    await slider.trigger('input');
    expect(stubSendMessage).not.toHaveBeenCalled();
  });
});

// T-041: the server drops SERVO_TEST to a controller below the firmware
// minimum (T-040), so the modal won't start one and says why.
describe('AstrosServoTestModal — controller firmware below the minimum', () => {
  const CORE_TEXT = 'Ashoka: firmware 1.2.2 is older than 1.3.0, update its firmware first';

  function coreBelowMinimum() {
    const controllers = useControllerStore();
    controllers.coreStatus = ControllerStatus.FIRMWARE_INCOMPATIBLE;
    controllers.coreFirmware = '1.2.2';
  }

  function mountCore(): VueWrapper {
    return mountModal({ location: Location.CORE, controllerName: 'Ashoka' });
  }

  const enableButton = (wrapper: VueWrapper) => wrapper.get('[data-testid="enable-test-button"]');
  const notice = (wrapper: VueWrapper) => wrapper.find('[data-testid="firmware-refusal-notice"]');

  beforeEach(() => {
    setActivePinia(createPinia());
    stubSendMessage.mockClear();
  });

  it('disables Enable Test, the slider and the number input', async () => {
    coreBelowMinimum();
    const wrapper = mountCore();
    await nextTick();

    expect(enableButton(wrapper).attributes('disabled')).toBeDefined();
    expect(wrapper.get('input[type="range"]').attributes('disabled')).toBeDefined();
    expect(wrapper.get('input[type="number"]').attributes('disabled')).toBeDefined();
  });

  // Not a tooltip: one on a disabled button can't be reached by touch or
  // keyboard, and the 300 px modal clipped it.
  it("shows the reason under the slider, in the Sync toast's words", async () => {
    coreBelowMinimum();
    const wrapper = mountCore();
    await nextTick();

    expect(notice(wrapper).text()).toBe(CORE_TEXT);
    expect(notice(wrapper).element.closest('[role="status"]')).not.toBeNull();
  });

  // A live region inserted with its text is often not announced, so the
  // region is there first and only the notice comes and goes.
  it('keeps the status region while the controller can run, and fills it when it turns red', async () => {
    useControllerStore().coreStatus = ControllerStatus.UP;
    const wrapper = mountCore();
    await nextTick();
    const region = () => wrapper.get('[role="status"]:not([data-testid="lock-active-notice"])');
    const before = region().element;
    expect(before.textContent?.trim()).toBe('');

    coreBelowMinimum();
    await nextTick();
    expect(region().element).toBe(before);
    expect(region().text()).toBe(CORE_TEXT);
  });

  it('gives Enable Test the reason as its description, for screen readers', async () => {
    coreBelowMinimum();
    const wrapper = mountCore();
    await nextTick();

    const describedBy = enableButton(wrapper).attributes('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(wrapper.get(`[id="${describedBy}"]`).text()).toBe(CORE_TEXT);
  });

  // `trigger` skips a disabled element, so the attribute is removed first:
  // this reaches enableTest's own guard, not the button's disabled state.
  it('sends no SERVO_TEST frame, even if Enable Test is clicked', async () => {
    coreBelowMinimum();
    const wrapper = mountCore();
    await nextTick();

    enableButton(wrapper).element.removeAttribute('disabled');
    await enableButton(wrapper).trigger('click');
    expect(stubSendMessage).not.toHaveBeenCalled();
    expect(enableButton(wrapper).text()).toContain('Enable');
  });

  // Both reasons show, and Enable's description stays the firmware one.
  it('shows the firmware notice beside the flash-lock notice', async () => {
    coreBelowMinimum();
    useJobLockStore().setState({
      locked: true,
      owner: 'flash:job-A',
      since: '2026-05-14T08:00:00Z',
    });
    const wrapper = mountCore();
    await nextTick();

    expect(wrapper.find('[data-testid="lock-active-notice"]').exists()).toBe(true);
    expect(notice(wrapper).text()).toBe(CORE_TEXT);
    const describedBy = enableButton(wrapper).attributes('aria-describedby');
    expect(wrapper.get(`[id="${describedBy}"]`).text()).toBe(CORE_TEXT);
  });

  // Body's seeded controller is named 'master'; the pages call it by its role.
  it('names the master by its role', async () => {
    const controllers = useControllerStore();
    controllers.bodyStatus = ControllerStatus.FIRMWARE_INCOMPATIBLE;
    controllers.bodyFirmware = '1.2.0';
    const wrapper = mountModal({ location: Location.BODY, controllerName: 'master' });
    await nextTick();

    expect(notice(wrapper).text()).toBe(
      'Master Controller: firmware 1.2.0 is older than 1.3.0, update its firmware first',
    );
  });

  // Firmware before 1.2.0 reports no version, and the server counts it
  // incompatible. The text is Sync's for the same board.
  it('words a controller with no version as the Sync does', async () => {
    useControllerStore().coreStatus = ControllerStatus.FIRMWARE_INCOMPATIBLE;
    const wrapper = mountCore();
    await nextTick();

    expect(enableButton(wrapper).attributes('disabled')).toBeDefined();
    expect(notice(wrapper).text()).toBe(
      "Ashoka hasn't reported its firmware version. Check that it's connected, then try again.",
    );
  });

  // ModulesView's `Required<>` cast gets past the prop types, so a missing
  // location must at least warn: a plain `ServoTestEvent & {...}` intersection
  // compiles to optional runtime props, and wouldn't.
  it('warns when it is opened without a location', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { location: _omitted, ...withoutLocation } = defaultProps;
    mount(AstrosServoTestModal, {
      props: withoutLocation as unknown as typeof defaultProps,
      global: { plugins: [createTestI18n()] },
    });

    expect(
      warn.mock.calls.some(([m]) => String(m).includes('Missing required prop: "location"')),
    ).toBe(true);
    warn.mockRestore();
  });

  // Each location reads its own controller's status.
  it.each([
    [Location.BODY, 'Master Controller'],
    [Location.CORE, 'Ashoka'],
    [Location.DOME, 'Ashoka'],
  ])('blocks a %s channel while only that controller is red', async (location, named) => {
    const controllers = useControllerStore();
    controllers.bodyStatus = ControllerStatus.UP;
    controllers.coreStatus = ControllerStatus.UP;
    controllers.domeStatus = ControllerStatus.UP;
    const status = { body: 'bodyStatus', core: 'coreStatus', dome: 'domeStatus' } as const;
    const firmware = { body: 'bodyFirmware', core: 'coreFirmware', dome: 'domeFirmware' } as const;
    const key = location as 'body' | 'core' | 'dome';
    controllers[status[key]] = ControllerStatus.FIRMWARE_INCOMPATIBLE;
    controllers[firmware[key]] = '1.2.2';
    const wrapper = mountModal({ location, controllerName: 'Ashoka' });
    await nextTick();

    expect(enableButton(wrapper).attributes('disabled')).toBeDefined();
    expect(notice(wrapper).text()).toBe(
      `${named}: firmware 1.2.2 is older than 1.3.0, update its firmware first`,
    );
  });

  // Only red blocks: a grey board's moves are the server's to drop (QA case 16).
  it.each([ControllerStatus.UP, ControllerStatus.NEEDS_SYNCED, ControllerStatus.DOWN])(
    'allows the test while the controller is %s',
    async (coreStatus) => {
      const controllers = useControllerStore();
      controllers.coreStatus = coreStatus;
      controllers.coreFirmware = '1.3.0';
      const wrapper = mountCore();
      await nextTick();

      expect(notice(wrapper).exists()).toBe(false);
      await enableButton(wrapper).trigger('click');
      expect(stubSendMessage).toHaveBeenCalledTimes(1);
    },
  );

  it('leaves a channel enabled while only another controller is below the minimum', async () => {
    const controllers = useControllerStore();
    controllers.domeStatus = ControllerStatus.FIRMWARE_INCOMPATIBLE;
    controllers.domeFirmware = '1.2.2';
    controllers.coreStatus = ControllerStatus.UP;
    const wrapper = mountCore();
    await nextTick();

    expect(enableButton(wrapper).attributes('disabled')).toBeUndefined();
    expect(enableButton(wrapper).attributes('aria-describedby')).toBeUndefined();
    expect(notice(wrapper).exists()).toBe(false);
    await enableButton(wrapper).trigger('click');
    expect(stubSendMessage).toHaveBeenCalledTimes(1);
  });

  it('stops an active test when its controller reports firmware below the minimum', async () => {
    const controllers = useControllerStore();
    controllers.coreStatus = ControllerStatus.UP;
    const wrapper = mountCore();
    await enableButton(wrapper).trigger('click');
    expect(stubSendMessage).toHaveBeenCalledTimes(1);
    stubSendMessage.mockClear();

    coreBelowMinimum();
    await nextTick();
    expect(notice(wrapper).text()).toBe(CORE_TEXT);
    // The watcher stopped the test; the slider is disabled too.
    const slider = wrapper.get('input[type="range"]');
    expect(slider.attributes('disabled')).toBeDefined();
    slider.element.removeAttribute('disabled');
    await slider.trigger('input');
    expect(stubSendMessage).not.toHaveBeenCalled();

    // Back on compatible firmware, the test stays off until re-enabled.
    controllers.coreStatus = ControllerStatus.UP;
    await nextTick();
    await wrapper.get('input[type="range"]').trigger('input');
    expect(stubSendMessage).not.toHaveBeenCalled();
    expect(enableButton(wrapper).text()).toContain('Enable');
    expect(notice(wrapper).exists()).toBe(false);
  });

  // Reaches the slider's own guard before the watcher's flush stops the test.
  // Not a race a browser produces (no input lands between a WS store update
  // and Vue's microtask flush), but it pins the guard.
  it('drops a slider input that reaches the guard before the watcher runs', async () => {
    const controllers = useControllerStore();
    controllers.coreStatus = ControllerStatus.UP;
    const wrapper = mountCore();
    await enableButton(wrapper).trigger('click');
    stubSendMessage.mockClear();

    coreBelowMinimum();
    // No await before the input: the watcher hasn't run, so the slider is
    // still enabled and `disabled` is still false.
    void wrapper.get('input[type="range"]').trigger('input');
    expect(stubSendMessage).not.toHaveBeenCalled();
  });
});
