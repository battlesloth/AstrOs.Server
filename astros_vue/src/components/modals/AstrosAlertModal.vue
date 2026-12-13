<script setup lang="ts">
import { useId } from 'vue';

withDefaults(
  defineProps<{
    message: string;
    title?: string;
    // translated lines listed under the message, shown as given
    details?: string[];
    // a raw, untranslated reason (e.g. a store error) kept for bug reports,
    // shown as given in small monospace under the message
    reason?: string;
  }>(),
  {
    title: 'modals.alert.title',
    details: () => [],
  },
);

const titleId = useId();

const emit = defineEmits({
  close: null,
});

const closeModal = () => {
  emit('close');
};
</script>

<template>
  <dialog
    class="modal modal-open"
    role="alertdialog"
    aria-modal="true"
    :aria-labelledby="titleId"
  >
    <div class="modal-box">
      <h2
        :id="titleId"
        class="text-2xl font-bold mb-4"
      >
        {{ $t(title) }}
      </h2>
      <div class="modal-body py-4">
        <div class="flex justify-center">
          <span class="text-lg text-center">{{ $t(message) }}</span>
        </div>
        <ul
          v-if="details.length"
          class="list-disc pl-5 mt-4 space-y-1 text-sm"
        >
          <li
            v-for="(detail, i) in details"
            :key="i"
          >
            {{ detail }}
          </li>
        </ul>
        <p
          v-if="reason"
          class="mt-4 font-mono text-xs break-words"
          data-testid="modal-reason"
        >
          {{ reason }}
        </p>
      </div>
      <div class="modal-action">
        <button
          data-testid="modal-close"
          class="btn"
          @click="closeModal"
        >
          {{ $t('modals.alert.close') }}
        </button>
      </div>
    </div>
    <form
      method="dialog"
      class="modal-backdrop"
      @click="closeModal"
    >
      <button>{{ $t('modals.alert.close') }}</button>
    </form>
  </dialog>
</template>
