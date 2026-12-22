<script setup lang="ts">
import { ref, computed, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useWebsocket } from '@/composables/useWebsocket';
import { useJobLockStore } from '@/stores/jobLock';
import { useSystemStatusStore } from '@/stores/systemStatus';
import { useControllerStore } from '@/stores/controller';
import { storeToRefs } from 'pinia';
import type { ServoTestEvent } from '@/models/events';
import type { SkippedController } from '@/models';
import { ConfigSyncSkipReason, ControllerStatus, Location } from '@/enums';
import { MINIMUM_FIRMWARE_VERSION } from '@/constants/firmware';
import { skippedControllerMessage } from '@/utils/firmwareRefusal';
import AstrosWriteButton from '@/components/common/AstrosWriteButton.vue';

const { t } = useI18n();
const { wsSendMessage } = useWebsocket();
const jobLock = useJobLockStore();
const { locked: jobLockLocked } = storeToRefs(jobLock);
const systemStatus = useSystemStatusStore();
const { readOnly: systemStatusReadOnly } = storeToRefs(systemStatus);
const { bodyStatus, coreStatus, domeStatus, bodyFirmware, coreFirmware, domeFirmware } =
  storeToRefs(useControllerStore());

// ModulesView passes the event AstrosEspModule completed. Both are required
// (Omit, not a plain intersection, which Vue compiles to optional props), but
// ModulesView's `Required<>` cast gets past the type: a missing `location`
// would give a dev warning and skip the firmware check.
const props = defineProps<
  Omit<ServoTestEvent, 'controllerName' | 'location'> & {
    controllerName: string;
    location: Location;
  }
>();

const emit = defineEmits<{
  close: [];
}>();

const disabled = ref(true);
const label = ref('modals.servo_test.enable_test');
const value = ref(props.homePosition);

// Value-entry write gate + belt-and-suspenders for the handler bodies.
// The Enable Test button itself is handled by AstrosWriteButton, which
// consults both stores directly. This computed mirrors that OR, and
// `testBlocked` (below) adds the controller's firmware to it, so the
// number-input :disabled, the slider :disabled, onSliderChange's
// early-return, enableTest's early-return, and the mid-session
// auto-disable watcher all stay in sync. The handler-body guards
// protect against any programmatic invocation path that bypasses the
// elements' disabled state.
//
// Note: the firmware-flash notice region (`lock-active-notice` below) is
// intentionally gated on `jobLockLocked` alone, not `writesBlocked`. Its
// copy is firmware-flash-specific (firmware_view.lock_active); readonly
// is surfaced elsewhere in the UI through AstrosWriteButton's tooltip
// (whichever priority that component currently assigns), so a redundant
// "flash active" notice during a non-flash readonly state would be
// misleading. If AstrosWriteButton ever drops its readonly tooltip, this
// modal will need its own readonly notice copy. In this 300 px modal that
// tooltip is clipped (.docs/BACKLOG.md, "The servo test modal's other reasons
// are clipped or faint").
const writesBlocked = computed(() => jobLockLocked.value || systemStatusReadOnly.value);

// The channel's controller as the status messages last reported it.
function controllerReport(): { status: ControllerStatus; firmware: string | undefined } | null {
  switch (props.location) {
    case Location.BODY:
      return { status: bodyStatus.value, firmware: bodyFirmware.value };
    case Location.CORE:
      return { status: coreStatus.value, firmware: coreFirmware.value };
    case Location.DOME:
      return { status: domeStatus.value, firmware: domeFirmware.value };
    default:
      return null;
  }
}

// Why the test can't run, in the Sync toast's words: the channel's controller
// reports firmware the server counts incompatible. A version below the
// minimum also makes the server drop SERVO_TEST to it (T-040); one older than
// 1.2.0 reports none, which the server doesn't drop, but the board is red
// all the same. Null when it can run. Two windows where the server drops
// moves this modal allows: about 4 s after the board goes grey (DOWN), while
// the server keeps its low version, and after a page load until the first
// status message arrives (the store starts every board DOWN).
const firmwareRefusal = computed<string | null>(() => {
  const report = controllerReport();
  if (report?.status !== ControllerStatus.FIRMWARE_INCOMPATIBLE) return null;
  const base = {
    location: props.location,
    controllerName: props.controllerName,
    minimum: MINIMUM_FIRMWARE_VERSION,
  };
  // Firmware before 1.2.0 reports no version; the server counts it incompatible.
  const skip: SkippedController =
    report.firmware === undefined
      ? { ...base, reason: ConfigSyncSkipReason.FirmwareVersionUnknown }
      : {
          ...base,
          reason: ConfigSyncSkipReason.FirmwareBelowMinimum,
          firmwareVersion: report.firmware,
        };
  return skippedControllerMessage(t, skip);
});

const firmwareRefusalId = useId();

// Everything that stops a test: blocked writes, or the controller's firmware.
const testBlocked = computed(() => writesBlocked.value || firmwareRefusal.value !== null);

// If the test becomes blocked (firmware flash lock, system readonly, or the
// controller showing firmware-incompatible, red) while the modal is
// already open with the test active, auto-disable so further slider/input
// is ignored locally as well — AND when the block later releases, the test
// stays disabled until the operator explicitly re-Enables it (the
// handler-body guards no longer short-circuit once testBlocked is false
// again, so without resetting disabled.value here, the next slider input
// would re-emit SERVO_TEST unexpectedly).
watch(testBlocked, (nowBlocked) => {
  if (nowBlocked && !disabled.value) {
    disabled.value = true;
    label.value = 'modals.servo_test.enable_test';
  }
});

const onSliderChange = () => {
  if (disabled.value || testBlocked.value) {
    return;
  }
  wsSendMessage(JSON.stringify(servoTestMessage()));
};

function servoTestMessage() {
  return {
    msgType: 'SERVO_TEST',
    data: {
      controllerAddress: props.controllerAddress,
      controllerName: props.controllerName,
      moduleSubType: props.moduleSubType,
      moduleIdx: props.moduleIdx,
      channelNumber: props.channelNumber,
      value: value.value,
    },
  };
}

const enableTest = () => {
  if (testBlocked.value) return;
  disabled.value = !disabled.value;
  if (!disabled.value) {
    label.value = 'modals.servo_test.disable_test';
    wsSendMessage(JSON.stringify(servoTestMessage()));
  } else {
    label.value = 'modals.servo_test.enable_test';
  }
};

const closeModal = () => {
  emit('close');
};
</script>

<template>
  <dialog class="modal modal-open">
    <div class="modal-box w-75">
      <div class="flex flex-col text-lg">
        <div class="text-center">
          {{ $t('modals.servo_test.title', { channel: channelNumber }) }}
        </div>
        <div class="h-5 grow"></div>
        <div class="flex flex-row items-center justify-center gap-2 mt-2">
          <input
            type="number"
            min="500"
            max="2500"
            v-model.number="value"
            :disabled="disabled || testBlocked"
            @input="onSliderChange"
            class="input input-bordered w-24 text-center"
          />
          <span class="text-sm">μs</span>
        </div>
        <input
          type="range"
          min="500"
          max="2500"
          v-model.number="value"
          :disabled="disabled || testBlocked"
          @input="onSliderChange"
          class="range range-primary mt-4"
          step="1"
        />
        <div
          v-if="jobLockLocked"
          role="status"
          aria-live="polite"
          class="text-sm text-warning text-center mt-2"
          data-testid="lock-active-notice"
        >
          {{ $t('firmware_view.lock_active') }}
        </div>
        <!-- Shown, not a tooltip: a tooltip centred on Enable overflows this
             300 px modal and is clipped, and Enable is disabled, so touch and
             keyboard can't reach one. An alert, as the warning toasts are:
             winter's text-warning on white is about 1.4:1. The status region
             is always there, so a board turning red mid-test is announced. -->
        <div
          :id="firmwareRefusalId"
          role="status"
        >
          <div
            v-if="firmwareRefusal !== null"
            class="alert alert-warning text-sm mt-2 py-2 px-3"
            data-testid="firmware-refusal-notice"
          >
            {{ firmwareRefusal }}
          </div>
        </div>
      </div>
      <div class="mt-5 flex flex-row">
        <div class="grow"></div>
        <AstrosWriteButton
          data-testid="enable-test-button"
          class="btn btn-primary w-25 text-lg py-1.25 mx-1.25"
          :disabled="firmwareRefusal !== null"
          :aria-describedby="firmwareRefusal !== null ? firmwareRefusalId : undefined"
          @click="enableTest"
        >
          {{ $t(label) }}
        </AstrosWriteButton>
        <button
          data-testid="close-button"
          class="btn w-25 text-lg py-1.25 mx-1.25"
          @click="closeModal"
        >
          {{ $t('modals.servo_test.close') }}
        </button>
        <div class="grow"></div>
      </div>
    </div>
    <form
      method="dialog"
      class="modal-backdrop"
      @click="closeModal"
    >
      <button>{{ $t('modals.servo_test.close') }}</button>
    </form>
  </dialog>
</template>
