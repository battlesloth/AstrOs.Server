<script setup lang="ts">
import { ref, computed, nextTick, useTemplateRef } from 'vue';
import { ModuleSubType } from '@/enums/modules/ModuleSubType';
import {
  type GpioEvent,
  type MaestroEvent,
  type RandomGpioEvent,
  type RandomMaestroEvent,
} from '@/models';
import type { ScriptEvent } from '@/models/scripts/scriptEvent';
import { ModalMode } from '@/enums';
import { SpanFieldError, type TimedEvent } from '@/utils/spanRules';
import { useRandomSpanForm, type SavedSpan } from '@/composables/useRandomSpanForm';
import { spanErrorKey } from './randomSpanFields/spanMessages';
import type { NumberInput } from './randomSpanFields/types';
import AstrosEventModeSwitch from './eventModeSwitch/AstrosEventModeSwitch.vue';
import AstrosRandomSpanFields from './randomSpanFields/AstrosRandomSpanFields.vue';

const scriptEvent = defineModel<ScriptEvent>('scriptEvent', { required: true });

const props = withDefaults(
  defineProps<{
    mode?: ModalMode;
    // The channel's events, for the span checks. The edited event may be
    // among them: every check skips it by id. Required, since leaving it out
    // would turn every check off.
    channelEvents: TimedEvent[];
  }>(),
  {
    mode: ModalMode.ADD,
  },
);

const emit = defineEmits<{
  (e: 'save', originalTime: number): void;
  (e: 'remove', originalTime: number): void;
  (e: 'close'): void;
}>();

// Constants
const maxTime = 600;

// Local state
const state = ref(0);
const eventTime = ref<NumberInput>(0);
const originalEventTime = ref(0);
const originalTime = ref(0);
const originalEndTime = ref<number | null>(null);
const originalEvent = ref<unknown>(null);
const errorMessage = ref('');

const showRemoveButton = computed(() => props.mode === ModalMode.EDIT);
const isTest = computed(() => props.mode === ModalMode.TEST);
const timeInput = useTemplateRef<HTMLInputElement>('timeInput');
const randomFields = useTemplateRef<InstanceType<typeof AstrosRandomSpanFields>>('randomFields');

const {
  isRandom,
  form,
  randomUnavailable,
  pointOverlaps,
  errors,
  hint,
  loadSpan,
  chooseRandom,
  chooseSingle,
  savedSpan,
  singleSaveTime,
} = useRandomSpanForm({
  kind: 'gpio',
  events: () => (isTest.value ? [] : props.channelEvents),
  eventId: () => scriptEvent.value.id,
  singleTime: () => eventTime.value,
});

const saveDisabled = computed(() => (isRandom.value ? savedSpan() === null : pointOverlaps.value));

const overlapMessageKey = spanErrorKey('gpio', SpanFieldError.OverlapsEvent);

// Initialized in setup, not onMounted, so an existing span opens in Random
// without first drawing the Single form.
const initializeValues = () => {
  // Store original state for reverting
  originalTime.value = scriptEvent.value.time;
  originalEndTime.value = scriptEvent.value.endTime;
  originalEvent.value = JSON.parse(JSON.stringify(scriptEvent.value.event));

  // Initialize state based on scriptEvent. A span's payload has no state:
  // Single mode starts from Low if it is switched back.
  if (scriptEvent.value.event === undefined || scriptEvent.value.endTime != null) {
    state.value = 0;
  } else if (scriptEvent.value.moduleSubType === ModuleSubType.GENERIC_GPIO) {
    const temp = scriptEvent.value.event as GpioEvent;
    state.value = temp.setHigh ? 1 : 0;
  } else if (scriptEvent.value.moduleSubType === ModuleSubType.MAESTRO) {
    const temp = scriptEvent.value.event as MaestroEvent;
    state.value = temp.position >= 1500 ? 1 : 0;
  }

  originalEventTime.value = scriptEvent.value.time;
  eventTime.value = scriptEvent.value.time;

  if (scriptEvent.value.endTime != null && !isTest.value) {
    loadSpan(scriptEvent.value);
  }
};

initializeValues();

async function onModeChange(random: boolean) {
  errorMessage.value = '';
  if (random) {
    if (!chooseRandom()) return;
    await nextTick();
    randomFields.value?.focusFirst();
  } else {
    eventTime.value = chooseSingle();
    await nextTick();
    timeInput.value?.focus();
  }
}

// The span payload for the channel's sub-type; null for one with no span.
const spanPayload = (span: SavedSpan): RandomGpioEvent | RandomMaestroEvent | null => {
  switch (scriptEvent.value.moduleSubType) {
    case ModuleSubType.GENERIC_GPIO:
      return { minGapMs: span.minGapMs, maxGapMs: span.maxGapMs };
    case ModuleSubType.MAESTRO:
      return {
        // channel will be set when persisting the event to the DB
        channel: -1,
        isServo: false,
        minGapMs: span.minGapMs,
        maxGapMs: span.maxGapMs,
        minPos: 0,
        maxPos: 0,
        minMove: 0,
        maxMove: null,
        speed: 0,
        acceleration: 0,
      };
    default:
      return null;
  }
};

const saveSpan = () => {
  const span = savedSpan();
  if (span === null) return;

  // Chosen before anything is written, so an unknown sub-type changes nothing.
  const data = spanPayload(span);
  if (data === null) {
    console.error(
      `AstrosGpioEventModal: no span payload for sub-type ${scriptEvent.value.moduleSubType}`,
    );
    return;
  }

  scriptEvent.value.time = span.time;
  scriptEvent.value.endTime = span.endTime;
  scriptEvent.value.event = data;
  emit('save', originalEventTime.value);
};

const addEvent = () => {
  if (isRandom.value) {
    saveSpan();
    return;
  }

  if (pointOverlaps.value) return;

  // Judged as typed, so 600.01–600.04 s is refused rather than snapped to 600.
  if (+eventTime.value > maxTime) {
    errorMessage.value = `Event time cannot be larger than ${maxTime} seconds`;
    return;
  }

  scriptEvent.value.time = singleSaveTime();
  scriptEvent.value.endTime = null;

  if (scriptEvent.value.moduleSubType === ModuleSubType.GENERIC_GPIO) {
    scriptEvent.value.event = { setHigh: state.value === 1 };
  } else if (scriptEvent.value.moduleSubType === ModuleSubType.MAESTRO) {
    scriptEvent.value.event = {
      channel: -1,
      isServo: false,
      position: state.value === 1 ? 2500 : 500,
      speed: 0,
      acceleration: 0,
    };
  }

  emit('save', originalEventTime.value);
};

const removeEvent = () => {
  emit('remove', originalEventTime.value);
};

const closeModal = () => {
  // Revert changes if in edit mode
  if (props.mode === ModalMode.EDIT) {
    scriptEvent.value.time = originalTime.value;
    scriptEvent.value.endTime = originalEndTime.value;
    scriptEvent.value.event = JSON.parse(JSON.stringify(originalEvent.value));
  }
  emit('close');
};
</script>

<template>
  <dialog class="modal modal-open">
    <div class="modal-box w-100 max-w-md">
      <h1 class="text-2xl font-bold mb-4">{{ $t('modals.gpio_event.title') }}</h1>

      <div class="py-4 flex flex-row">
        <div class="grow"></div>
        <div class="w-75">
          <AstrosEventModeSwitch
            v-if="!isTest"
            class="mb-4"
            kind="gpio"
            :random="isRandom"
            :random-disabled="randomUnavailable"
            @update:random="onModeChange"
          />

          <AstrosRandomSpanFields
            v-if="isRandom"
            ref="randomFields"
            v-model:form="form"
            kind="gpio"
            :errors="errors"
            :hint="hint"
          />

          <template v-else>
            <div
              class="mb-2"
              v-if="mode !== ModalMode.TEST"
            >
              <label
                for="time"
                class="block w-full mb-0.5 text-lg"
                >{{ $t('modals.gpio_event.event_time') }}</label
              >
              <input
                id="time"
                ref="timeInput"
                v-model.number="eventTime"
                type="number"
                step="0.1"
                placeholder="Time"
                class="input input-bordered w-full text-lg h-9"
                :class="{ 'input-error': pointOverlaps }"
                :aria-invalid="pointOverlaps"
                :aria-describedby="pointOverlaps ? 'time-error' : undefined"
              />
              <p
                v-if="pointOverlaps"
                id="time-error"
                role="alert"
                class="text-error text-sm mt-1"
              >
                {{ $t(overlapMessageKey) }}
              </p>
            </div>

            <div class="mb-2">
              <label
                for="state-select"
                class="block w-full mb-0.5 text-lg"
                >{{ $t('modals.gpio_event.state') }}</label
              >
              <select
                id="state-select"
                v-model.number="state"
                :aria-label="$t('modals.gpio_event.state')"
                class="select select-bordered w-full text-2xl mt-2"
              >
                <option :value="0">{{ $t('modals.gpio_event.low') }}</option>
                <option :value="1">{{ $t('modals.gpio_event.high') }}</option>
              </select>
            </div>
          </template>

          <div
            v-if="errorMessage"
            class="text-center text-error text-lg"
          >
            {{ errorMessage }}
          </div>
        </div>
        <div class="grow"></div>
      </div>

      <div class="modal-action justify-center mt-5">
        <button
          class="btn btn-primary w-24 text-lg"
          data-testid="save-button"
          :disabled="saveDisabled"
          @click="addEvent"
        >
          {{ mode !== ModalMode.TEST ? $t('save') : $t('test') }}
        </button>
        <button
          v-if="showRemoveButton"
          class="btn btn-error w-24 text-lg"
          data-testid="remove-button"
          @click="removeEvent"
        >
          {{ $t('remove') }}
        </button>
        <button
          class="btn w-24 text-lg"
          data-testid="close-button"
          @click="closeModal"
        >
          {{ $t('close') }}
        </button>
      </div>
    </div>
    <form
      method="dialog"
      class="modal-backdrop"
      @click="closeModal"
    >
      <button>{{ $t('close') }}</button>
    </form>
  </dialog>
</template>
