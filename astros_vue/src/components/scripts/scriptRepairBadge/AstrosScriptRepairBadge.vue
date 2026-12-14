<script setup lang="ts">
// Marks a script that needs repair (T-038), or a playlist that plays one: a
// warning badge whose text says so, never colour alone. The Scripts page, the
// Playlists page and the playlist editor's tracks show it.
defineProps<{
  label: string;
  hint?: string;
}>();
</script>

<template>
  <span
    class="badge badge-warning badge-sm shrink-0 gap-1 whitespace-nowrap"
    :title="hint"
  >
    <v-icon
      name="io-warning"
      scale="0.8"
      aria-hidden="true"
    />
    {{ label }}
  </span>
</template>
