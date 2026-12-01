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
  <!-- Above DaisyUI's open modal (z-index 999), so a toast raised while a modal
       is open isn't dimmed behind its backdrop with ✕ unclickable. -->
  <div class="toast toast-center z-[1000]">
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
