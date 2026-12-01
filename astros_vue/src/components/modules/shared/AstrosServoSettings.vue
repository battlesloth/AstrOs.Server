<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import { RELEASE_MS_DEFAULT, RELEASE_MS_MAX, RELEASE_MS_MIN } from '@/constants/maestro';
import { msToSecondsText, releaseMsProblem, secondsTextToMs } from '@/utils/maestroReleaseMs';
import { reportInvalidField } from '@/composables/useInvalidFields';

const props = defineProps({
  testId: {
    type: String,
    required: true,
  },
  enabled: {
    type: Boolean,
    default: false,
  },
  name: {
    type: String,
    default: '',
  },
  invert: {
    type: Boolean,
    default: false,
  },
  isServo: {
    type: Boolean,
    default: false,
  },
  minPulse: {
    type: Number,
    default: 500,
  },
  maxPulse: {
    type: Number,
    default: 2500,
  },
  homePosition: {
    type: Number,
    default: 1500,
  },
  // whole ms; shown as seconds with one decimal, typed seconds round to whole ms
  releaseMs: {
    type: Number,
    default: RELEASE_MS_DEFAULT,
  },
});

const emit = defineEmits<{
  'update:name': [value: string];
  'update:invert': [value: boolean];
  'update:minPulse': [value: number];
  'update:maxPulse': [value: number];
  'update:homePosition': [value: number];
  'update:releaseMs': [value: number];
}>();

const typeLabel = computed(() => (props.isServo ? 'servo.inverted' : 'servo.default_high'));

const nameModel = computed({
  get: () => props.name,
  set: (value) => emit('update:name', value),
});

const invertModel = computed({
  get: () => props.invert,
  set: (value) => emit('update:invert', value),
});

const minPulseModel = computed({
  get: () => props.minPulse,
  set: (value) => emit('update:minPulse', value),
});

const maxPulseModel = computed({
  get: () => props.maxPulse,
  set: (value) => emit('update:maxPulse', value),
});

const homePositionModel = computed({
  get: () => props.homePosition,
  set: (value) => emit('update:homePosition', value),
});

// Ids for the label, help and error links. Two Maestros in one location give
// their channels the same testId, so these come from useId instead.
const releaseId = useId();
const releaseRange = {
  min: msToSecondsText(RELEASE_MS_MIN),
  max: msToSecondsText(RELEASE_MS_MAX),
};

// The field keeps the text as typed. A value reaches the model only when the
// edit is committed (`change`: blur or Enter, which comes before a click on
// Save) and is in range, so out-of-range text never does, nor an in-range
// prefix typed on the way to it ("120" on the way to "120.1"). Blur commits
// too, since editing back to the text last committed (or held on focus)
// fires no `change`, and the error must come back for it. Only edited text
// is committed: the shown text has one decimal, so re-reading an unedited
// "1.3" would round a stored 1250 to 1300.
const releaseText = ref(msToSecondsText(props.releaseMs));
const releaseInvalid = ref(false);
let releaseEdited = false;
let lastEmittedReleaseMs: number | null = null;
// The Modules page blocks Save while this shows an error.
reportInvalidField(releaseInvalid);

function inRangeMs(text: string): number | null {
  const ms = secondsTextToMs(text);
  return ms !== null && releaseMsProblem(ms) === null ? ms : null;
}

function showReleaseMs(ms: number) {
  lastEmittedReleaseMs = null;
  releaseText.value = msToSecondsText(ms);
  releaseInvalid.value = false;
  releaseEdited = false;
}

watch(
  () => props.releaseMs,
  (ms) => {
    // The parent echoing our own emit: keep the text as typed ("1.25", not "1.3").
    if (ms === lastEmittedReleaseMs) return;
    showReleaseMs(ms);
  },
);

// Hidden (digital or disabled): drop any typed text, so the field shows the
// kept value when it comes back.
watch(
  () => props.enabled && props.isServo,
  (shown) => {
    if (!shown) showReleaseMs(props.releaseMs);
  },
);

function onReleaseInput(event: Event) {
  releaseText.value = (event.target as HTMLInputElement).value;
  releaseEdited = true;
  // The error shows on commit and clears as soon as the text is valid.
  if (releaseInvalid.value && inRangeMs(releaseText.value) !== null) {
    releaseInvalid.value = false;
  }
}

function onReleaseChange() {
  // Unedited and valid: nothing to commit. An error re-checks, so it stays.
  if (!releaseEdited && !releaseInvalid.value) return;
  releaseEdited = false;
  const ms = inRangeMs(releaseText.value);
  if (ms === null) {
    releaseInvalid.value = true;
    return;
  }
  releaseInvalid.value = false;
  if (ms === props.releaseMs) return;
  lastEmittedReleaseMs = ms;
  emit('update:releaseMs', ms);
}
</script>

<template>
  <div
    v-if="enabled"
    class="flex flex-wrap gap-4"
  >
    <!-- First Row: Name and Type -->
    <div class="flex items-center gap-4 min-w-87.5 grow">
      <div class="grow">
        <input
          :data-testid="`${testId}-name`"
          v-model="nameModel"
          :placeholder="$t('servo.name')"
          class="input input-bordered input-sm w-full"
        />
      </div>
      <div class="form-control">
        <label class="label cursor-pointer gap-2">
          <span class="label-text">{{ $t(typeLabel) }}</span>
          <input
            type="checkbox"
            :data-testid="`${testId}-invert-cbx`"
            v-model="invertModel"
            class="checkbox checkbox-sm"
          />
        </label>
      </div>
    </div>

    <!-- Second Row: Servo Settings (only if isServo); wraps on narrow screens -->
    <div
      v-if="isServo"
      class="flex flex-wrap items-start gap-x-4 gap-y-2 min-w-87.5 grow"
    >
      <div class="flex items-center gap-2">
        <span class="text-sm">{{ $t('servo.min_pulse') }}</span>
        <input
          :data-testid="`${testId}-minPulse`"
          v-model.number="minPulseModel"
          type="number"
          placeholder="500"
          class="input input-bordered input-sm w-16 text-center"
        />
      </div>
      <div class="grow"></div>
      <div class="flex items-center gap-2">
        <span class="text-sm">{{ $t('servo.max_pulse') }}</span>
        <input
          :data-testid="`${testId}-maxPulse`"
          v-model.number="maxPulseModel"
          type="number"
          placeholder="2500"
          class="input input-bordered input-sm w-16 text-center"
        />
      </div>
      <div class="grow"></div>
      <div class="flex items-center gap-2">
        <span class="text-sm">{{ $t('servo.home_position') }}</span>
        <input
          :data-testid="`${testId}-homePosition`"
          v-model.number="homePositionModel"
          type="number"
          placeholder="1500"
          class="input input-bordered input-sm w-16 text-center"
        />
      </div>
      <div class="grow"></div>
      <!-- The release field and its error, stacked so the error sits under
           the field. The help text is the browser's own tooltip (`title`):
           the channel list scrolls inside collapsing panels, which clip CSS
           tooltips. The sr-only copy is what aria-describedby reads. -->
      <div class="flex flex-col gap-1">
        <div
          class="flex items-center gap-2"
          :title="$t('servo.release_help')"
        >
          <label
            :for="releaseId"
            class="text-sm cursor-help"
          >
            {{ $t('servo.release_after') }}
          </label>
          <input
            :id="releaseId"
            :data-testid="`${testId}-releaseMs`"
            :value="releaseText"
            type="number"
            inputmode="decimal"
            :min="releaseRange.min"
            :max="releaseRange.max"
            step="0.1"
            :aria-describedby="
              releaseInvalid ? `${releaseId}-help ${releaseId}-error` : `${releaseId}-help`
            "
            :aria-invalid="releaseInvalid"
            class="input input-bordered input-sm w-20 text-center"
            :class="{ 'input-error': releaseInvalid }"
            @input="onReleaseInput"
            @change="onReleaseChange"
            @blur="onReleaseChange"
          />
          <span
            :id="`${releaseId}-help`"
            class="sr-only"
          >
            {{ $t('servo.release_help') }}
          </span>
        </div>
        <p
          v-if="releaseInvalid"
          :id="`${releaseId}-error`"
          :data-testid="`${testId}-releaseMs-error`"
          role="alert"
          class="text-error text-xs"
        >
          {{ $t('servo.release_range_error', releaseRange) }}
        </p>
      </div>
    </div>
  </div>
</template>
