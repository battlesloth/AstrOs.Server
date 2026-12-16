<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { MobileScreen } from './types';

const props = defineProps<{
  // Server/WebSocket reachability. Drives the toggle's color (green/red), not
  // droid health — see the design decision in the plan.
  connected: boolean;
  // Which screen is showing. Determines the toggle's label + tap intent: on
  // 'remote' the toggle reads the connection status and opens 'status'; on
  // 'status' it reads "Remote" and returns.
  screen: MobileScreen;
}>();

// `desktopView`: the Desktop view button, the way back to the desktop pages.
const emit = defineEmits<{ toggle: []; desktopView: [] }>();

const { t } = useI18n();

const label = computed(() => {
  if (props.screen === 'status') return t('mobile.remote');
  return props.connected ? t('mobile.connected') : t('mobile.offline');
});

// The toggle's spoken intent differs from its visible label so screen-reader
// users learn both the connection state AND what tapping does.
const ariaLabel = computed(() => {
  if (props.screen === 'status') return t('mobile.toggle_to_remote_aria');
  return props.connected
    ? t('mobile.toggle_to_status_connected_aria')
    : t('mobile.toggle_to_status_offline_aria');
});
</script>

<template>
  <header class="astros-mobile-top-bar">
    <span
      class="astros-mobile-top-bar__wordmark font-starwars"
      :aria-label="$t('astros')"
    >
      <span class="astros-mobile-top-bar__wordmark-cap">A</span>str<span
        class="astros-mobile-top-bar__wordmark-cap"
        >O</span
      >s
    </span>

    <div class="astros-mobile-top-bar__actions">
      <button
        type="button"
        class="astros-mobile-top-bar__toggle"
        :class="{
          'astros-mobile-top-bar__toggle--connected': connected,
          'astros-mobile-top-bar__toggle--offline': !connected,
        }"
        :aria-label="ariaLabel"
        @click="emit('toggle')"
      >
        <span
          class="astros-mobile-top-bar__dot"
          aria-hidden="true"
        ></span>
        <span class="astros-mobile-top-bar__toggle-label">{{ label }}</span>
        <span
          class="astros-mobile-top-bar__chevron"
          aria-hidden="true"
          >{{ screen === 'status' ? '‹' : '›' }}</span
        >
      </button>

      <!-- The aria-label keeps the name when a narrow bar hides the label. -->
      <button
        type="button"
        class="astros-mobile-top-bar__desktop-view"
        :aria-label="$t('mobile.desktop_view')"
        @click="emit('desktopView')"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
          class="astros-mobile-top-bar__desktop-view-icon"
          aria-hidden="true"
        >
          <rect
            x="2"
            y="4"
            width="20"
            height="13"
            rx="2"
            stroke="currentColor"
            stroke-width="2"
          ></rect>
          <path
            stroke="currentColor"
            stroke-linecap="round"
            stroke-width="2"
            d="M8 21h8M12 17v4"
          ></path>
        </svg>
        <span class="astros-mobile-top-bar__desktop-view-label">{{
          $t('mobile.desktop_view')
        }}</span>
      </button>
    </div>
  </header>
</template>

<style scoped>
/* Inherits the --mr-* palette from the mobile shell; standalone fallbacks
 * (Storybook) match the AstrosMobileRemote "Direction B" tokens. */
.astros-mobile-top-bar {
  /* The Desktop view label hides by the bar's own width (below), so the
   * 320 px story's narrow box shows the icon-only button. */
  container-type: inline-size;
  display: flex;
  /* The view clips overflow, so the actions wrap to a second row rather than
   * lose Desktop view, the remote's only in-app way back to the desktop pages:
   * under about 310 px, or with enlarged text. */
  flex-wrap: wrap;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 14px 18px;
  background: var(--mr-complement, #f49446);
  color: #000;
}

.astros-mobile-top-bar__wordmark {
  font-size: 22px;
  line-height: 1;
  letter-spacing: 0.02em;
}

.astros-mobile-top-bar__wordmark-cap {
  font-size: 1.25em;
}

/* Stretch: the icon-only pill is shorter than the toggle's text line, and the
 * two pills should match. The auto margin keeps them at the right end when
 * they wrap; if even their own row is too narrow, Desktop view drops below the
 * toggle. */
.astros-mobile-top-bar__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: stretch;
  gap: 8px;
  margin-left: auto;
}

/* The Desktop view button is the toggle's sibling: one pill shape for both. */
.astros-mobile-top-bar__toggle,
.astros-mobile-top-bar__desktop-view {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  border: none;
  border-radius: 999px;
  color: #ffffff;
  font-family: inherit;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  cursor: pointer;
  transition:
    background 120ms,
    transform 80ms;
  box-shadow: 0 1px 0 rgba(0, 0, 0, 0.18);
}
.astros-mobile-top-bar__toggle:active,
.astros-mobile-top-bar__desktop-view:active {
  transform: scale(0.96);
}

.astros-mobile-top-bar__toggle--connected {
  background: var(--mr-success, #3aa676);
}
.astros-mobile-top-bar__toggle--offline {
  background: var(--mr-panic-idle, #c91f1f);
}

/* Blue, so green and red keep meaning the connection. */
.astros-mobile-top-bar__desktop-view {
  background: var(--mr-primary, #2a5a97);
}

.astros-mobile-top-bar__desktop-view-icon {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
}

/* With the Desktop view label, the bar's content box (inside its padding)
 * needs 369 px beside "Connected" (measured in Chromium with the English
 * labels, 2026-12-16). At 375 px or less the button is icon only, which keeps
 * 320 px on one row. */
@container (max-width: 375px) {
  .astros-mobile-top-bar__desktop-view-label {
    display: none;
  }
}

/* No container queries (Safari before 16, Chrome before 105, Firefox before
 * 110): the bar spans the window, so the same line by window width (375 + 36
 * px padding). */
@supports not (container-type: inline-size) {
  @media (max-width: 411px) {
    .astros-mobile-top-bar__desktop-view-label {
      display: none;
    }
  }
}

.astros-mobile-top-bar__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #ffffff;
}

.astros-mobile-top-bar__chevron {
  font-size: 15px;
  line-height: 1;
  opacity: 0.85;
}
</style>
