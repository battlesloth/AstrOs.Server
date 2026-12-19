<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import type { ScriptEventMenuProps } from './types';

// The menu a right-click opens on an event on the scripter's timeline
// (T-049). It places itself once, when it mounts: key it on the click, so a
// second one makes a new menu.
const props = defineProps<ScriptEventMenuProps>();
const emit = defineEmits<{
  copy: [];
  // byPress: a press outside closed it, and is still going on
  close: [byPress: boolean];
}>();

// The least room left between the menu and the window's right and bottom edges.
const EDGE_GAP_PX = 8;

const menu = ref<HTMLElement | null>(null);
const firstItem = ref<HTMLElement | null>(null);
const left = ref(props.x);
const top = ref(props.y);

function close() {
  emit('close', false);
}

function closeOnPressOutside(event: Event) {
  if (event.target instanceof Node && menu.value?.contains(event.target)) return;
  emit('close', true);
}

// The timeline can move under the menu on these, or the window's edge. Capture,
// so a press or wheel that something stops on its way up still closes it.
const closers: [string, (event: Event) => void][] = [
  ['pointerdown', closeOnPressOutside],
  ['wheel', close],
  ['resize', close],
];

onMounted(() => {
  if (menu.value) {
    const { width, height } = menu.value.getBoundingClientRect();
    left.value = Math.max(0, Math.min(props.x, window.innerWidth - width - EDGE_GAP_PX));
    top.value = Math.max(0, Math.min(props.y, window.innerHeight - height - EDGE_GAP_PX));
  }
  firstItem.value?.focus({ preventScroll: true });
  for (const [type, listener] of closers) {
    window.addEventListener(type, listener, { capture: true, passive: true });
  }
});

onUnmounted(() => {
  for (const [type, listener] of closers) {
    window.removeEventListener(type, listener, { capture: true });
  }
});
</script>

<template>
  <ul
    ref="menu"
    role="menu"
    :aria-label="$t('scripter_view.event_menu.label')"
    class="menu fixed z-50 min-w-40 rounded-box border border-base-300 bg-base-100 text-base shadow-lg"
    :style="{ left: `${left}px`, top: `${top}px` }"
    data-testid="script-event-menu"
    @contextmenu.prevent
    @keydown.esc="close"
    @keydown.tab.prevent="close"
  >
    <li role="none">
      <button
        ref="firstItem"
        type="button"
        role="menuitem"
        @click="emit('copy')"
      >
        {{ $t('scripter_view.event_menu.copy_to') }}
      </button>
    </li>
  </ul>
</template>
