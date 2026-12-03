<script setup lang="ts">
import { computed } from 'vue';
import type { SpanKind } from '@/utils/spanRules';
import { spanGroupKey } from '../randomSpanFields/spanMessages';

// The Single / Random switch at the top of the servo and GPIO event dialogs
// (T-022). A radio group: each radio is visually hidden behind its label,
// which is drawn as a button and shows the radio's keyboard focus.

const random = defineModel<boolean>('random', { required: true });

const props = withDefaults(
  defineProps<{
    kind: SpanKind;
    // No room for a span at the Single time: Random can't be chosen.
    randomDisabled?: boolean;
  }>(),
  { randomDisabled: false },
);

const group = computed(() => spanGroupKey(props.kind));
const idPrefix = computed(() => `${props.kind}-event-mode`);
const showError = computed(() => props.randomDisabled && !random.value);
</script>

<template>
  <fieldset class="astros-event-mode-switch flex flex-col items-center gap-1">
    <legend class="sr-only">{{ $t(`${group}.mode_label`) }}</legend>
    <div class="flex">
      <input
        :id="`${idPrefix}-single`"
        v-model="random"
        type="radio"
        :name="idPrefix"
        :value="false"
        :aria-describedby="showError ? `${idPrefix}-error` : undefined"
        class="peer/single sr-only"
      />
      <label
        :for="`${idPrefix}-single`"
        class="btn btn-sm w-24 rounded-r-none peer-focus-visible/single:outline-2 peer-focus-visible/single:outline-offset-2 peer-focus-visible/single:outline-primary"
        :class="{ 'btn-primary': !random }"
      >
        {{ $t(`${group}.mode_single`) }}
      </label>
      <input
        :id="`${idPrefix}-random`"
        v-model="random"
        type="radio"
        :name="idPrefix"
        :value="true"
        :disabled="randomDisabled && !random"
        :aria-describedby="showError ? `${idPrefix}-error` : undefined"
        class="peer/random sr-only"
      />
      <label
        :for="`${idPrefix}-random`"
        class="btn btn-sm w-24 rounded-l-none peer-focus-visible/random:outline-2 peer-focus-visible/random:outline-offset-2 peer-focus-visible/random:outline-primary"
        :class="{ 'btn-primary': random, 'btn-disabled': randomDisabled && !random }"
      >
        {{ $t(`${group}.mode_random`) }}
      </label>
    </div>
    <p
      v-if="showError"
      :id="`${idPrefix}-error`"
      role="alert"
      class="text-error text-sm text-center"
    >
      {{ $t(`${group}.no_room`) }}
    </p>
  </fieldset>
</template>
