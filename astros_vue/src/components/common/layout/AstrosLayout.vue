<script setup lang="ts">
import { useRouter } from 'vue-router';
import apiService from '@/api/apiService';
import { ref, watch } from 'vue';
import AstrosSystemStatusBanner from '@/components/common/systemStatusBanner/AstrosSystemStatusBanner.vue';
import AstrosLockStateBanner from '@/components/common/lockStateBanner/AstrosLockStateBanner.vue';
import { useMobileClient } from '@/composables/useMobileClient';

const props = defineProps({
  isSidebarOpen: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits(['update:isSidebarOpen']);

// The installed router, so Storybook's memory router handles a story's clicks.
const router = useRouter();

const sidebarOpen = ref(props.isSidebarOpen);

// Watch for changes in the prop and update local state
watch(
  () => props.isSidebarOpen,
  (newVal) => {
    sidebarOpen.value = newVal;
  },
);

// Watch for changes in local state and emit to parent
watch(sidebarOpen, (newVal) => {
  emit('update:isSidebarOpen', newVal);
});

function logout() {
  apiService.clearToken();
  router.push('/auth');
}

// Offered where `isMobileClient()` says so: a phone or tablet user-agent, or a
// window under 768 px. Nothing switches by itself; the mobile view's Desktop
// view button leads back to /status.
const offerMobileView = useMobileClient();

function openMobileView() {
  router.push('/mobile');
}
</script>

<template>
  <div class="drawer">
    <input
      id="nav-menu-drawer"
      type="checkbox"
      class="drawer-toggle"
      v-model="sidebarOpen"
      aria-label="open sidebar"
      aria-controls="sidebar-menu"
    />
    <div class="drawer-content">
      <AstrosSystemStatusBanner />
      <AstrosLockStateBanner />
      <div class="navbar bg-base-100 shadow-sm">
        <div class="flex-none pl-2 flex items-center">
          <label
            for="nav-menu-drawer"
            class="btn btn-ghost drawer-button pl-2 pr-2 h-12 ml-2"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              class="inline-block h-9 w-9 stroke-current"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M4 6h16M4 12h16M4 18h16"
              ></path>
            </svg>
          </label>
          <div class="font-starwars pt-1.5 pl-4 lg:block">
            <span class="text-3xl">A</span>
            <span class="text-2xl">str</span>
            <span class="text-3xl">O</span>
            <span class="text-2xl">s</span>
          </div>
        </div>
        <div class="flex-1"></div>
        <div
          v-if="offerMobileView"
          class="flex-none pr-2"
        >
          <!-- With the label, the navbar needs a 375 px window (measured in
               Chromium, 2026-12-16). The label hides below 390 px, leaving
               15 px of headroom for wider fonts; the aria-label keeps the
               name. -->
          <button
            type="button"
            class="btn btn-ghost h-12 mr-2 gap-2"
            :aria-label="$t('nav.mobile_view')"
            @click="openMobileView"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              class="inline-block h-6 w-6 stroke-current"
              aria-hidden="true"
            >
              <rect
                x="7"
                y="2"
                width="10"
                height="20"
                rx="2"
                stroke-width="2"
              ></rect>
              <path
                stroke-linecap="round"
                stroke-width="2"
                d="M11 18h2"
              ></path>
            </svg>
            <span class="max-[390px]:hidden">{{ $t('nav.mobile_view') }}</span>
          </button>
        </div>
      </div>
      <slot name="main"></slot>
    </div>
    <div class="drawer-side">
      <label
        for="nav-menu-drawer"
        aria-label="close sidebar"
        class="drawer-overlay"
      ></label>
      <div class="bg-base-200 min-h-full w-80">
        <nav aria-label="Main menu">
          <ul class="menu w-80 p-4 text-2xl">
            <li>
              <router-link to="/status">{{ $t('nav.status') }}</router-link>
            </li>
            <li>
              <router-link to="/scripts">{{ $t('nav.scripts') }}</router-link>
            </li>
            <li>
              <router-link to="/playlists">{{ $t('nav.playlists') }}</router-link>
            </li>
            <li>
              <router-link to="/remote">{{ $t('nav.remote') }}</router-link>
            </li>
            <li>
              <router-link to="/modules">{{ $t('nav.modules') }}</router-link>
            </li>
            <li>
              <router-link to="/firmware">{{ $t('nav.firmware') }}</router-link>
            </li>
            <li>
              <router-link to="/utility">{{ $t('nav.utility') }}</router-link>
            </li>
            <li>
              <button @click="logout">{{ $t('nav.logout') }}</button>
            </li>
          </ul>
        </nav>
      </div>
    </div>
  </div>
</template>

<style scoped>
.drawer-content {
  display: flex;
  flex-direction: column;
  height: 100vh;
}

.navbar {
  flex-shrink: 0;
}
</style>
