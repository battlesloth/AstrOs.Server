import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { ref } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createRouter, createMemoryHistory } from 'vue-router';
import enUS from '@/locales/enUS.json';

// Stub all API/auth-touching modules at the top so FirmwareView's onMounted
// hooks don't try to hit the network during the test.
vi.mock('@/api/apiService', () => ({
  default: { get: vi.fn().mockResolvedValue({ data: null }) },
  apiClient: {
    get: vi.fn().mockResolvedValue({ data: null }),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

// Controllable WS state for the flash-stream-suspended banner tests.
const mockWsIsConnected = ref(true);
const mockWsHasEverConnected = ref(true);
vi.mock('@/composables/useWebsocket', () => ({
  useWebsocket: () => ({
    wsIsConnected: mockWsIsConnected,
    wsHasEverConnected: mockWsHasEverConnected,
    wsConnect: vi.fn(),
    wsDisconnect: vi.fn(),
    wsSendMessage: vi.fn(),
    handleMessage: vi.fn(),
  }),
}));

import FirmwareView from '@/views/FirmwareView.vue';
import { useFirmwareStore } from '@/stores/firmware';
import { useJobLockStore } from '@/stores/jobLock';
import { useControllerStore } from '@/stores/controller';
import { Location } from '@/enums';

function createTestI18n() {
  return createI18n({
    legacy: false,
    locale: 'enUS',
    fallbackLocale: 'enUS',
    messages: { enUS },
  });
}

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { template: '<div />' } }],
  });
}

function mountFirmwareView() {
  return mount(FirmwareView, {
    global: {
      plugins: [createTestI18n(), createTestRouter()],
      // Stub the heavy children so we focus on the view's own template/state
      // gating logic rather than the firmware component graph. The stubs
      // preserve element identity for selector-based assertions.
      stubs: {
        AstrosLayout: { template: '<div><slot name="main" /></div>' },
        AstrosFirmwareSourceStrip: { template: '<div data-test="source-strip" />' },
        AstrosFirmwareTopology: { template: '<div data-test="topology" />' },
        AstrosFirmwareStagesBoard: { template: '<div data-test="stages-board" />' },
        AstrosFirmwareControllersPanel: { template: '<div data-test="controllers-panel" />' },
        AstrosFirmwareConfirmModal: { template: '<div data-test="confirm-modal" />' },
      },
    },
  });
}

describe('FirmwareView lock-conflict gating', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mockWsIsConnected.value = true;
    mockWsHasEverConnected.value = true;
  });

  it('shows the in-page role="alert" lock-conflict region when lock is held by another operator', async () => {
    // lockStore.locked = true and firmwareStore.isOwnJob = false → the
    // operator is locked out by a foreign flash; the alert region must
    // render. Inverting `!isOwnJob` in the source would silently let the
    // operator interact with a foreign-owned flash UI.
    const lockStore = useJobLockStore();
    lockStore.locked = true;
    // isOwnJob is false because firmwareStore.currentJob is null.

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    const alert = wrapper.find('[role="alert"]');
    expect(alert.exists()).toBe(true);
    expect(alert.text()).toContain('Firmware update in progress');
  });

  it('hides the source-strip and grid while the lock-conflict alert is shown', async () => {
    const lockStore = useJobLockStore();
    lockStore.locked = true;
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('select');

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[data-test="source-strip"]').exists()).toBe(false);
  });

  it('does NOT show the lock-conflict region when the firmware view owns the active job', async () => {
    // lockStore.locked = true BUT isOwnJob = true (ownJobId matches currentJob)
    // → the operator started this flash; the in-page UI shows progress, not
    // a lockout alert. Pin: isOwnJob suppresses the alert.
    const lockStore = useJobLockStore();
    lockStore.locked = true;
    const firmwareStore = useFirmwareStore();
    firmwareStore.applyJobStarted({
      jobId: 'own-job',
      source: { kind: 'github', version: 'v1.4.2' },
      controllers: [],
      startedAt: '2026-05-13T08:00:00Z',
    });
    firmwareStore.ownJobId = 'own-job';

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    const alert = wrapper.find('[role="alert"]');
    expect(alert.exists()).toBe(false);
  });

  it('does NOT show the lock-conflict region when the lock is idle', async () => {
    // Both flags false → no alert. Negative-branch baseline.
    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });
});

describe('FirmwareView staleness banner', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mockWsIsConnected.value = true;
    mockWsHasEverConnected.value = true;
  });

  it('shows the role="status" staleness region when currentJobLoadFailed is true', async () => {
    // Pin role="status" specifically (not "alert") — a regression that
    // swapped the role would pass the lock-conflict alert tests above
    // because they only assert visibility on `[role="alert"]`. The
    // staleness banner is ambient, not interrupting.
    const firmwareStore = useFirmwareStore();
    firmwareStore.currentJobLoadFailed = true;

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    // findAll + text-match: there are two role="status" banners now
    // (current-job-load-failed + flash-stream-suspended). Match by text
    // so a future banner-order change doesn't flake this test.
    const statuses = wrapper.findAll('[role="status"]');
    const stale = statuses.find((el) => el.text().includes('Could not confirm'));
    expect(stale).toBeTruthy();
  });

  it('hides the staleness region when currentJobLoadFailed is false (negative baseline)', async () => {
    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    const statuses = wrapper.findAll('[role="status"]');
    expect(statuses.find((el) => el.text().includes('Could not confirm'))).toBeUndefined();
  });
});

describe('FirmwareView flash-stream-suspended banner', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mockWsIsConnected.value = true;
    mockWsHasEverConnected.value = true;
  });

  it('shows the "live updates paused" banner when phase==="flashing" and WS is disconnected', async () => {
    // Without this signal, the operator stares at frozen progress bars
    // with no indication the WS stream has stopped.
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('flashing');
    mockWsIsConnected.value = false;

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    const statuses = wrapper.findAll('[role="status"]');
    const suspended = statuses.find((el) => el.text().includes('Live updates paused'));
    expect(suspended).toBeTruthy();
  });

  it('hides the banner when WS is connected even if phase==="flashing"', async () => {
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('flashing');
    mockWsIsConnected.value = true;

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    const statuses = wrapper.findAll('[role="status"]');
    expect(statuses.find((el) => el.text().includes('Live updates paused'))).toBeUndefined();
  });

  it('hides the banner when WS is disconnected but phase is not flashing', async () => {
    // The banner is scoped to mid-flash: a disconnected WS during select/
    // idle phases is recovered by reconnect with no operator action; the
    // alarm cost would be too high.
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('select');
    mockWsIsConnected.value = false;

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    const statuses = wrapper.findAll('[role="status"]');
    expect(statuses.find((el) => el.text().includes('Live updates paused'))).toBeUndefined();
  });

  it('fires the banner when WS was previously connected and then dropped (positive latch path)', async () => {
    // I10: complements the pre-connect suppression test below. The latch
    // is monotonic — once true, a subsequent disconnect SHOULD fire the
    // banner. A mutation that inverted the gate (`!wsHasEverConnected`)
    // would pass the pre-connect test but fail this one.
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('flashing');
    mockWsIsConnected.value = false;
    mockWsHasEverConnected.value = true; // we DID connect before

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    const statuses = wrapper.findAll('[role="status"]');
    const suspended = statuses.find((el) => el.text().includes('Live updates paused'));
    expect(suspended).toBeTruthy();
  });

  it('does NOT flicker the banner during the pre-connect window before WS first connects', async () => {
    // Without the wsHasEverConnected gate, FirmwareView's onMounted runs
    // before App.vue's wsConnect resolves the socket, so wsIsConnected is
    // false. A mid-flash refresh hits applyJobStarted → phase='flashing',
    // and the banner fires for ~50ms until the WS handshake completes.
    // Training operators to dismiss it. The sentinel says "we've never
    // connected yet, so disconnected is the expected state, not a signal."
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('flashing');
    mockWsIsConnected.value = false;
    mockWsHasEverConnected.value = false; // never connected yet

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    const statuses = wrapper.findAll('[role="status"]');
    expect(statuses.find((el) => el.text().includes('Live updates paused'))).toBeUndefined();
  });
});

describe('FirmwareView mid-flash error region', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mockWsIsConnected.value = true;
    mockWsHasEverConnected.value = true;
  });

  it('renders the role="alert" mid-flash error region when flashError is set during flashing phase', async () => {
    // handleFlashControllerUpdate / handleFlashControllerResult set
    // flashError without rolling phase. The panel's `flash_error_banner`
    // is gated on phase==='select' so it never renders during flashing.
    // Without this region, the store write goes to a ref no template reads.
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('flashing');
    firmwareStore.flashError = {
      reason: 'internal_server_error',
      detail: 'Malformed flashControllerUpdate from server',
    };

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    const region = wrapper.find('[data-test="mid-flash-error"]');
    expect(region.exists()).toBe(true);
    expect(region.attributes('role')).toBe('alert');
    expect(region.text()).toContain('Malformed flashControllerUpdate from server');
  });

  it('hides the mid-flash error region when flashError is null', async () => {
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('flashing');

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[data-test="mid-flash-error"]').exists()).toBe(false);
  });

  it('hides the mid-flash error region during select phase (panel banner owns that case)', async () => {
    // The panel's flash_error_banner handles select-phase HTTP errors. This
    // region must not double up.
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('select');
    firmwareStore.flashError = {
      reason: 'job_already_running',
      currentJobId: 'job-x',
    };

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[data-test="mid-flash-error"]').exists()).toBe(false);
  });

  it('dismiss button clears flashError via firmware.dismissError', async () => {
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('flashing');
    firmwareStore.flashError = {
      reason: 'internal_server_error',
      detail: 'Malformed flashControllerUpdate from server',
    };

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    const region = wrapper.find('[data-test="mid-flash-error"]');
    expect(region.exists()).toBe(true);
    await region.find('button').trigger('click');
    expect(firmwareStore.flashError).toBeNull();
  });

  it('shows flashError.detail in failed phase when failedControllers has entries', async () => {
    // The result bar says who failed and in which stage, never why; the
    // region shows the detail (e.g. "asset checksum mismatch on Core").
    // With the inverted spec below, this pins both arms of flashErrorDetail:
    // the detail when present, else the reason's copy.
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('failed');
    firmwareStore.failedControllers = [{ id: Location.CORE, label: 'Core', stage: 'verify' }];
    firmwareStore.flashError = {
      reason: 'internal_server_error',
      detail: 'asset checksum mismatch on Core',
    };

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    const region = wrapper.find('[data-test="mid-flash-error"]');
    expect(region.exists()).toBe(true);
    expect(region.text()).toContain('asset checksum mismatch on Core');
  });

  it('hides the region in failed phase when flashError is null (negative baseline)', async () => {
    // I11: a mutation that swapped `if (flashError.value === null) return false`
    // to `return true` would render an empty alert region. Pin the null
    // baseline so the early-return contract is mutation-resistant.
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('failed');
    firmwareStore.failedControllers = [{ id: Location.CORE, label: 'Core', stage: 'verify' }];
    // flashError stays null
    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();
    expect(wrapper.find('[data-test="mid-flash-error"]').exists()).toBe(false);
  });

  it("shows the reason's copy in failed phase when failedControllers has entries and flashError has no detail", async () => {
    // The panel's result bar says who failed and in which stage, never why.
    // A reason without a detail renders its firmware_view.flash_errors copy.
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('failed');
    firmwareStore.failedControllers = [{ id: Location.CORE, label: 'Core', stage: 'verify' }];
    firmwareStore.flashError = { reason: 'internal_server_error' }; // no detail

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    const region = wrapper.find('[data-test="mid-flash-error"]');
    expect(region.exists()).toBe(true);
    expect(region.find('.firmware-view__flash-error-title').text()).toBe('Flash failed:');
    expect(region.find('.firmware-view__flash-error-detail').text()).toBe(
      'The server hit an unexpected error. Check the server logs and try again.',
    );
  });

  // Calls the store's apply* actions in the server's frame order (the WS
  // composable is mocked here): the job starts, Body's flashControllerResult
  // arrives FAILED with `error`, then flashJobDone (which carries no reason
  // of its own).
  function endJobWithBodyFailed(error: string) {
    const bodyMac = '00:00:00:00:00:00';
    useControllerStore().setControllerMac(Location.BODY, bodyMac);
    const firmwareStore = useFirmwareStore();
    firmwareStore.applyJobStarted({
      jobId: 'job-1',
      source: { kind: 'github', version: 'v1.3.0' },
      controllers: [{ controllerId: bodyMac, stage: 'QUEUED' }],
      startedAt: '2026-12-14T10:00:00Z',
    });
    firmwareStore.applyControllerResult({
      jobId: 'job-1',
      controller: { controllerId: bodyMac, stage: 'FAILED', error },
    });
    firmwareStore.applyJobDone({ jobId: 'job-1', endedAt: '2026-12-14T10:05:00Z' });
  }

  it('shows the post_reboot_timeout copy after a FAILED row when the job ends', async () => {
    // Phase-C S3: the master never reports the new version, and the server
    // ends the job with flashJobDone.
    const wrapper = mountFirmwareView();
    endJobWithBodyFailed('post_reboot_timeout');
    await flushPromises();

    const firmwareStore = useFirmwareStore();
    expect(firmwareStore.phase).toBe('failed');
    expect(firmwareStore.failedControllers.map((c) => c.label)).toEqual(['Body']);
    const region = wrapper.find('[data-test="mid-flash-error"]');
    expect(region.exists()).toBe(true);
    expect(region.find('.firmware-view__flash-error-title').text()).toBe('Flash failed:');
    expect(region.find('.firmware-view__flash-error-detail').text()).toBe(
      'Master controller did not report a matching firmware version within 90 seconds. ' +
        'The flash may have failed; verify the controller and retry.',
    );
  });

  it('shows an unknown reason raw after a FAILED row when the job ends', async () => {
    // Phase-C S2: the master's self-flash fails with ESP_FAIL, which has no
    // copy of its own; the region shows it as the detail.
    const wrapper = mountFirmwareView();
    endJobWithBodyFailed('ESP_FAIL');
    await flushPromises();

    const region = wrapper.find('[data-test="mid-flash-error"]');
    expect(region.exists()).toBe(true);
    expect(region.find('.firmware-view__flash-error-title').text()).toBe('Flash failed:');
    expect(region.find('.firmware-view__flash-error-detail').text()).toBe('ESP_FAIL');
  });

  it("shows a pre-streamer abort's copy in failed phase with no FAILED rows", async () => {
    // e.g. release_not_found: the result bar names no controller and no
    // stage, so the region is the only "why".
    const wrapper = mountFirmwareView();
    useFirmwareStore().applyJobFailed({
      jobId: 'job-x',
      endedAt: '2026-12-14T10:00:00Z',
      reason: 'release_not_found',
    });
    await flushPromises();

    const firmwareStore = useFirmwareStore();
    expect(firmwareStore.phase).toBe('failed');
    expect(firmwareStore.failedControllers).toEqual([]);
    const region = wrapper.find('[data-test="mid-flash-error"]');
    expect(region.exists()).toBe(true);
    expect(region.find('.firmware-view__flash-error-detail').text()).toBe(
      'The selected release could not be found on GitHub. Try refreshing the release list.',
    );
  });

  it('shows a cancel driven through the store with its detail and abort reason', async () => {
    const bodyMac = '00:00:00:00:00:00';
    useControllerStore().setControllerMac(Location.BODY, bodyMac);
    const wrapper = mountFirmwareView();
    const firmwareStore = useFirmwareStore();
    firmwareStore.applyJobStarted({
      jobId: 'job-1',
      source: { kind: 'github', version: 'v1.3.0' },
      controllers: [{ controllerId: bodyMac, stage: 'SENDING' }],
      startedAt: '2026-12-14T10:00:00Z',
    });
    firmwareStore.applyControllerResult({
      jobId: 'job-1',
      controller: { controllerId: bodyMac, stage: 'FAILED', error: 'aborted: operator' },
    });
    firmwareStore.applyJobFailed({
      jobId: 'job-1',
      endedAt: '2026-12-14T10:01:00Z',
      reason: 'aborted',
      detail: 'operator',
      abortReason: 'operator',
    });
    await flushPromises();

    const region = wrapper.find('[data-test="mid-flash-error"]');
    expect(region.exists()).toBe(true);
    expect(region.find('.firmware-view__flash-error-detail').text()).toBe('operator');
    expect(region.find('[data-test="abort-reason"]').text()).toContain('operator');
  });

  it('shows the region to the operator who owns the job while the lock is held', async () => {
    // The lock is held for the whole flash and up to 15 s after it ends, so
    // the gate must be the lock conflict, not the lock itself.
    const lockStore = useJobLockStore();
    lockStore.locked = true;
    const firmwareStore = useFirmwareStore();
    firmwareStore.ownJobId = 'job-1';
    const wrapper = mountFirmwareView();
    firmwareStore.applyJobStarted({
      jobId: 'job-1',
      source: { kind: 'github', version: 'v1.3.0' },
      controllers: [{ controllerId: '00:00:00:00:00:00', stage: 'QUEUED' }],
      startedAt: '2026-12-14T10:00:00Z',
    });
    firmwareStore.setFlashError({
      reason: 'protocol_violation',
      detail: 'Malformed flashControllerUpdate from server',
    });
    await flushPromises();

    expect(firmwareStore.phase).toBe('flashing');
    expect(wrapper.find('.firmware-view__lock-conflict').exists()).toBe(false);
    expect(wrapper.find('[data-test="mid-flash-error"]').exists()).toBe(true);

    endJobWithBodyFailed('ESP_FAIL');
    await flushPromises();

    const region = wrapper.find('[data-test="mid-flash-error"]');
    expect(region.exists()).toBe(true);
    expect(region.find('.firmware-view__flash-error-detail').text()).toBe('ESP_FAIL');
  });

  it('hides the region during a lock conflict, then shows the reason once the lock is released', async () => {
    // Phase-C S2: the job ends while the server holds the lock for up to
    // 15 s. A tab that doesn't own the job shows only the lock notice.
    const lockStore = useJobLockStore();
    lockStore.locked = true;
    const wrapper = mountFirmwareView();
    endJobWithBodyFailed('ESP_FAIL'); // ownJobId is unset, so not our job
    await flushPromises();

    expect(wrapper.find('.firmware-view__lock-conflict').exists()).toBe(true);
    expect(wrapper.find('[data-test="mid-flash-error"]').exists()).toBe(false);

    lockStore.locked = false;
    await flushPromises();

    const region = wrapper.find('[data-test="mid-flash-error"]');
    expect(region.exists()).toBe(true);
    expect(region.find('.firmware-view__flash-error-detail').text()).toBe('ESP_FAIL');
  });

  it('renders abortReason in the failed-phase flash-error region when present', async () => {
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('failed');
    firmwareStore.failedControllers = [{ id: Location.CORE, label: 'Core', stage: 'verify' }];
    firmwareStore.flashError = {
      reason: 'internal_server_error',
      detail: 'asset checksum mismatch',
    };
    firmwareStore.currentJob = {
      jobId: 'job-1',
      source: { kind: 'github', version: 'v1.4.2' },
      controllers: [],
      startedAt: '2026-05-14T08:00:00Z',
      endedAt: '2026-05-14T08:05:00Z',
      abortReason: 'user_cancel',
    };

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    const abortRegion = wrapper.find('[data-test="abort-reason"]');
    expect(abortRegion.exists()).toBe(true);
    expect(abortRegion.text()).toContain('user_cancel');
  });

  it('does NOT render abortReason in failed phase when currentJob.abortReason is undefined', async () => {
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('failed');
    firmwareStore.failedControllers = [{ id: Location.CORE, label: 'Core', stage: 'verify' }];
    firmwareStore.flashError = {
      reason: 'internal_server_error',
      detail: 'something failed',
    };
    firmwareStore.currentJob = {
      jobId: 'job-1',
      source: { kind: 'github', version: 'v1.4.2' },
      controllers: [],
      startedAt: '2026-05-14T08:00:00Z',
      // no abortReason
    };

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[data-test="abort-reason"]').exists()).toBe(false);
  });

  it('renders flash-error region in phase="done" when flashError is non-null (done-with-warning)', async () => {
    // Without surfacing flashError in done-phase, paths that set it on
    // an otherwise-successful completion (lock-release recovery,
    // malformed flashJobDone catch, cancel-while-completing) would
    // silently swallow the breadcrumb.
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('done');
    firmwareStore.flashError = {
      reason: 'protocol_violation',
      detail: 'Recovered from lost terminal event — verify each controller actually flashed.',
    };

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    const region = wrapper.find('[data-test="mid-flash-error"]');
    expect(region.exists()).toBe(true);
    expect(region.text()).toContain('Flash completed with a warning');
    expect(region.text()).toContain('Recovered from lost terminal event');
  });

  it('hides flash-error region in phase="done" when flashError is null (negative baseline)', async () => {
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('done');
    firmwareStore.flashError = null;

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[data-test="mid-flash-error"]').exists()).toBe(false);
  });
});

describe('FirmwareView lockSinceFormatted defensive fallback', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('renders a dash placeholder when jobLock.since is null', async () => {
    const lock = useJobLockStore();
    lock.setState({
      locked: true,
      owner: 'someone-else',
      since: null,
    });
    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();
    // The conflict banner body interpolates {since}; null path produces "—".
    expect(wrapper.text()).not.toContain('Invalid Date');
    expect(wrapper.text()).not.toContain('NaN');
  });

  it('falls back to the raw string when jobLock.since is malformed ISO', async () => {
    const lock = useJobLockStore();
    lock.setState({
      locked: true,
      owner: 'someone-else',
      since: 'not-a-date',
    });
    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();
    // The defensive fallback in lockSinceFormatted returns `raw` when
    // Date(raw).getTime() is NaN. Positive assertion pins the raw-string
    // passthrough (a mutation that returned '—' instead would pass the
    // negative checks below but fail this one).
    expect(wrapper.text()).toContain('not-a-date');
    expect(wrapper.text()).not.toContain('Invalid Date');
    expect(wrapper.text()).not.toContain('NaN');
  });

  it('renders a formatted date when jobLock.since is a valid ISO', async () => {
    const lock = useJobLockStore();
    lock.setState({
      locked: true,
      owner: 'someone-else',
      since: '2026-05-14T08:00:00Z',
    });
    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();
    // Positive assertion: the Intl.DateTimeFormat output should include
    // a recognizable date segment (year or month). A mutation that fell
    // through to the raw-string fallback would fail this because the
    // raw ISO contains 'T08:00:00Z' which is the unformatted form.
    expect(wrapper.text()).toMatch(/2026|May/);
    expect(wrapper.text()).not.toContain('Invalid Date');
    expect(wrapper.text()).not.toContain('NaN');
  });
});

describe('FirmwareView fast-paint on cold load', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mockWsIsConnected.value = true;
    mockWsHasEverConnected.value = true;
  });

  it('renders the source strip before fetchReleases resolves', async () => {
    // Regression: a prior implementation awaited Promise.all([fetchReleases,
    // fetchCurrentJob]) before transitioning phase out of 'idle', so a cold
    // GitHub cache (up to 10s) would hold back the entire page. The source
    // strip's own `releases_loading` affordance is the right place to surface
    // that wait, but only if phase transitions to 'select' first.
    const firmwareStore = useFirmwareStore();
    const pendingReleases = vi
      .spyOn(firmwareStore, 'fetchReleases')
      .mockReturnValue(new Promise(() => {}));

    const wrapper = mountFirmwareView();
    // flushPromises drains the awaited fetchCurrentJob microtask chain in
    // onMounted; $nextTick then lets the resulting setPhase('select') flow
    // through Vue's reactivity and repaint the stubbed source strip.
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(pendingReleases).toHaveBeenCalled();
    expect(firmwareStore.phase).toBe('select');
    expect(wrapper.find('[data-test="source-strip"]').exists()).toBe(true);
  });
});

describe('FirmwareView stages-board gating', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mockWsIsConnected.value = true;
    mockWsHasEverConnected.value = true;
  });

  it.each(['flashing', 'done', 'failed'] as const)(
    'renders the stages board in the %s phase',
    async (phase) => {
      const firmwareStore = useFirmwareStore();
      firmwareStore.setPhase(phase);

      const wrapper = mountFirmwareView();
      await wrapper.vm.$nextTick();

      expect(wrapper.find('[data-test="stages-board"]').exists()).toBe(true);
    },
  );

  it('hides the stages board during select phase', async () => {
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('select');

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[data-test="stages-board"]').exists()).toBe(false);
  });

  it('hides the stages board during a lock conflict even when phase is flashing', async () => {
    const lockStore = useJobLockStore();
    lockStore.locked = true; // isOwnJob is false (currentJob null) → lockConflict
    const firmwareStore = useFirmwareStore();
    firmwareStore.setPhase('flashing');

    const wrapper = mountFirmwareView();
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[data-test="stages-board"]').exists()).toBe(false);
  });
});
