<script setup lang="ts">
import { ref, computed } from 'vue';
import type { AddModuleEvent, RemoveModuleEvent, ServoTestEvent } from '@/models/events';
import { useLocationStore } from '@/stores/location';
import { useControllerStore } from '@/stores/controller';
import {
  Location,
  ModalType,
  ControllerStatus,
  ConfigSyncSkipReason,
  ReleaseMsProblem,
} from '@/enums';
import { useModuleManagement } from '@/composables/useModuleManagement';
import {
  AstrosLayout,
  AstrosEspModule,
  AstrosAlertModal,
  AstrosConfirmModal,
  AstrosInterruptModal,
  AstrosLoadingModal,
  AstrosAddModuleModal,
  AstrosServoTestModal,
} from '@/components';
import AstrosWriteButton from '@/components/common/AstrosWriteButton.vue';
import apiService from '@/api/apiService';
import { readOnlyReasonCodeFrom } from '@/api/readOnlyInterceptor';
import { isAxiosError } from 'axios';
import { SYNC_CONFIG } from '@/api/endpoints';
import { useToast } from '@/composables/useToast';
import { provideInvalidFields } from '@/composables/useInvalidFields';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import { MINIMUM_FIRMWARE_VERSION } from '@/constants/firmware';
import type { SkippedController } from '@/models';
import { RELEASE_MS_DEFAULT, RELEASE_MS_MAX, RELEASE_MS_MIN } from '@/constants/maestro';
import {
  msToSecondsText,
  resetInvalidReleaseMs,
  type RefusedReleaseMs,
  type ReleaseMsChannel,
} from '@/utils/maestroReleaseMs';

const { t } = useI18n();

const showModal = ref<ModalType>(ModalType.LOADING);
const modalMessage = ref<string>('');
const modalDetails = ref<string[]>([]);
// Release fields showing an error; Save is blocked while there are any.
const invalidFields = provideInvalidFields();

// The error alert, with any lines listed under the message. Every error goes
// through here, so one alert's lines never show under the next one's message.
function showError(message: string, details: string[] = []) {
  modalMessage.value = message;
  modalDetails.value = details;
  showModal.value = ModalType.ERROR;
}

const selectedLocationId = ref<Location>(Location.UNKNOWN);
const selectedModuleId = ref<string>('');
const selectedModuleType = ref<number>(0);

const servoTestProps = ref<ServoTestEvent | null>(null);

const openAccordion = ref<string | null>(null);

const locationStore = useLocationStore();
const controllerStore = useControllerStore();

const { success, error, warning } = useToast();

const { addModule, removeModule } = useModuleManagement();

const bodyLocation = storeToRefs(locationStore).bodyLocation;
const bodyStatus = storeToRefs(controllerStore).bodyStatus;
const bodyFirmware = storeToRefs(controllerStore).bodyFirmware;
const coreLocation = storeToRefs(locationStore).coreLocation;
const coreStatus = storeToRefs(controllerStore).coreStatus;
const coreFirmware = storeToRefs(controllerStore).coreFirmware;
const domeLocation = storeToRefs(locationStore).domeLocation;
const domeStatus = storeToRefs(controllerStore).domeStatus;
const domeFirmware = storeToRefs(controllerStore).domeFirmware;

interface StatusIcon {
  name: string;
  colorClass: string;
  tooltip: string;
}

function statusIcon(status: ControllerStatus, firmware: string | undefined): StatusIcon {
  const version = firmware ?? t('modules.firmware.unknown');
  switch (status) {
    case ControllerStatus.UP:
      return {
        name: 'io-checkmark-circle',
        colorClass: 'text-green-500',
        tooltip: t('modules.firmware.tooltip.ok', { version }),
      };
    case ControllerStatus.NEEDS_SYNCED:
      return {
        name: 'io-warning',
        colorClass: 'text-yellow-500',
        tooltip: t('modules.firmware.tooltip.ok', { version }),
      };
    case ControllerStatus.FIRMWARE_INCOMPATIBLE:
      return {
        name: 'io-warning',
        colorClass: 'text-red-500',
        tooltip: t('modules.firmware.tooltip.incompatible', {
          version,
          minimum: MINIMUM_FIRMWARE_VERSION,
        }),
      };
    case ControllerStatus.DOWN:
      return {
        name: 'io-help-circle-outline',
        colorClass: 'text-gray-600',
        tooltip: t('modules.firmware.tooltip.disconnected'),
      };
    default:
      status satisfies never;
      return {
        name: 'io-help-circle-outline',
        colorClass: 'text-gray-600',
        tooltip: t('modules.firmware.tooltip.disconnected'),
      };
  }
}

const bodyIcon = computed(() => statusIcon(bodyStatus.value, bodyFirmware.value));
const coreIcon = computed(() => statusIcon(coreStatus.value, coreFirmware.value));
const domeIcon = computed(() => statusIcon(domeStatus.value, domeFirmware.value));

const availableCoreControllers = computed(() =>
  controllerStore.controllers.filter(
    (c) => c.id !== domeLocation.value?.controller?.id && c.address !== '00:00:00:00:00:00',
  ),
);

const availableDomeControllers = computed(() =>
  controllerStore.controllers.filter(
    (c) => c.id !== coreLocation.value?.controller?.id && c.address !== '00:00:00:00:00:00',
  ),
);

// Release-time warnings name a channel and say what to do: longer than the
// 3 s default.
const RELEASE_MS_WARNING_MS = 10_000;

function releaseMsChannelLabel(channel: ReleaseMsChannel): string {
  const params = {
    location: t(`module_view.${channel.location}`),
    module: channel.moduleName,
    channel: channel.channelNumber,
    name: channel.channelName,
  };
  return channel.channelName
    ? t('module_view.release_ms_channel_named', params)
    : t('module_view.release_ms_channel', params);
}

// One message per code; a code added to the enum fails to type-check here.
const RELEASE_MS_PROBLEM_KEYS: Record<ReleaseMsProblem, string> = {
  [ReleaseMsProblem.NotInteger]: 'module_view.release_ms_not_integer',
  [ReleaseMsProblem.OutOfRange]: 'module_view.release_ms_out_of_range',
};

function refusedReleaseMsMessage(problem: RefusedReleaseMs): string {
  if (problem.code === null || problem.channel === null) {
    // An unknown code (a newer server) or positions that name no channel:
    // nothing on the page to fix, so reload.
    const channel = problem.channel
      ? releaseMsChannelLabel(problem.channel)
      : problem.location
        ? t(`module_view.${problem.location}`)
        : t('module_view.release_ms_unknown_channel');
    return t('module_view.release_ms_refused', { channel });
  }
  return t(RELEASE_MS_PROBLEM_KEYS[problem.code], {
    channel: releaseMsChannelLabel(problem.channel),
    min: msToSecondsText(RELEASE_MS_MIN),
    max: msToSecondsText(RELEASE_MS_MAX),
  });
}

// `locationsLoaded` is false when the load failed and the user chose to
// continue: the store may then hold stale data, which isn't touched.
function onLocationsLoaded(locationsLoaded: boolean) {
  showModal.value = ModalType.CLOSE_ALL;
  if (!locationsLoaded) return;

  // A stored release time the server would refuse (set by SQL) makes every
  // save answer 400, even on a channel whose field is hidden. Reset it here,
  // and the next save writes it (Jeff, 2026-12-01).
  for (const channel of resetInvalidReleaseMs(locationStore.getLocationCollection())) {
    warning(
      t('module_view.release_ms_reset', {
        channel: releaseMsChannelLabel(channel),
        default: msToSecondsText(RELEASE_MS_DEFAULT),
      }),
      RELEASE_MS_WARNING_MS,
    );
  }
}

async function saveModuleSettings() {
  // Saving past a field's error would keep the channel's old value while the
  // field shows the new text (Jeff, 2026-12-01: block it).
  if (invalidFields.count > 0) {
    showError('module_view.save_blocked_invalid_release_ms');
    return;
  }
  modalMessage.value = 'module_view.saving';
  showModal.value = ModalType.INTERRUPT;
  const result = await locationStore.saveLocationsToApi();

  // wait 1 second so it's not so abrupt
  await new Promise((resolve) => setTimeout(resolve, 1000));

  if (result.success) {
    showModal.value = ModalType.CLOSE_ALL;
    modalMessage.value = '';
  } else if (result.releaseMsProblems) {
    if (result.releaseMsProblems.length === 0) {
      // The refusal, with no entry this page can read: no empty list.
      showError('module_view.save_refused_release_ms_unlisted');
    } else {
      showError(
        'module_view.save_refused_release_ms',
        result.releaseMsProblems.map(refusedReleaseMsMessage),
      );
    }
  } else {
    showError(result.error);
  }
}

// Skip warnings are the only feedback when a controller is left out, and run
// to ~90 characters: longer than the 3 s default.
const SKIP_WARNING_MS = 10_000;

function skippedMessage(skip: SkippedController): string {
  // Body's seeded controller is named 'master'; the page calls it "Master Controller".
  const controller =
    skip.location === Location.BODY ? t('module_view.master') : skip.controllerName;
  switch (skip.reason) {
    case ConfigSyncSkipReason.FirmwareBelowMinimum:
      return t('module_view.sync_skipped_below_minimum', {
        controller,
        version: skip.firmwareVersion,
        minimum: skip.minimum,
      });
    case ConfigSyncSkipReason.FirmwareVersionUnknown:
      return t('module_view.sync_skipped_version_unknown', { controller });
    default:
      // A reason from a newer server: still warn, with the closest text.
      skip satisfies never;
      return t('module_view.sync_skipped_version_unknown', { controller });
  }
}

async function syncModuleSettings() {
  let result;
  try {
    result = await apiService.get(SYNC_CONFIG);
  } catch (e) {
    // Not for errors an interceptor already surfaces: a 401 (logged out and
    // sent to /auth) or a read-only 503 with a reasonCode (a toast, or
    // App.vue's notice page).
    const handled =
      isAxiosError(e) && (e.response?.status === 401 || readOnlyReasonCodeFrom(e) !== null);
    if (!handled) {
      error(t('module_view.sync_failed'));
    }
    return;
  }

  if (result.message !== 'success') {
    error(t('module_view.sync_failed'));
    return;
  }

  // Controllers the server's firmware gate left out (T-014). A server from
  // before the gate sends no `skipped`, which means all were sent.
  const skipped: SkippedController[] = Array.isArray(result.skipped) ? result.skipped : [];
  for (const skip of skipped) {
    warning(skippedMessage(skip), SKIP_WARNING_MS);
  }

  // Any skip: the warnings alone, since each says what to do, and the
  // Modules page shows which controllers did sync.
  if (skipped.length === 0) {
    success(t('module_view.sync_successful'));
  }
}

function openAddModuleModal(evt: AddModuleEvent) {
  selectedLocationId.value = evt.locationId;
  selectedModuleType.value = evt.moduleType;
  showModal.value = ModalType.ADD_MODULE;
}

function handleAddModule(event: AddModuleEvent) {
  try {
    addModule(event.locationId, event.moduleType, event.moduleSubType);
    showModal.value = ModalType.CLOSE_ALL;
  } catch (error) {
    console.error('Error adding module:', error);
    showError((error as Error).message);
  }
}

function openConfirmRemoveModuleModal(event: RemoveModuleEvent) {
  selectedLocationId.value = event.locationId;
  selectedModuleId.value = event.id;
  selectedModuleType.value = event.moduleType;
  showModal.value = ModalType.CONFIRM;
}

function handleRemoveModule() {
  try {
    removeModule(selectedLocationId.value, selectedModuleId.value, selectedModuleType.value);
    showModal.value = ModalType.CLOSE_ALL;
  } catch (error) {
    console.error('Error removing module:', error);
    showError((error as Error).message);
  }
}

function handleServoTest(event: ServoTestEvent) {
  console.log('Handling servo test event:', event);
  servoTestProps.value = event;
  showModal.value = ModalType.SERVO_TEST;
}

function controllerSelectChanged(location: string) {
  // TODO: Implement controller select change
  console.log('Controller select changed:', location);
}
</script>

<template>
  <AstrosLayout>
    <template v-slot:main>
      <div
        class="flex flex-col overflow-hidden"
        style="height: calc(100vh - 64px)"
      >
        <!-- Header with buttons -->
        <div class="flex items-center gap-4 p-4 bg-r2-complement shrink-0 mb-4">
          <h1 class="text-2xl font-bold">{{ $t('module_view.modules') }}</h1>
          <div class="grow"></div>
          <AstrosWriteButton
            data-testid="save_module_settings"
            class="btn btn-primary w-24"
            @click="saveModuleSettings"
          >
            {{ $t('module_view.save') }}
          </AstrosWriteButton>
          <AstrosWriteButton
            class="btn btn-primary w-24"
            @click="syncModuleSettings"
          >
            {{ $t('module_view.sync') }}
          </AstrosWriteButton>
        </div>

        <!-- Module Accordions -->
        <div class="flex-1 overflow-y-scroll p-4 pb-8 flex justify-center">
          <div class="space-y-2 pb-4 w-full max-w-5xl">
            <!-- Body Module -->
            <div
              class="collapse collapse-arrow bg-base-200 border border-base-300"
              :class="{
                'collapse-open': openAccordion === 'body',
                'collapse-close': openAccordion !== 'body',
              }"
            >
              <div
                data-testid="body-module-header"
                class="collapse-title text-xl font-medium flex items-center gap-2 cursor-pointer bg-r2-xlight"
                role="button"
                :aria-expanded="openAccordion === 'body'"
                @click="openAccordion = openAccordion === 'body' ? null : 'body'"
              >
                <span>{{ $t('module_view.body') }}</span>
                <div class="grow"></div>
                <button
                  type="button"
                  class="tooltip tooltip-left bg-transparent border-0 p-0 cursor-help"
                  :data-tip="bodyIcon.tooltip"
                  :aria-label="bodyIcon.tooltip"
                  @click.stop
                >
                  <v-icon
                    :name="bodyIcon.name"
                    :class="bodyIcon.colorClass"
                    aria-hidden="true"
                    scale="1.5"
                  />
                </button>
              </div>
              <div
                class="collapse-content bg-r2-xlight"
                v-if="bodyLocation"
              >
                <div class="mb-4">
                  <select
                    class="select select-bordered w-full"
                    :aria-label="$t('module_view.controller_select')"
                    disabled
                  >
                    <option
                      value=""
                      selected
                    >
                      {{ $t('module_view.master') }}
                    </option>
                  </select>
                </div>
                <AstrosEspModule
                  :is-master="true"
                  :location-enum="Location.BODY"
                  :parent-test-id="'body'"
                  @add-module="openAddModuleModal"
                  @remove-module="openConfirmRemoveModuleModal"
                  @open-servo-test-modal="handleServoTest"
                />
              </div>
            </div>

            <!-- Core Module -->
            <div
              class="collapse collapse-arrow bg-r2-xlight border border-base-300"
              :class="{
                'collapse-open': openAccordion === 'core',
                'collapse-close': openAccordion !== 'core',
              }"
            >
              <div
                data-testid="core-module-header"
                class="collapse-title text-xl font-medium flex items-center gap-2 cursor-pointer bg-r2-xlight"
                role="button"
                :aria-expanded="openAccordion === 'core'"
                @click="openAccordion = openAccordion === 'core' ? null : 'core'"
              >
                <span>{{ $t('module_view.core') }}</span>
                <div class="grow"></div>
                <button
                  type="button"
                  class="tooltip tooltip-left bg-transparent border-0 p-0 cursor-help"
                  :data-tip="coreIcon.tooltip"
                  :aria-label="coreIcon.tooltip"
                  @click.stop
                >
                  <v-icon
                    :name="coreIcon.name"
                    :class="coreIcon.colorClass"
                    aria-hidden="true"
                    scale="1.5"
                  />
                </button>
              </div>
              <div
                class="collapse-content"
                v-if="coreLocation"
              >
                <div class="mb-4">
                  <select
                    id="core-controller-select"
                    class="select select-bordered w-full"
                    :aria-label="$t('module_view.controller_select')"
                    v-model="coreLocation.controller.id"
                    @change="controllerSelectChanged('core')"
                  >
                    <option
                      value=""
                      selected
                    >
                      {{ $t('module_view.disabled') }}
                    </option>
                    <option
                      v-for="controller in availableCoreControllers"
                      :key="controller.id"
                      :value="controller.id"
                    >
                      {{ controller.name }}
                    </option>
                  </select>
                </div>
                <AstrosEspModule
                  :location-enum="Location.CORE"
                  :parent-test-id="'core'"
                  @add-module="openAddModuleModal"
                  @remove-module="openConfirmRemoveModuleModal"
                  @open-servo-test-modal="handleServoTest"
                />
              </div>
            </div>

            <!-- Dome Module -->
            <div
              class="collapse collapse-arrow bg-r2-xlight border border-base-300"
              :class="{
                'collapse-open': openAccordion === 'dome',
                'collapse-close': openAccordion !== 'dome',
              }"
            >
              <div
                data-testid="dome-module-header"
                class="collapse-title text-xl font-medium flex items-center gap-2 cursor-pointer bg-r2-xlight"
                role="button"
                :aria-expanded="openAccordion === 'dome'"
                @click="openAccordion = openAccordion === 'dome' ? null : 'dome'"
              >
                <span>{{ $t('module_view.dome') }}</span>
                <div class="grow"></div>
                <button
                  type="button"
                  class="tooltip tooltip-left bg-transparent border-0 p-0 cursor-help"
                  :data-tip="domeIcon.tooltip"
                  :aria-label="domeIcon.tooltip"
                  @click.stop
                >
                  <v-icon
                    :name="domeIcon.name"
                    :class="domeIcon.colorClass"
                    aria-hidden="true"
                    scale="1.5"
                  />
                </button>
              </div>
              <div
                class="collapse-content"
                v-if="domeLocation"
              >
                <div class="mb-4">
                  <select
                    id="dome-controller-select"
                    class="select select-bordered w-full"
                    :aria-label="$t('module_view.controller_select')"
                    v-model="domeLocation.controller.id"
                    @change="controllerSelectChanged('dome')"
                  >
                    <option
                      value=""
                      selected
                    >
                      {{ $t('module_view.disabled') }}
                    </option>
                    <option
                      v-for="controller in availableDomeControllers"
                      :key="controller.id"
                      :value="controller.id"
                    >
                      {{ controller.name }}
                    </option>
                  </select>
                </div>
                <AstrosEspModule
                  :location-enum="Location.DOME"
                  :parent-test-id="'dome'"
                  @add-module="openAddModuleModal"
                  @remove-module="openConfirmRemoveModuleModal"
                  @open-servo-test-modal="handleServoTest"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      <AstrosInterruptModal
        v-if="showModal === ModalType.INTERRUPT"
        :message="modalMessage"
      />
      <AstrosAlertModal
        v-if="showModal === ModalType.ERROR"
        :message="modalMessage"
        :details="modalDetails"
        @close="showModal = ModalType.CLOSE_ALL"
      />
      <AstrosConfirmModal
        v-if="showModal === ModalType.CONFIRM"
        :message="$t('module_view.confirm_remove')"
        :on-confirm="handleRemoveModule"
        :on-close="() => (showModal = ModalType.CLOSE_ALL)"
      />
      <AstrosLoadingModal
        v-if="showModal === ModalType.LOADING"
        @loaded="onLocationsLoaded"
      />
      <AstrosAddModuleModal
        v-if="showModal === ModalType.ADD_MODULE"
        :is-open="showModal === ModalType.ADD_MODULE"
        :location-id="selectedLocationId"
        :module-type="selectedModuleType"
        @add="handleAddModule"
        @close="showModal = ModalType.CLOSE_ALL"
      />
      <AstrosServoTestModal
        v-if="showModal === ModalType.SERVO_TEST && servoTestProps !== null"
        v-bind="servoTestProps as Required<ServoTestEvent>"
        @close="showModal = ModalType.CLOSE_ALL"
      />
    </template>
  </AstrosLayout>
</template>
