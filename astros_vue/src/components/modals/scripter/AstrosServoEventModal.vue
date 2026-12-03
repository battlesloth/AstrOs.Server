<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue';
import type { MaestroEvent, RandomMaestroEvent, ScriptEvent } from '@/models';
import { ModalMode, ModuleSubType } from '@/enums';
import { SpanFieldError, type TimedEvent } from '@/utils/spanRules';
import { useRandomSpanForm } from '@/composables/useRandomSpanForm';
import { spanErrorKey } from './randomSpanFields/spanMessages';
import type { NumberInput } from './randomSpanFields/types';
import AstrosEventModeSwitch from './eventModeSwitch/AstrosEventModeSwitch.vue';
import AstrosRandomSpanFields from './randomSpanFields/AstrosRandomSpanFields.vue';

const scriptEvent = defineModel<ScriptEvent>('scriptEvent', { required: true });

export interface ServoEventModalProps {
  mode?: ModalMode;
  maxTime?: number;
  // The channel's events, for the span checks. The edited event may be
  // among them: every check skips it by id. Required, since leaving it out
  // would turn every check off.
  channelEvents: TimedEvent[];
}

const props = withDefaults(defineProps<ServoEventModalProps>(), {
  mode: ModalMode.ADD,
  maxTime: 600,
});

const emit = defineEmits<{
  (e: 'save', originalTime: number): void;
  (e: 'remove', originalTime: number): void;
  (e: 'close'): void;
}>();

const originalEventTime = ref(0);
const originalTime = ref(0);
const originalEndTime = ref<number | null>(null);
const originalEvent = ref<unknown>(null);
const eventTime = ref<NumberInput>(0);
const speed = ref(1);
const position = ref(0);
const acceleration = ref(0);
const errorMessage = ref('');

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
  kind: 'servo',
  events: () => (isTest.value ? [] : props.channelEvents),
  eventId: () => scriptEvent.value.id,
  singleTime: () => eventTime.value,
});

const saveDisabled = computed(() => (isRandom.value ? savedSpan() === null : pointOverlaps.value));

// Initialize values from scriptEvent
const initializeValues = () => {
  // Store original state for reverting
  originalTime.value = scriptEvent.value.time;
  originalEndTime.value = scriptEvent.value.endTime;
  originalEvent.value = JSON.parse(JSON.stringify(scriptEvent.value.event));

  if (scriptEvent.value.event === undefined || scriptEvent.value.endTime != null) {
    // A span's payload has no position: Single mode starts from the usual
    // defaults if it is switched back.
    position.value = 0;
    speed.value = 0;
    acceleration.value = 0;
  } else if (scriptEvent.value.moduleSubType === ModuleSubType.MAESTRO) {
    const temp = scriptEvent.value.event as MaestroEvent;
    position.value = temp.position;
    speed.value = temp.speed;
    acceleration.value = temp.acceleration;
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

// Validate position (-1 to 100)
const validatePosition = () => {
  if (position.value < -1) position.value = -1;
  if (position.value > 100) position.value = 100;
};

// Validate speed (0 to 255)
const validateSpeed = () => {
  if (speed.value < 0) speed.value = 0;
  if (speed.value > 255) speed.value = 255;
};

// Validate acceleration (0 to 255)
const validateAcceleration = () => {
  if (acceleration.value < 0) acceleration.value = 0;
  if (acceleration.value > 255) acceleration.value = 255;
};

const saveSpan = () => {
  const span = savedSpan();
  if (span === null) return;

  const data: RandomMaestroEvent = {
    // channel will be set when persisting the event to the DB
    channel: -1,
    isServo: true,
    minGapMs: span.minGapMs,
    maxGapMs: span.maxGapMs,
    minPos: span.minPos,
    maxPos: span.maxPos,
    minMove: span.minMove,
    maxMove: span.maxMove,
    speed: span.speed,
    acceleration: span.acceleration,
  };

  scriptEvent.value.time = span.time;
  scriptEvent.value.endTime = span.endTime;
  scriptEvent.value.event = data;
  emit('save', originalEventTime.value);
};

const saveEvent = () => {
  errorMessage.value = '';

  if (isRandom.value) {
    saveSpan();
    return;
  }

  if (pointOverlaps.value) return;

  // Judged as typed, so 600.01–600.04 s is refused rather than snapped to 600.
  if (+eventTime.value > props.maxTime) {
    errorMessage.value = `Event time cannot be larger than ${props.maxTime} seconds`;
    return;
  }

  scriptEvent.value.time = singleSaveTime();
  scriptEvent.value.endTime = null;

  if (scriptEvent.value.moduleSubType === ModuleSubType.MAESTRO) {
    const data: MaestroEvent = {
      // channel will be set when persisting the event to the DB
      channel: -1,
      isServo: true,
      position: position.value,
      speed: speed.value,
      acceleration: acceleration.value,
    };

    scriptEvent.value.event = data;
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

const overlapMessageKey = spanErrorKey('servo', SpanFieldError.OverlapsEvent);
</script>

<template>
  <dialog class="modal modal-open">
    <div class="modal-box max-w-md">
      <h3 class="text-lg font-bold mb-4">{{ $t('modals.servo_event.title') }}</h3>

      <div class="space-y-4">
        <AstrosEventModeSwitch
          v-if="!isTest"
          kind="servo"
          :random="isRandom"
          :random-disabled="randomUnavailable"
          @update:random="onModeChange"
        />

        <AstrosRandomSpanFields
          v-if="isRandom"
          ref="randomFields"
          v-model:form="form"
          kind="servo"
          :errors="errors"
          :hint="hint"
        />

        <template v-else>
          <div v-if="mode !== ModalMode.TEST">
            <label
              for="time"
              class="label"
            >
              <span class="label-text">{{ $t('modals.servo_event.event_time') }}</span>
            </label>
            <input
              id="time"
              ref="timeInput"
              v-model.number="eventTime"
              type="number"
              step="0.1"
              placeholder="Time"
              class="input input-bordered w-full"
              :class="{ 'input-error': pointOverlaps }"
              :aria-invalid="pointOverlaps"
              :aria-describedby="pointOverlaps ? 'time-error' : undefined"
            />
            <p
              v-if="pointOverlaps"
              id="time-error"
              role="alert"
              class="text-error text-xs mt-1"
            >
              {{ $t(overlapMessageKey) }}
            </p>
          </div>

          <div>
            <label
              for="position"
              class="label"
            >
              <span class="label-text">{{ $t('modals.servo_event.position') }}</span>
            </label>
            <input
              id="position"
              v-model.number="position"
              type="number"
              min="-1"
              max="100"
              placeholder="Position"
              class="input input-bordered w-full"
              @change="validatePosition"
            />
          </div>

          <div>
            <label
              for="speed"
              class="label"
            >
              <span class="label-text">{{ $t('modals.servo_event.speed') }}</span>
            </label>
            <input
              id="speed"
              v-model.number="speed"
              type="number"
              min="0"
              max="255"
              placeholder="Speed"
              class="input input-bordered w-full"
              @change="validateSpeed"
            />
          </div>

          <div>
            <label
              for="acceleration"
              class="label"
            >
              <span class="label-text">{{ $t('modals.servo_event.acceleration') }}</span>
            </label>
            <input
              id="acceleration"
              v-model.number="acceleration"
              type="number"
              min="0"
              max="255"
              placeholder="Acceleration"
              class="input input-bordered w-full"
              @change="validateAcceleration"
            />
          </div>
        </template>

        <div
          v-if="errorMessage"
          class="text-error text-sm"
        >
          {{ errorMessage }}
        </div>
      </div>

      <div class="modal-action">
        <button
          class="btn btn-primary"
          data-testid="save-button"
          :disabled="saveDisabled"
          @click="saveEvent"
        >
          {{ mode !== ModalMode.TEST ? $t('save') : $t('test') }}
        </button>
        <button
          v-if="mode === ModalMode.EDIT"
          class="btn btn-error"
          @click="removeEvent"
        >
          {{ $t('remove') }}
        </button>
        <button
          class="btn"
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
