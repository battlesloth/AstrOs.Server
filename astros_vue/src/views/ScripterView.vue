<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue';
import { ModalMode, ModalType, ScriptChannelType } from '@/enums';
import { useScripterStore } from '@/stores/scripter';
import { useRoute, onBeforeRouteLeave } from 'vue-router';
import {
  AstrosLayout,
  AstrosPixiView,
  AstrosAddChannelModal,
  AstrosCopyEventModal,
  AstrosScriptEventMenu,
  AstrosScriptTestModal,
  AstrosGpioEventModal,
  AstrosHumanCyborgModal,
  AstrosI2cEventModal,
  AstrosKangarooEventModal,
  AstrosServoEventModal,
  AstrosUartEventModal,
  AstrosInterruptModal,
  AstrosAlertModal,
  AstrosConfirmModal,
  AstrosScriptRepairWizard,
} from '@/components';
import router from '@/router';
import type {
  AddChannelModalResponse,
  ScriptEvent,
  Channel,
  ChannelTestValue,
  CopyTarget,
  RepairChoice,
} from '@/models';
import { useScriptEvents } from '@/composables/useScriptEvents';
import { useToast } from '@/composables/useToast';
import { useFirmwareRefusal } from '@/composables/useFirmwareRefusal';
import { refusedField, type RefusedControllers } from '@/utils/firmwareRefusal';
import { useI18n } from 'vue-i18n';
import { v4 as uuid } from 'uuid';
import AstrosChannelSwapModal from '@/components/modals/scripter/AstrosChannelSwapModal.vue';
import AstrosWriteButton from '@/components/common/AstrosWriteButton.vue';
import apiService from '@/api/apiService';
import { SCRIPTS_TEST_CHANNEL } from '@/api/endpoints';

const scripter = useTemplateRef('scripter');

const showModal = ref<ModalType>(ModalType.INTERRUPT);
const modalAction = ref<() => void>(() => {});
const modalMessage = ref<string>('Loading...');
const modalTitle = ref<string | undefined>(undefined);
const modalReason = ref<string | undefined>(undefined);
const scriptLoadFailed = ref<boolean>(false);
// The repair wizard is showing: the script has broken channels, so the
// timeline isn't built until Apply repairs every one. It isn't a showModal
// state: a refused Apply's error modal opens over it. (The header, Save and
// Test included, is gated on brokenChannels itself; see the template.)
const repairing = ref<boolean>(false);

const selectedChannelId = ref<string>('');
const selectedChannelType = ref<ScriptChannelType>(ScriptChannelType.NONE);
const selectedScriptEvent = ref<ScriptEvent | null>(null);
const modalMode = ref<ModalMode>(ModalMode.ADD);
const channelTestValue = ref<ChannelTestValue | null>(null);
// The event menu (T-049): the event right-clicked, and where, in client px.
const eventMenu = ref<{ event: ScriptEvent; x: number; y: number } | null>(null);
// The press that closed the menu, while it goes on: its click on the timeline
// must not also add or open an event. (It can still drag one.)
let closingPress: AbortController | null = null;
// What the copy dialog shows, read when it opens.
const copySource = ref<{
  event: ScriptEvent;
  channelName: string;
  time: number;
  targets: CopyTarget[];
} | null>(null);

const route = useRoute();
const scripterStore = useScripterStore();

// The selected event's channel's events, for the span checks in the servo
// and GPIO dialogs.
const selectedChannelEvents = computed<ScriptEvent[]>(() => {
  const event = selectedScriptEvent.value;
  if (!event) return [];
  const channel = scripterStore.getChannel(event.scriptChannel);
  return channel ? Object.values(channel.events) : [];
});

// A dialog or an alert takes the menu's place (a save can fail while it's open).
watch(showModal, () => (eventMenu.value = null));

const { eventTypeToModalType, getDefaultScriptEvent } = useScriptEvents();

const { success, error } = useToast();
const warnFirmwareRefusal = useFirmwareRefusal();
const { t } = useI18n();

onBeforeRouteLeave((_to, _from, next) => {
  if (scripterStore.isDirty) {
    const confirmed = window.confirm(t('scripter_view.unsaved_changes'));
    next(confirmed);
  } else {
    next();
  }
});

// A reload or a closed tab leaves without the router. The browser asks in its
// own words; returnValue is for those that ignore preventDefault here.
function confirmUnload(event: BeforeUnloadEvent) {
  if (!scripterStore.isDirty) return;
  event.preventDefault();
  event.returnValue = true;
}
onMounted(() => window.addEventListener('beforeunload', confirmUnload));
onUnmounted(() => window.removeEventListener('beforeunload', confirmUnload));

function addChannel() {
  showModal.value = ModalType.ADD_CHANNEL;
}

function doAddChannel(response: AddChannelModalResponse) {
  showModal.value = ModalType.CLOSE_ALL;
  for (const [channelType, detailList] of response.channels.entries()) {
    for (const detail of detailList) {
      const result = scripterStore.addChannel(detail.id, channelType);

      if (!result.success) {
        console.log(`Failed to add channel for ID ${detail.id} and type ${channelType}`);
        error(`Failed to add channel for ID ${detail.id} and type ${channelType}`);
        continue;
      }

      const ch: Channel = {
        id: result.id,
        name: result.name,
        channelType: channelType,
        events: [],
      };

      scripter.value?.addChannel(ch);
    }
  }
}

function removeChannel(id: string, name: string) {
  modalMessage.value = `Are you sure you want to remove channel "${name}"?`;
  showModal.value = ModalType.CONFIRM;
  modalAction.value = () => doRemoveChannel(id);
}

function doRemoveChannel(chId: string) {
  scripterStore.removeChannel(chId);
  scripter.value?.removeChannel(chId);
}

function swapChannel(id: string, chType: ScriptChannelType) {
  const result = scripterStore.getResourceIdByChannelId(id);

  if (!result.success) {
    console.log(`Failed to get resource ID for channel ID ${id}`);
    showError(`Failed to get resource ID for channel. Open a bug report.`);
    return;
  }

  selectedChannelId.value = result.resourceId!;
  selectedChannelType.value = chType;
  showModal.value = ModalType.SWAP_CHANNEL;
}

function doSwapChannel(payload: { oldId: string; newId: string; chType: ScriptChannelType }) {
  console.log(payload);
  modalMessage.value = 'Swapping Channels...';
  showModal.value = ModalType.INTERRUPT;

  const result = scripterStore.swapChannels(payload.oldId, payload.newId, payload.chType);
  if (!result.success) {
    showError(`Failed to swap channel: ${result.error}`);
    return;
  }

  scripter.value?.swapChannel(result.chA!, result.chB!);

  showModal.value = ModalType.CLOSE_ALL;
  modalMessage.value = '';
}

function addEvent(chId: string, time: number) {
  if (closingPress) return;
  modalMode.value = ModalMode.ADD;
  const channel = scripterStore.getChannel(chId);

  if (!channel) {
    console.log(`Channel with ID ${chId} not found.`);
    return;
  }

  selectedScriptEvent.value = {
    id: uuid(),
    scriptChannel: chId,
    moduleType: channel.moduleChannel.moduleType,
    moduleSubType: channel.moduleChannel.moduleSubType,
    time: time,
    endTime: null,
    event: getDefaultScriptEvent(channel.moduleChannel),
  };

  showModal.value = eventTypeToModalType(channel.channelType);
}

async function doAddEvent() {
  if (!selectedScriptEvent.value) {
    console.log('No selected script event to add.');
    return;
  }

  if (modalMode.value === ModalMode.TEST) {
    const result = await doChannelTest();
    console.log(`Test command sent: ${result.success}`);
    if (result.success) {
      success('Test command sent successfully.');
    } else if (result.refused) {
      // the channel's controller is below the firmware minimum: nothing was sent (T-040)
      warnFirmwareRefusal(result.refused);
    } else {
      error('Failed to send test command.');
    }
  } else if (modalMode.value === ModalMode.ADD) {
    const result = scripterStore.addEventToChannel(
      selectedScriptEvent.value.scriptChannel,
      selectedScriptEvent.value,
    );

    scripter.value?.addEvent(selectedScriptEvent.value, result.channelType);
  } else {
    // Edit mode - update the visual timeline position
    scripter.value?.updateEvent(
      selectedScriptEvent.value.scriptChannel,
      selectedScriptEvent.value.id,
    );
  }

  channelTestValue.value = null;
  selectedScriptEvent.value = null;
  showModal.value = ModalType.CLOSE_ALL;
}

function editEvent(event: ScriptEvent) {
  if (closingPress) return;
  modalMode.value = ModalMode.EDIT;
  selectedScriptEvent.value = event;

  const channel = scripterStore.getChannel(event.scriptChannel);

  if (!channel) {
    console.log(`Channel with ID ${event.scriptChannel} not found.`);
    return;
  }

  showModal.value = eventTypeToModalType(channel.channelType);
}

function openEventMenu(event: ScriptEvent, at: { x: number; y: number }) {
  eventMenu.value = { event, ...at };
}

function closeEventMenu(byPress: boolean) {
  eventMenu.value = null;
  if (!byPress) return;
  // As PixiLayerControl's holdPress: Pixi sends the click from its own
  // pointerup listener, so the press ends a task later, or with the next
  // press when the page never saw the release.
  closingPress?.abort();
  const press = new AbortController();
  closingPress = press;
  const end = () => {
    press.abort();
    if (closingPress === press) closingPress = null;
  };
  const options = { capture: true, signal: press.signal };
  window.addEventListener('pointerdown', end, options);
  for (const type of ['pointerup', 'pointercancel']) {
    window.addEventListener(type, () => setTimeout(end), options);
  }
}

onUnmounted(() => closingPress?.abort());

function openCopyDialog() {
  const event = eventMenu.value?.event;
  eventMenu.value = null;
  if (!event) return;

  // Read here, not in a computed: a throw while the page renders blanks it.
  const { scriptChannel: channelId, id: eventId } = event;
  try {
    const channel = scripterStore.getChannel(channelId);
    if (!channel?.events[eventId]) throw new Error(`Event '${eventId}' is not in the script.`);
    copySource.value = {
      event,
      channelName: channel.moduleChannel.channelName,
      // a dialog can leave a blank time, which is 0 s
      time: Number(event.time),
      targets: scripterStore.copyTargets(channelId, eventId),
    };
    showModal.value = ModalType.COPY_EVENT;
  } catch (error) {
    showCopyRefused(error, { channelId, eventId });
  }
}

function closeCopyDialog() {
  showModal.value = ModalType.CLOSE_ALL;
  copySource.value = null;
}

function showCopyRefused(reason: unknown, details: object) {
  console.error(
    'ScripterView: event not copied',
    { scriptId: scripterStore.script?.id, ...details },
    reason,
  );
  showError('modals.copy_event.refused.message', {
    title: 'modals.copy_event.refused.title',
    reason: reason instanceof Error ? reason.message : String(reason),
  });
}

function doCopyEvent(channelIds: string[]) {
  const event = copySource.value?.event;
  closeCopyDialog();
  if (!event) return;

  const details = { channelId: event.scriptChannel, eventId: event.id, channelIds };
  const result = scripterStore.copyEvent(event.scriptChannel, event.id, channelIds);
  if (!result.success) {
    showCopyRefused(result.error, details);
    return;
  }

  // A copy in the script but not on the timeline could move the droid unseen,
  // so if one can't be drawn they all go.
  const drawn: ScriptEvent[] = [];
  try {
    for (const copy of result.events) {
      const channel = scripterStore.getChannel(copy.scriptChannel);
      drawn.push(copy);
      if (!channel || !scripter.value?.addEvent(copy, channel.channelType)) {
        throw new Error(`'${channel?.moduleChannel.channelName}' isn't on the timeline.`);
      }
    }
  } catch (error) {
    for (const copy of result.events) {
      scripterStore.removeEventFromChannel(copy.scriptChannel, copy.id);
    }
    showCopyRefused(error, { ...details, copies: result.events.map((copy) => copy.id) });
    for (const copy of drawn) {
      try {
        scripter.value?.removeEvent(copy.scriptChannel, copy.id);
      } catch (left) {
        console.error('ScripterView: a copy taken back is still drawn', { copyId: copy.id }, left);
      }
    }
    return;
  }

  const count = result.events.length;
  success(t('modals.copy_event.copied', { count }, count));
}

function removeEvent() {}
function doRemoveEvent() {
  if (!selectedScriptEvent.value) {
    console.log('No selected script event to remove.');
    return;
  }

  scripterStore.removeEventFromChannel(
    selectedScriptEvent.value.scriptChannel,
    selectedScriptEvent.value.id,
  );

  scripter.value?.removeEvent(
    selectedScriptEvent.value.scriptChannel,
    selectedScriptEvent.value.id,
  );

  selectedScriptEvent.value = null;
  showModal.value = ModalType.CLOSE_ALL;
}

function testChannel(chId: string) {
  const ch = scripterStore.getChannel(chId);

  if (!ch) {
    console.log(`Channel with ID ${chId} not found for testing.`);
    error(`Channel with ID ${chId} not found for testing.`);
    return;
  }

  const val = scripterStore.getChannelTestValue(chId);

  if (!val) {
    console.log(`Failed to get test value for channel ID ${chId}`);
    error(`Failed to get values for channel.`);
    return;
  }

  modalMode.value = ModalMode.TEST;

  channelTestValue.value = val;

  selectedScriptEvent.value = {
    id: '',
    scriptChannel: chId,
    moduleType: val.moduleType,
    moduleSubType: val.moduleSubType,
    time: 0,
    endTime: null,
    event: getDefaultScriptEvent(val.moduleChannel),
  };

  showModal.value = eventTypeToModalType(val.channelType);
}

async function doChannelTest(): Promise<
  { success: true } | { success: false; refused?: RefusedControllers }
> {
  return await apiService
    .post(SCRIPTS_TEST_CHANNEL, {
      locationId: channelTestValue.value!.locationId,
      moduleId: channelTestValue.value!.moduleId,
      moduleType: channelTestValue.value!.moduleType,
      moduleSubType: channelTestValue.value!.moduleSubType,
      channelId: channelTestValue.value!.channelId,
      event: selectedScriptEvent.value!.event,
    })
    .then(() => ({ success: true as const }))
    .catch((err) => {
      console.error('Error sending test command:', err);
      return { success: false as const, ...refusedField(err) };
    });
}

async function scriptTest() {
  modalMessage.value = 'Saving script...';
  showModal.value = ModalType.INTERRUPT;

  const result = await scripterStore.saveScript();
  if (!result.success) {
    showError(`Failed to save script: ${result.error}`);
    return;
  }

  showModal.value = ModalType.SCRIPT_TEST;
}

async function saveScript() {
  const result = await scripterStore.saveScript();
  if (!result.success) {
    showError(`Failed to save script: ${result.error}`);
  } else {
    success(t('scripter_view.save_success'));
  }
}

function alertClose() {
  if (scriptLoadFailed.value) {
    router.push('/scripts');
    return;
  }
  showModal.value = ModalType.CLOSE_ALL;
}

// Every alert goes through here and sets all three, so a title or reason
// never outlives its own error. (The alert doesn't trap focus: Save or Apply
// behind an open one can raise the next error without it being closed.)
function showError(message: string, { title, reason }: { title?: string; reason?: string } = {}) {
  modalMessage.value = message;
  modalTitle.value = title;
  modalReason.value = reason;
  showModal.value = ModalType.ERROR;
}

async function applyRepairs(choices: RepairChoice[]) {
  const result = scripterStore.applyRepairs(choices);
  if (!result.success) {
    // the reason on screen names one id; the log keeps the whole set
    console.error(
      'ScripterView: applyRepairs refused',
      {
        scriptId: scripterStore.script?.id,
        choices,
        broken: scripterStore.brokenChannels.map((ch) => ch.id),
      },
      result.error,
    );
    // nothing changed; closing the modal leaves the wizard on its summary
    showError('scripter.repair.refused.message', {
      title: 'scripter.repair.refused.title',
      reason: result.error,
    });
    return;
  }
  repairing.value = false;
  await showTimeline();
}

function cancelRepairs() {
  router.push('/scripts');
}

async function buildTimeline() {
  const scriptChannels = scripterStore.script?.scriptChannels;

  const channels: Channel[] = [];
  if (scriptChannels) {
    for (const sc of scriptChannels) {
      const ch: Channel = {
        id: sc.id,
        name: sc.moduleChannel.channelName,
        channelType: sc.channelType,
        events: Object.values(sc.events),
      };
      channels.push(ch);
    }
  }

  await scripter.value?.initializePixi(channels);
}

// Builds the timeline under the loading modal. If Pixi can't start (no
// WebGL, an asset that won't load), the loading modal has no close button:
// show an alert instead, which leaves the header, and so Save, in reach.
async function showTimeline(build: () => Promise<void> = buildTimeline) {
  modalMessage.value = 'scripter_view.initializing';
  showModal.value = ModalType.INTERRUPT;
  try {
    await build();
    showModal.value = ModalType.CLOSE_ALL;
  } catch (err) {
    console.error(
      'ScripterView: the timeline could not be built',
      { scriptId: scripterStore.script?.id },
      err,
    );
    showError('scripter_view.timeline_failed', {
      reason: err instanceof Error ? err.message : String(err),
    });
  }
}

function eventModalClose() {
  showModal.value = ModalType.CLOSE_ALL;
  selectedScriptEvent.value = null;
}

function confirm() {
  modalAction.value();
  showModal.value = ModalType.CLOSE_ALL;
}

onMounted(async () => {
  if (!route.params.id) {
    scriptLoadFailed.value = true;
    showError('No script ID provided.');
    return;
  }

  console.log(`Loading script with ID: ${route.params.id}`);

  if (route.params.id === '0') {
    scripterStore.createNewScript();
    // not awaited, and not buildTimeline(): a new script has nothing to draw
    await showTimeline(async () => {
      await scripter.value?.initializePixi([]);
    });
    return;
  }

  const result = await scripterStore.loadScripterData(route.params.id as string);

  if (!result.success) {
    scriptLoadFailed.value = true;
    showError(`Failed to load script: ${result.error}`);
    return;
  }

  if (scripterStore.brokenChannels.length > 0) {
    repairing.value = true;
    showModal.value = ModalType.CLOSE_ALL;
    return;
  }

  await showTimeline();
});
</script>

<template>
  <AstrosLayout>
    <template v-slot:main>
      <!-- On brokenChannels, not repairing: a Cancel leaves the broken script
           in the store until the next load, which lets go of it first. -->
      <div v-if="scripterStore.script && scripterStore.brokenChannels.length === 0">
        <!-- One row; below lg, where the name would be cut short, two: the
             description goes under the name, and the badge under the buttons. -->
        <div
          class="m-8 mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 lg:flex"
        >
          <div class="text-2xl font-bold lg:w-1/4 lg:shrink-0">
            <input
              v-model="scripterStore.script.scriptName"
              class="bg-transparent border border-gray-400 focus:outline-none w-full"
              :placeholder="$t('scripter_view.script_name')"
              :aria-label="$t('scripter_view.script_name')"
            />
          </div>
          <div class="col-start-1 row-start-2 grow text-2xl flex items-center gap-2">
            <input
              v-model="scripterStore.script.description"
              class="bg-transparent border border-gray-400 focus:outline-none w-full"
              :aria-label="$t('description')"
            />
          </div>
          <!-- Here before the badge, so a screen reader hears it appear (but
               not after a repair, which brings the whole header). In the one
               row, the margins cancel its gap while it's empty. -->
          <div
            role="status"
            class="col-start-2 row-start-2 justify-self-center lg:-ml-4"
          >
            <span
              v-if="scripterStore.isDirty"
              class="badge badge-warning whitespace-nowrap lg:ml-4"
              data-testid="unsaved-badge"
            >
              {{ $t('scripter_view.unsaved') }}
            </span>
          </div>
          <div class="col-start-2 row-start-1 flex gap-4">
            <AstrosWriteButton
              class="btn w-24 btn-primary"
              @click="saveScript"
            >
              {{ $t('save') }}
            </AstrosWriteButton>
            <AstrosWriteButton
              class="btn w-24 btn-primary"
              @click="scriptTest"
            >
              {{ $t('test') }}
            </AstrosWriteButton>
          </div>
        </div>
      </div>
      <AstrosPixiView
        ref="scripter"
        @add-channel="addChannel"
        @remove-channel="removeChannel"
        @swap-channel="swapChannel"
        @test-channel="testChannel"
        @add-event="addEvent"
        @remove-event="removeEvent"
        @edit-event="editEvent"
        @event-menu="openEventMenu"
      />
      <AstrosScriptEventMenu
        v-if="eventMenu"
        :key="`${eventMenu.event.id}:${eventMenu.x}:${eventMenu.y}`"
        :x="eventMenu.x"
        :y="eventMenu.y"
        @copy="openCopyDialog"
        @close="closeEventMenu"
      />

      <AstrosInterruptModal
        v-if="showModal === ModalType.INTERRUPT"
        @close="showModal = ModalType.CLOSE_ALL"
        :message="modalMessage"
      />
      <AstrosScriptRepairWizard
        v-if="repairing && scripterStore.script"
        :script-name="scripterStore.script.scriptName"
        :channels="scripterStore.brokenChannels"
        :targets-for="scripterStore.repairTargets"
        @apply="applyRepairs"
        @cancel="cancelRepairs"
      />
      <AstrosAlertModal
        v-if="showModal === ModalType.ERROR"
        @close="alertClose"
        :message="modalMessage"
        :title="modalTitle"
        :reason="modalReason"
      />
      <AstrosConfirmModal
        v-if="showModal === ModalType.CONFIRM"
        :on-close="() => (showModal = ModalType.CLOSE_ALL)"
        :on-confirm="confirm"
        :message="modalMessage"
      />
      <AstrosAddChannelModal
        v-if="showModal === ModalType.ADD_CHANNEL"
        @close="showModal = ModalType.CLOSE_ALL"
        @add-channel="doAddChannel"
      />
      <AstrosChannelSwapModal
        v-if="showModal === ModalType.SWAP_CHANNEL"
        @close="showModal = ModalType.CLOSE_ALL"
        @confirm="doSwapChannel"
        :current-channel="selectedChannelId"
        :channel-type="selectedChannelType"
      />

      <AstrosCopyEventModal
        v-if="showModal === ModalType.COPY_EVENT && copySource"
        :channel-name="copySource.channelName"
        :time="copySource.time"
        :end-time="copySource.event.endTime ?? null"
        :targets="copySource.targets"
        @copy="doCopyEvent"
        @close="closeCopyDialog"
      />

      <AstrosScriptTestModal
        v-if="showModal === ModalType.SCRIPT_TEST && scripterStore.script"
        @close="showModal = ModalType.CLOSE_ALL"
        :script-id="scripterStore.script.id"
      />

      <AstrosGpioEventModal
        v-if="showModal === ModalType.GPIO_EVENT && selectedScriptEvent"
        v-model:script-event="selectedScriptEvent"
        @close="eventModalClose"
        @save="doAddEvent"
        @remove="doRemoveEvent"
        :mode="modalMode"
        :channel-events="selectedChannelEvents"
      />
      <AstrosHumanCyborgModal
        v-if="showModal === ModalType.HCR_EVENT && selectedScriptEvent"
        v-model:script-event="selectedScriptEvent"
        @close="eventModalClose"
        @save="doAddEvent"
        @remove="doRemoveEvent"
        :mode="modalMode"
      />
      <AstrosI2cEventModal
        v-if="showModal === ModalType.I2C_EVENT && selectedScriptEvent"
        v-model:script-event="selectedScriptEvent"
        @close="eventModalClose"
        @save="doAddEvent"
        @remove="doRemoveEvent"
        :mode="modalMode"
      />
      <AstrosKangarooEventModal
        v-if="showModal === ModalType.KANGAROO_EVENT && selectedScriptEvent"
        v-model:script-event="selectedScriptEvent"
        @close="eventModalClose"
        @save="doAddEvent"
        @remove="doRemoveEvent"
        :mode="modalMode"
        :kangaroo="{
          id: '',
          ch1Name: 'ch 1',
          ch2Name: 'ch 2',
        }"
      />
      <AstrosServoEventModal
        v-if="showModal === ModalType.SERVO_EVENT && selectedScriptEvent"
        v-model:script-event="selectedScriptEvent"
        @close="eventModalClose"
        @save="doAddEvent"
        @remove="doRemoveEvent"
        :mode="modalMode"
        :channel-events="selectedChannelEvents"
      />
      <AstrosUartEventModal
        v-if="showModal === ModalType.UART_EVENT && selectedScriptEvent"
        v-model:script-event="selectedScriptEvent"
        @close="eventModalClose"
        @save="doAddEvent"
        @remove="doRemoveEvent"
        :mode="modalMode"
      />
    </template>
  </AstrosLayout>
</template>
