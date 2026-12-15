<script setup lang="ts">
import { UploadStatus } from '@/enums';
import type { DeploymentStatus } from '@/models';
import type { Location } from '@/enums';
import AstrosScriptRepairBadge from './scriptRepairBadge/AstrosScriptRepairBadge.vue';

const props = defineProps<{
  script: {
    id: string;
    scriptName: string;
    description: string;
    deploymentStatus: Partial<Record<Location, DeploymentStatus>>;
    // T-038: Run would play the controllers' stored copy, which can't play as
    // written (a type-changed channel would get servo moves on a digital
    // output; a disabled one's moves are dropped), so it is disabled. Upload
    // stays: T-037 refuses, or warns about, what can't play.
    needsRepair: boolean;
  };
  locations: Location[];
  playlistCount: number;
}>();

defineEmits<{
  (e: 'edit', id: string): void;
  (e: 'copy', id: string): void;
  (e: 'upload', id: string): void;
  (e: 'run', id: string): void;
  (e: 'delete', id: string, name: string): void;
}>();

function getUploadStatus(location: Location): { class: string; text: string } {
  const status = props.script.deploymentStatus[location];
  if (!status) {
    return { class: 'bg-gray-200', text: 'Not uploaded' };
  }

  switch (status.value) {
    case UploadStatus.UPLOADED:
      return {
        class: 'badge-success',
        text: status.date ? new Date(status.date).toLocaleString() : 'No date',
      };
    case UploadStatus.UPLOADING:
      return { class: 'badge-warning', text: 'Uploading...' };
    case UploadStatus.NOT_UPLOADED:
      return { class: 'badge-error', text: 'Not uploaded' };
    default:
      return { class: 'badge-error', text: 'Not uploaded' };
  }
}
</script>

<template>
  <tr class="hover">
    <!-- Name -->
    <td
      class="min-w-[30ch] max-w-0 cursor-pointer"
      @click="$emit('edit', props.script.id)"
    >
      <div class="flex items-center gap-2">
        <div class="text-lg truncate min-w-0">{{ props.script.scriptName }}</div>
        <AstrosScriptRepairBadge
          v-if="props.script.needsRepair"
          data-testid="script-repair-badge"
          :label="$t('scripts.needs_repair')"
          :hint="$t('scripts.needs_repair_hint')"
        />
      </div>
    </td>

    <!-- Description -->
    <td
      class="max-w-0 cursor-pointer"
      @click="$emit('edit', props.script.id)"
    >
      <div
        class="text-lg truncate"
        :title="props.script.description"
      >
        {{ props.script.description }}
      </div>
    </td>

    <!-- Upload Status Indicators -->
    <td class="pr-0 pl-0">
      <div class="flex gap-1 justify-center">
        <div
          v-for="location in locations"
          :key="`${props.script.id}_${location}`"
          class="badge tooltip"
          :class="getUploadStatus(location).class"
          :data-tip="getUploadStatus(location).text"
        >
          {{ location.charAt(0).toUpperCase() + location.slice(1) }}
        </div>
      </div>
    </td>

    <!-- Playlist Count -->
    <td class="text-center">
      <span
        v-if="props.playlistCount > 0"
        class="badge badge-info"
        >{{ props.playlistCount }}</span
      >
      <span
        v-else
        class="opacity-40"
        >0</span
      >
    </td>

    <!-- Action Buttons -->
    <td class="pr-2 pl-2">
      <div class="flex flex-row justify-end">
        <button
          class="btn btn-ghost btn-xs"
          :title="$t('copy')"
          :aria-label="$t('copy')"
          @click="$emit('copy', props.script.id)"
        >
          <v-icon name="io-copy" />
        </button>
        <button
          class="btn btn-ghost btn-xs"
          :title="$t('upload')"
          :aria-label="$t('upload')"
          @click="$emit('upload', props.script.id)"
        >
          <v-icon name="io-cloud-upload" />
        </button>
        <!-- A disabled DaisyUI button takes no pointer events, so its own title never shows on
             hover: the wrapper's tooltip does, as in AstrosWriteButton. The button keeps the
             hint as its title too (the T-038 Contract), for screen readers. tooltip-left: centred
             above, the bubble's hidden box ran past the list's right edge and widened it. -->
        <span
          data-testid="script-run-tooltip"
          class="inline-flex"
          :class="{ tooltip: props.script.needsRepair, 'tooltip-left': props.script.needsRepair }"
          :data-tip="props.script.needsRepair ? $t('scripts.needs_repair_hint') : undefined"
        >
          <button
            class="btn btn-ghost btn-xs"
            :title="props.script.needsRepair ? $t('scripts.needs_repair_hint') : $t('run')"
            :aria-label="$t('run')"
            :disabled="props.script.needsRepair"
            @click="$emit('run', props.script.id)"
          >
            <v-icon name="io-play" />
          </button>
        </span>
        <button
          class="btn btn-ghost btn-xs"
          :title="$t('delete')"
          :aria-label="$t('delete')"
          @click="$emit('delete', props.script.id, props.script.scriptName)"
        >
          <v-icon name="io-trash-bin" />
        </button>
      </div>
    </td>
  </tr>
</template>
