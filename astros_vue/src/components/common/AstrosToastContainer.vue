<script setup lang="ts">
import { useToast } from '@/composables/useToast';

const { toasts, removeToast } = useToast();

const getAlertClass = (type: string) => {
  switch (type) {
    case 'success':
      return 'alert-success';
    case 'error':
      return 'alert-error';
    case 'warning':
      return 'alert-warning';
    case 'info':
    default:
      return 'alert-info';
  }
};
</script>

<template>
  <!-- Above DaisyUI's `modal-open` modals (z-index 999), so a toast raised while
       one is open isn't dimmed behind its backdrop with ✕ unclickable. A dialog
       opened with showModal() is in the top layer, above any z-index, so a
       toast still draws under that one.
       aria-live: toasts are status messages, announced without moving focus;
       not atomic, so a new toast is read alone rather than with every visible
       one and its Close button. -->
  <div
    class="toast toast-center z-[1000]"
    aria-live="polite"
    aria-atomic="false"
  >
    <div
      v-for="toast in toasts"
      :key="toast.id"
      class="alert"
      :class="getAlertClass(toast.type)"
    >
      <span>{{ toast.message }}</span>
      <button
        class="btn btn-sm btn-circle btn-ghost"
        :aria-label="$t('close')"
        @click="removeToast(toast.id)"
      >
        ✕
      </button>
    </div>
  </div>
</template>
