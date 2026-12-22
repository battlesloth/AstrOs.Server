<script lang="ts" setup>
import AstrosScriptRepairBadge from '@/components/scripts/scriptRepairBadge/AstrosScriptRepairBadge.vue';

const props = defineProps<{
  playlist: {
    id: string;
    playlistName: string;
    description: string;
    // T-038: it plays a script that needs repair, directly or nested. Play
    // stays enabled: refusing a run of such a script, from a playlist or a
    // remote, is the .docs/BACKLOG.md item "Remote triggers run a script that
    // needs repair".
    needsRepair: boolean;
  };
}>();

defineEmits<{
  (e: 'edit', id: string): void;
  (e: 'copy', id: string): void;
  (e: 'play', id: string): void;
  (e: 'delete', id: string, name: string): void;
}>();
</script>

<template>
  <tr class="hover">
    <!-- Name -->
    <td
      class="min-w-[30ch] max-w-0 cursor-pointer"
      @click="$emit('edit', props.playlist.id)"
    >
      <div class="flex items-center gap-2">
        <div class="text-lg truncate min-w-0">{{ props.playlist.playlistName }}</div>
        <AstrosScriptRepairBadge
          v-if="props.playlist.needsRepair"
          data-testid="playlist-repair-badge"
          :label="$t('playlists.needs_repair')"
        />
      </div>
    </td>

    <!-- Description -->
    <td
      class="max-w-0 cursor-pointer"
      @click="$emit('edit', props.playlist.id)"
    >
      <div class="truncate">{{ props.playlist.description }}</div>
    </td>
    <!-- Action Buttons -->
    <td class="flex flex-row justify-end">
      <button
        class="btn btn-ghost btn-xs"
        :title="$t('copy')"
        :aria-label="$t('copy')"
        @click="$emit('copy', props.playlist.id)"
      >
        <v-icon name="io-copy" />
      </button>
      <button
        class="btn btn-ghost btn-xs"
        :title="$t('play')"
        :aria-label="$t('play')"
        @click="$emit('play', props.playlist.id)"
      >
        <v-icon name="io-play" />
      </button>
      <button
        class="btn btn-ghost btn-xs"
        :title="$t('delete')"
        :aria-label="$t('delete')"
        @click="$emit('delete', props.playlist.id, props.playlist.playlistName)"
      >
        <v-icon name="io-trash-bin" />
      </button>
    </td>
  </tr>
</template>
