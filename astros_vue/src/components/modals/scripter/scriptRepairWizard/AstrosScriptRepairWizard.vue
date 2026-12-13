<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ModuleSubType, ScriptChannelState, ScriptChannelType } from '@/enums';
import type { ChannelDetails, MaestroChannel, RepairChoice, ScriptChannel } from '@/models';
import { isSpanEvent } from '@/utils/spanRules';
import type { ScriptRepairWizardProps, StepChoice } from './types';

// The scripter's repair wizard: one step per broken channel, then a
// summary. It holds the choices itself; nothing reaches the store until
// `apply`, which carries one choice per channel.
const props = defineProps<ScriptRepairWizardProps>();
const emit = defineEmits<{
  apply: [choices: RepairChoice[]];
  cancel: [];
}>();

const { t } = useI18n();

const titleId = useId();
const selectId = useId();
const timesId = useId();

const SEP = ' · ';

const TYPE_KEYS: Record<ScriptChannelType, string> = {
  [ScriptChannelType.NONE]: 'none',
  [ScriptChannelType.SERVO]: 'servo',
  [ScriptChannelType.GPIO]: 'gpio',
  [ScriptChannelType.AUDIO]: 'audio',
  [ScriptChannelType.GENERIC_I2C]: 'i2c',
  [ScriptChannelType.GENERIC_UART]: 'serial',
  [ScriptChannelType.KANGAROO]: 'kangaroo',
};

// 0 to channels.length - 1: that channel's step; channels.length: the summary
const index = ref(0);
// keyed on the script channel's id (apply follows props.channels' order)
const choices = ref(new Map<string, StepChoice>());
// the target picked in the select, by id ('' for none)
const selected = ref('');
// set by Apply's click, cleared each time the summary is entered: the same
// choices on the same script are refused the same way, and a second click on
// a repair that worked is refused ("No broken channel …")
const applying = ref(false);
const stepHeading = ref<HTMLElement | null>(null);

const onSummary = computed(() => index.value >= props.channels.length);
const current = computed<ScriptChannel | undefined>(() => props.channels[index.value]);
const currentChoice = computed(() =>
  current.value ? choices.value.get(current.value.id) : undefined,
);

const counterText = computed(() =>
  onSummary.value
    ? t('scripter.repair.review')
    : t('scripter.repair.counter', { n: index.value + 1, m: props.channels.length }),
);

// the current step's targets, less those picked on the other steps
const targets = computed<ChannelDetails[]>(() => {
  const ch = current.value;
  if (!ch) return [];
  const exclude: string[] = [];
  for (const [id, choice] of choices.value) {
    if (id !== ch.id && choice.action === 'reassign') exclude.push(choice.target.id);
  }
  return props.targetsFor(ch.id, exclude);
});

const selectedTarget = computed(() => targets.value.find((d) => d.id === selected.value));

function typeKey(ch: ScriptChannel): string {
  return TYPE_KEYS[ch.channelType] ?? 'none';
}

function eventCount(ch: ScriptChannel): number {
  return Object.keys(ch.events).length;
}

// A Maestro channel's number: from its channel while that exists, else from
// its events (a save of a missing lane can drop it; then there is none).
function maestroNumber(ch: ScriptChannel): number | undefined {
  if (ch.moduleChannel.moduleSubType === ModuleSubType.MAESTRO) {
    return (ch.moduleChannel as MaestroChannel).channelNumber;
  }
  for (const e of Object.values(ch.events)) {
    if (e.moduleSubType !== ModuleSubType.MAESTRO) continue;
    // a hand-edited row can carry a null payload
    const n = (e.event as { channel?: unknown } | null)?.channel;
    if (typeof n === 'number') return n;
  }
  return undefined;
}

// From the label: "{channelName} · {location} · {moduleName}", the parts that
// are present; a module name equal to the channel name left out; a Maestro
// channel's module part ending "ch {n}" (the generic "Maestro ch {n}" when its
// module name is left out or absent); an empty name shown as "<No Name>".
// With no label: the channel's type, and its Maestro number if any.
function channelHeading(ch: ScriptChannel): string {
  const number = maestroNumber(ch);
  const maestroPart = (module: string | null) =>
    t('scripter.repair.maestro_channel', {
      module: module ?? t('scripter.repair.maestro'),
      number,
    });

  const label = ch.label;
  if (!label) {
    const parts = [t(`scripter.repair.fallback_name.${typeKey(ch)}`)];
    if (number !== undefined) parts.push(maestroPart(null));
    return parts.join(SEP);
  }

  const parts = [label.channelName || t('scripter.repair.no_name')];
  if (label.locationName) parts.push(label.locationName);
  const module =
    label.moduleName && label.moduleName !== label.channelName ? label.moduleName : null;
  if (number !== undefined) parts.push(maestroPart(module));
  else if (module) parts.push(module);
  return parts.join(SEP);
}

function stateText(ch: ScriptChannel): { badge: string; badgeClass: string; why: string } {
  switch (ch.channelState) {
    case ScriptChannelState.Disabled:
      return { badge: 'disabled', badgeClass: 'badge-warning', why: 'disabled' };
    case ScriptChannelState.Missing:
      return {
        badge: 'missing',
        badgeClass: 'badge-error',
        why: ch.label ? 'missing' : 'missing_no_label',
      };
    case ScriptChannelState.TypeChanged:
      // the lane's own type is what the channel was
      return {
        badge: 'type_changed',
        badgeClass: 'badge-info',
        why: ch.channelType === ScriptChannelType.SERVO ? 'servo_to_digital' : 'digital_to_servo',
      };
    default:
      return { badge: 'unknown', badgeClass: 'badge-neutral', why: 'unknown' };
  }
}

const state = computed(() => (current.value ? stateText(current.value) : undefined));

function formatSeconds(s: number): string {
  return s.toFixed(1);
}

const eventTimes = computed<string[]>(() =>
  Object.values(current.value?.events ?? {})
    .sort((a, b) => a.time - b.time)
    .map((e) =>
      isSpanEvent(e)
        ? t('scripter.repair.event_span', {
            start: formatSeconds(e.time),
            end: formatSeconds(e.endTime),
          })
        : t('scripter.repair.event_time', { time: formatSeconds(e.time) }),
    ),
);

function targetLabel(d: ChannelDetails): string {
  return d.locationName
    ? t('scripter.repair.target', { name: d.name, location: d.locationName })
    : d.name;
}

// Exhaustive over StepChoice here and in apply(): a new kind of choice fails
// to compile rather than reading as a Remove, which would drop its events.
function choiceText(ch: ScriptChannel, choice: StepChoice): string {
  switch (choice.action) {
    case 'reassign':
      return t('scripter.repair.summary.reassign', { target: targetLabel(choice.target) });
    case 'remove': {
      const count = eventCount(ch);
      return t('scripter.repair.summary.remove', { count }, count);
    }
    default: {
      const unknown: never = choice;
      throw new Error(`Unknown repair choice: ${JSON.stringify(unknown)}`);
    }
  }
}

function summaryChoice(ch: ScriptChannel): string {
  const choice = choices.value.get(ch.id);
  return choice ? choiceText(ch, choice) : '';
}

function record(choice: StepChoice) {
  const ch = current.value;
  if (!ch) return;
  choices.value.set(ch.id, choice);
  index.value += 1;
}

function reassign() {
  const target = selectedTarget.value;
  if (target) record({ action: 'reassign', target });
}

// The next step's Remove sits where this one did, so a double click's second
// click (detail 2) would record that step too: ignore it. A key press clicks
// with detail 0. The cost: a deliberate click on the next step's Remove within
// the system's double-click time is ignored too (nothing is recorded; click
// again), which beats recording a step the user never saw.
function remove(event: MouseEvent) {
  if (event.detail > 1) return;
  record({ action: 'remove' });
}

function back() {
  if (index.value > 0) index.value -= 1;
}

function apply() {
  if (applying.value) return;
  applying.value = true;
  const payload: RepairChoice[] = [];
  for (const ch of props.channels) {
    const choice = choices.value.get(ch.id);
    // every step records a choice before the summary; a channel without one
    // is left out, and applyRepairs refuses the set, naming it
    if (!choice) continue;
    switch (choice.action) {
      case 'reassign':
        payload.push({ scriptChannelId: ch.id, action: 'reassign', resourceId: choice.target.id });
        break;
      case 'remove':
        payload.push({ scriptChannelId: ch.id, action: 'remove' });
        break;
      default: {
        const unknown: never = choice;
        throw new Error(`Unknown repair choice: ${JSON.stringify(unknown)}`);
      }
    }
  }
  emit('apply', payload);
}

// show the step's recorded pick, if any
function syncSelection() {
  const choice = currentChoice.value;
  selected.value = choice?.action === 'reassign' ? choice.target.id : '';
}

watch(index, async () => {
  syncSelection();
  if (onSummary.value) applying.value = false;
  await nextTick();
  stepHeading.value?.focus();
});

onMounted(() => {
  syncSelection();
  stepHeading.value?.focus();
});
</script>

<template>
  <dialog
    class="modal modal-open"
    role="dialog"
    aria-modal="true"
    :aria-labelledby="titleId"
    data-testid="repair-wizard"
  >
    <div
      class="modal-box flex max-h-[calc(100dvh-2rem)] w-11/12 max-w-xl flex-col overflow-hidden p-0"
    >
      <div class="flex flex-none flex-col gap-3 border-b border-base-300 px-6 pt-6 pb-3.5">
        <div class="flex items-baseline justify-between gap-4">
          <h2
            :id="titleId"
            class="min-w-0 text-2xl font-bold break-words"
          >
            {{ t('scripter.repair.title', { name: scriptName }) }}
          </h2>
          <span
            class="text-sm whitespace-nowrap opacity-80"
            data-testid="repair-counter"
          >
            {{ counterText }}
          </span>
        </div>
        <div
          class="grid gap-1"
          :style="{ gridTemplateColumns: `repeat(${channels.length}, minmax(0, 1fr))` }"
          aria-hidden="true"
        >
          <div
            v-for="(ch, i) in channels"
            :key="ch.id"
            class="h-1.5 rounded-full"
            :class="onSummary || i <= index ? 'bg-primary' : 'bg-base-300'"
          ></div>
        </div>
        <h3
          :key="index"
          ref="stepHeading"
          tabindex="-1"
          class="text-lg font-semibold break-words focus:outline-none"
          data-testid="repair-step-heading"
        >
          {{ current ? channelHeading(current) : t('scripter.repair.summary.heading') }}
        </h3>
      </div>

      <div class="flex min-h-0 flex-auto flex-col gap-5 overflow-y-auto px-6 pt-4 pb-5">
        <template v-if="current && state">
          <div class="flex flex-col gap-2">
            <div class="flex flex-wrap items-center gap-2.5">
              <span
                class="badge"
                :class="state.badgeClass"
                data-testid="repair-state"
              >
                {{ t(`scripter.repair.state.${state.badge}`) }}
              </span>
              <span
                class="text-sm"
                data-testid="repair-event-count"
              >
                {{
                  t(
                    'scripter.repair.event_count',
                    { count: eventCount(current) },
                    eventCount(current),
                  )
                }}
              </span>
            </div>
            <p data-testid="repair-why">{{ t(`scripter.repair.why.${state.why}`) }}</p>
            <p
              v-if="currentChoice"
              class="text-sm font-medium"
              data-testid="repair-chosen"
            >
              {{ t('scripter.repair.chosen', { choice: choiceText(current, currentChoice) }) }}
            </p>
          </div>

          <div
            v-if="!current.label && eventTimes.length"
            class="flex flex-col gap-1.5"
            data-testid="repair-event-times"
          >
            <span
              :id="timesId"
              class="text-sm font-medium"
            >
              {{ t('scripter.repair.event_times') }}
            </span>
            <ul
              :aria-labelledby="timesId"
              class="flex flex-wrap gap-1.5"
            >
              <li
                v-for="(time, i) in eventTimes"
                :key="i"
                class="rounded-full bg-base-200 px-2.5 py-0.5 text-sm tabular-nums"
              >
                {{ time }}
              </li>
            </ul>
          </div>

          <template v-if="targets.length">
            <div class="flex flex-col gap-1.5">
              <label
                :for="selectId"
                class="text-sm font-medium"
              >
                {{ t('scripter.repair.reassign_to') }}
              </label>
              <div class="flex flex-wrap gap-2">
                <select
                  :id="selectId"
                  v-model="selected"
                  class="select min-w-0 flex-[1_1_220px]"
                  data-testid="repair-target-select"
                >
                  <option
                    disabled
                    value=""
                  >
                    {{ t('scripter.repair.choose') }}
                  </option>
                  <option
                    v-for="d in targets"
                    :key="d.id"
                    :value="d.id"
                  >
                    {{ targetLabel(d) }}
                  </option>
                </select>
                <button
                  type="button"
                  class="btn btn-primary flex-none"
                  :disabled="!selectedTarget"
                  data-testid="repair-reassign"
                  @click="reassign"
                >
                  {{ t('scripter.repair.reassign') }}
                </button>
              </div>
            </div>
            <div
              class="divider my-0"
              data-testid="repair-or"
            >
              {{ t('scripter.repair.or') }}
            </div>
          </template>
          <p
            v-else
            role="status"
            class="rounded-lg bg-base-200 px-3.5 py-3 text-sm"
            data-testid="repair-no-target"
          >
            {{
              t('scripter.repair.no_target', {
                kind: t(`scripter.repair.kind.${typeKey(current)}`),
              })
            }}
          </p>

          <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <button
              type="button"
              class="btn btn-outline"
              data-testid="repair-remove"
              @click="remove"
            >
              {{ t('scripter.repair.remove') }}
            </button>
            <span
              class="text-sm"
              data-testid="repair-remove-hint"
            >
              {{
                t(
                  'scripter.repair.remove_hint',
                  { count: eventCount(current) },
                  eventCount(current),
                )
              }}
            </span>
          </div>
        </template>

        <template v-else>
          <p>{{ t('scripter.repair.summary.intro') }}</p>
          <ol class="border-t border-base-300">
            <li
              v-for="ch in channels"
              :key="ch.id"
              class="flex flex-wrap gap-x-3 gap-y-0.5 border-b border-base-300 py-2"
              data-testid="repair-summary-row"
            >
              <span
                class="min-w-0 flex-[1.25_1_220px] text-sm font-medium"
                data-testid="repair-summary-channel"
              >
                {{ channelHeading(ch) }}
              </span>
              <span
                class="min-w-0 flex-[1_1_180px] text-sm"
                data-testid="repair-summary-choice"
              >
                {{ summaryChoice(ch) }}
              </span>
            </li>
          </ol>
        </template>
      </div>

      <div class="flex flex-none justify-between gap-2 border-t border-base-300 px-6 pt-3.5 pb-6">
        <button
          v-if="index > 0"
          type="button"
          class="btn"
          data-testid="repair-back"
          @click="back"
        >
          {{ t('scripter.repair.back') }}
        </button>
        <span v-else></span>
        <div class="flex gap-2">
          <button
            type="button"
            class="btn btn-ghost"
            data-testid="repair-cancel"
            @click="emit('cancel')"
          >
            {{ t('scripter.repair.cancel') }}
          </button>
          <button
            v-if="onSummary"
            type="button"
            class="btn btn-primary"
            :disabled="applying"
            data-testid="repair-apply"
            @click="apply"
          >
            {{ t('scripter.repair.apply') }}
          </button>
        </div>
      </div>
    </div>
  </dialog>
</template>
