<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { SpanFieldError, TIMELINE_END_S, type SpanKind } from '@/utils/spanRules';
import { gapFloorS } from '@/composables/useRandomSpanForm';
import { spanErrorKey, spanGroupKey } from './spanMessages';
import type { RandomSpanForm, RandomSpanHint } from './types';

// The Random fields of the servo and GPIO event dialogs (T-022): the times,
// the gaps and, for a servo, the positions, moves and speed range (T-032;
// a span's acceleration is always 0, so it has no field).
// Each error from validateSpan shows under its field, or under its row when
// it is about both fields of the row.

const form = defineModel<RandomSpanForm>('form', { required: true });

const props = defineProps<{
  kind: SpanKind;
  errors: SpanFieldError[];
  hint: RandomSpanHint | null;
}>();

const { t } = useI18n();
const root = useTemplateRef<HTMLElement>('root');

// Where a code shows: a field's slot, or a row's.
type ErrorSlot =
  | 'start'
  | 'end'
  | 'times'
  | 'min-gap'
  | 'max-gap'
  | 'position'
  | 'min-move'
  | 'max-move'
  | 'speed';

const ERROR_SLOT: Record<SpanFieldError, ErrorSlot> = {
  [SpanFieldError.StartOutOfRange]: 'start',
  [SpanFieldError.EndNotAfterStart]: 'end',
  [SpanFieldError.EndOutOfRange]: 'end',
  [SpanFieldError.SpanShorterThanMinGap]: 'min-gap',
  [SpanFieldError.MinGapBelowFloor]: 'min-gap',
  [SpanFieldError.MaxGapBelowMinGap]: 'max-gap',
  [SpanFieldError.MaxGapLongerThanSpan]: 'max-gap',
  [SpanFieldError.PositionRangeInvalid]: 'position',
  [SpanFieldError.MinMoveInvalid]: 'min-move',
  [SpanFieldError.MaxMoveInvalid]: 'max-move',
  [SpanFieldError.SpeedRangeInvalid]: 'speed',
  [SpanFieldError.OverlapsEvent]: 'times',
};

interface Field {
  id: string;
  model: keyof RandomSpanForm;
  label: string;
  step: string;
  min: number;
  max: number;
  slot?: ErrorSlot;
}

interface Row {
  // A row with a legend is a fieldset, and its legend names what the two
  // fields measure.
  legend?: string;
  slot?: ErrorSlot;
  fields: [Field, Field];
}

const group = computed(() => spanGroupKey(props.kind));

const rows = computed<Row[]>(() => {
  const g = group.value;
  const timeRows: Row[] = [
    {
      slot: 'times',
      fields: [
        timeField('span-start', 'start', `${g}.start`, 'start'),
        timeField('span-end', 'end', `${g}.end`, 'end'),
      ],
    },
    {
      legend: `${g}.gap_legend`,
      fields: [
        gapField('span-min-gap', 'minGapS', `${g}.min`, 'min-gap'),
        gapField('span-max-gap', 'maxGapS', `${g}.max`, 'max-gap'),
      ],
    },
  ];
  if (props.kind !== 'servo') return timeRows;

  return [
    ...timeRows,
    {
      legend: `${g}.position_legend`,
      slot: 'position',
      fields: [
        percentField('span-min-pos', 'minPos', `${g}.min`),
        percentField('span-max-pos', 'maxPos', `${g}.max`),
      ],
    },
    {
      legend: `${g}.move_legend`,
      fields: [
        percentField('span-min-move', 'minMove', `${g}.min`, 'min-move'),
        percentField('span-max-move', 'maxMove', `${g}.max_optional`, 'max-move'),
      ],
    },
    {
      legend: `${g}.speed_legend`,
      slot: 'speed',
      fields: [
        speedField('span-min-speed', 'minSpeed', `${g}.min`),
        speedField('span-max-speed', 'maxSpeed', `${g}.max`),
      ],
    },
  ];
});

function timeField(id: string, model: keyof RandomSpanForm, label: string, slot: ErrorSlot) {
  return { id, model, label, step: '0.1', min: 0, max: TIMELINE_END_S, slot };
}

function gapField(id: string, model: keyof RandomSpanForm, label: string, slot: ErrorSlot) {
  return { id, model, label, step: '0.01', min: 0, max: TIMELINE_END_S, slot };
}

function percentField(id: string, model: keyof RandomSpanForm, label: string, slot?: ErrorSlot) {
  return { id, model, label, step: '1', min: 0, max: 100, slot };
}

function speedField(id: string, model: keyof RandomSpanForm, label: string) {
  return { id, model, label, step: '1', min: 0, max: 255 };
}

function slotErrors(slot: ErrorSlot | undefined): SpanFieldError[] {
  return slot === undefined ? [] : props.errors.filter((code) => ERROR_SLOT[code] === slot);
}

function errorId(code: SpanFieldError): string {
  return `span-error-${code.toLowerCase().replace(/_/g, '-')}`;
}

// The errors an input is described by: its own and its row's.
function inputErrors(field: Field, row: Row): SpanFieldError[] {
  return [...slotErrors(field.slot), ...slotErrors(row.slot)];
}

function describedBy(field: Field, row: Row): string | undefined {
  const ids = inputErrors(field, row).map(errorId);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

const messageParams = computed(() => ({ max: TIMELINE_END_S, floor: gapFloorS(props.kind) }));

function message(code: SpanFieldError): string {
  return t(spanErrorKey(props.kind, code), messageParams.value);
}

const hintText = computed(() => {
  const hint = props.hint;
  if (hint === null) return '';
  const g = group.value;
  const counts =
    hint.min === hint.max
      ? t(`${g}.hint_exact`, { count: hint.min, length: hint.lengthS }, hint.min)
      : t(`${g}.hint`, { min: hint.min, max: hint.max, length: hint.lengthS });
  return hint.slow ? `${counts} ${t(`${g}.hint_slow`)}` : counts;
});

function focusFirst() {
  root.value?.querySelector<HTMLInputElement>('input')?.focus();
}

defineExpose({ focusFirst });
</script>

<template>
  <div
    ref="root"
    class="astros-random-span-fields space-y-3"
  >
    <component
      :is="row.legend ? 'fieldset' : 'div'"
      v-for="row in rows"
      :key="row.fields[0].id"
    >
      <legend
        v-if="row.legend"
        class="text-sm font-semibold mb-1"
      >
        {{ $t(row.legend) }}
      </legend>
      <div class="grid grid-cols-2 gap-x-3">
        <div
          v-for="field in row.fields"
          :key="field.id"
        >
          <label
            :for="field.id"
            class="label"
          >
            <span class="label-text">{{ $t(field.label) }}</span>
          </label>
          <input
            :id="field.id"
            v-model.number="form[field.model]"
            type="number"
            :step="field.step"
            :min="field.min"
            :max="field.max"
            class="input input-bordered w-full"
            :class="{ 'input-error': inputErrors(field, row).length > 0 }"
            :aria-invalid="inputErrors(field, row).length > 0"
            :aria-describedby="describedBy(field, row)"
          />
          <div :id="`${field.id}-errors`">
            <p
              v-for="code in slotErrors(field.slot)"
              :id="errorId(code)"
              :key="code"
              :data-code="code"
              role="alert"
              class="text-error text-xs mt-1"
            >
              {{ message(code) }}
            </p>
          </div>
        </div>
      </div>
      <div
        v-if="row.slot"
        :id="`span-${row.slot}-errors`"
      >
        <p
          v-for="code in slotErrors(row.slot)"
          :id="errorId(code)"
          :key="code"
          :data-code="code"
          role="alert"
          class="text-error text-xs mt-1"
        >
          {{ message(code) }}
        </p>
      </div>
    </component>
    <p
      v-if="hint"
      data-testid="span-hint"
      class="text-sm opacity-80"
    >
      {{ hintText }}
    </p>
  </div>
</template>
