<script setup lang="ts">
import { computed, onMounted, ref, useId } from 'vue';
import { useI18n } from 'vue-i18n';
import type { CopyTarget } from '@/models';
import { isSpanEvent, snapToGrid } from '@/utils/spanRules';
import type { CopyEventModalProps } from './types';

// Picks the channels an event is copied to (T-049). A channel the copy
// wouldn't fit on is listed, in red and with the reason, but can't be ticked.
const props = defineProps<CopyEventModalProps>();
const emit = defineEmits<{
  copy: [channelIds: string[]];
  close: [];
}>();

const { t } = useI18n();

const titleId = useId();
const rowId = useId();
const dialog = ref<HTMLDialogElement | null>(null);
const heading = ref<HTMLElement | null>(null);
const ticked = ref<string[]>([]);

// The ticked channels in the list's order, not the order they were ticked.
const picked = computed(() =>
  props.targets.map((target) => target.channelId).filter((id) => ticked.value.includes(id)),
);

const title = computed(() =>
  props.endTime === null
    ? t('modals.copy_event.title_point', {
        time: seconds(props.time),
        channel: props.channelName,
      })
    : t('modals.copy_event.title_span', {
        start: seconds(props.time),
        end: seconds(props.endTime),
        channel: props.channelName,
      }),
);

// As stored, on the 0.1 s grid: 10 reads "10", and 0.1 + 0.2 reads "0.3".
function seconds(value: number): string {
  return String(snapToGrid(value));
}

function channelText(target: CopyTarget): string {
  return target.locationName
    ? t('modals.copy_event.channel', { name: target.name, location: target.locationName })
    : target.name;
}

function reasonText(conflict: NonNullable<CopyTarget['conflict']>): string {
  if (isSpanEvent(conflict)) {
    return t('modals.copy_event.overlaps_span', {
      start: seconds(conflict.time),
      end: seconds(conflict.endTime),
    });
  }
  // a point only stops another point at the very same time
  const key = props.endTime === null ? 'same_time' : 'overlaps_event';
  return t(`modals.copy_event.${key}`, { time: seconds(conflict.time) });
}

// showModal, not `modal-open`: the browser then keeps the focus inside, and
// Escape closes the dialog wherever the focus is.
onMounted(() => {
  dialog.value?.showModal();
  heading.value?.focus();
});
</script>

<template>
  <dialog
    ref="dialog"
    class="modal"
    :aria-labelledby="titleId"
    data-testid="copy-event-modal"
    @cancel.prevent="emit('close')"
  >
    <div
      class="modal-box flex max-h-[calc(100dvh-2rem)] w-11/12 max-w-md flex-col overflow-hidden p-0"
    >
      <h2
        :id="titleId"
        ref="heading"
        tabindex="-1"
        class="flex-none border-b border-base-300 px-6 pt-6 pb-4 text-2xl font-bold break-words focus:outline-none"
      >
        {{ title }}
      </h2>

      <fieldset
        v-if="targets.length"
        class="min-h-0 flex-auto overflow-y-auto px-6 py-2"
      >
        <legend class="sr-only">{{ t('modals.copy_event.channels') }}</legend>
        <div
          v-for="(target, i) in targets"
          :key="target.channelId"
          class="flex items-start gap-3 border-b border-base-300 py-3 last:border-b-0"
          :class="{ 'text-red-700': target.conflict }"
          :data-blocked="target.conflict ? 'true' : undefined"
          data-testid="copy-event-target"
        >
          <input
            :id="`${rowId}-${i}`"
            v-model="ticked"
            type="checkbox"
            class="checkbox checkbox-primary mt-0.5 flex-none"
            :value="target.channelId"
            :disabled="target.conflict !== null"
          />
          <label
            :for="`${rowId}-${i}`"
            class="flex min-w-0 flex-auto flex-col"
            :class="target.conflict ? 'cursor-not-allowed' : 'cursor-pointer'"
          >
            <span
              class="text-lg break-words"
              data-testid="copy-event-channel"
            >
              {{ channelText(target) }}
            </span>
            <span
              v-if="target.conflict"
              class="text-sm"
              data-testid="copy-event-reason"
            >
              {{ reasonText(target.conflict) }}
            </span>
          </label>
        </div>
      </fieldset>
      <p
        v-else
        class="px-6 py-6"
        data-testid="copy-event-empty"
      >
        {{ t('modals.copy_event.empty') }}
      </p>

      <div class="flex flex-none justify-end gap-2 border-t border-base-300 px-6 pt-3.5 pb-6">
        <button
          type="button"
          class="btn btn-ghost text-lg"
          data-testid="copy-event-cancel"
          @click="emit('close')"
        >
          {{ t('cancel') }}
        </button>
        <button
          type="button"
          class="btn btn-primary text-lg"
          :disabled="picked.length === 0"
          data-testid="copy-event-copy"
          @click="emit('copy', picked)"
        >
          {{ t('copy') }}
        </button>
      </div>
    </div>
  </dialog>
</template>
