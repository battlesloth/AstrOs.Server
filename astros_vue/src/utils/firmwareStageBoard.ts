import type {
  ControllerFlashStateBySlot,
  FirmwareControllerView,
  FirmwarePhase,
  FirmwareStage,
  ServerFwStage,
  SlotId,
} from '@/types/firmware';
import { mapServerStageToUiStage } from '@/utils/firmwareStageMapping';

// ---- Shared stage order + row state machine ----
export const FIRMWARE_STAGES = ['download', 'transfer', 'verify', 'flash', 'reboot'] as const;

export type StageRowState = 'idle' | 'done' | 'current' | 'failed';

export interface StageRowStateInput {
  stage: FirmwareStage;
  phase: FirmwarePhase;
  currentStage: FirmwareStage | null;
  failedStage: FirmwareStage | null;
}

export function stageRowState(input: StageRowStateInput): StageRowState {
  const { stage, phase, currentStage, failedStage } = input;
  const index = FIRMWARE_STAGES.indexOf(stage);
  if (phase === 'done') return 'done';
  if (phase === 'failed') {
    if (failedStage === null) return 'idle';
    const failedIndex = FIRMWARE_STAGES.indexOf(failedStage);
    if (failedIndex === -1) return 'idle';
    if (index < failedIndex) return 'done';
    if (index === failedIndex) return 'failed';
    return 'idle';
  }
  if (phase === 'flashing') {
    if (currentStage === null) return 'idle';
    const currentIndex = FIRMWARE_STAGES.indexOf(currentStage);
    if (currentIndex === -1) return 'idle';
    if (index < currentIndex) return 'done';
    if (index === currentIndex) return 'current';
    return 'idle';
  }
  return 'idle';
}

// ---- Per-controller board derivation ----

// 'na' = stage doesn't apply to this controller (padawan Download; the steps
// after Transfer on a relaying master).
export type StageBoardRowState = StageRowState | 'na';

// 'idle' role = controller is not a target of a job ("NOT IN UPDATE").
// 'relay' role = master that isn't a target but forwards the file to the
// padawans that are.
export type StageColumnRole = 'master' | 'padawan' | 'relay' | 'idle';

// i18n key paths the column rows resolve. Typed (not bare string) so a typo
// in the buildColumn branches fails type-check, matching the
// FirmwareStageLabelKey pattern in @/types/firmware.
type StageRowLabelKey =
  | `firmware_view.stages.${FirmwareStage}.label`
  | 'firmware_view.stages.receive.label';
type StageRowHintKey =
  | `firmware_view.stages.${FirmwareStage}.hint`
  | 'firmware_view.stages.receive.hint'
  | 'firmware_view.stages.master_only'
  | 'firmware_view.stages.not_flashed';

export interface StageBoardRow {
  stage: FirmwareStage;
  state: StageBoardRowState;
  /** 1-based badge number; the column component shows it for idle / current
   *  rows and swaps in a glyph for done (✓), failed (!), and na (—). */
  index: number;
  /** i18n key path for the row label; resolved by the column component. */
  labelKey: StageRowLabelKey;
  /** i18n key path for the row hint. */
  hintKey: StageRowHintKey;
  /** Integer 0..100 on a controller's byte-bearing row (master Download /
   *  padawan Receive) while it is current or done; null otherwise, and while
   *  current without byte counts. */
  percent: number | null;
}

export interface StageColumnModel {
  id: SlotId;
  label: string;
  glyph: string;
  isMaster: boolean;
  role: StageColumnRole;
  rows: StageBoardRow[];
}

export interface ControllerStageColumnOptions {
  /** The row that gets the failure glyph. Read only when the state the column
   *  follows is FAILED; null marks no row. The wire FAILED state carries no
   *  stage, so the store passes the job's shared `currentStage`, as it was when
   *  the job ended, for every failed controller (a relay column gets the live
   *  stage until then). The glyph can land on a later row than the real
   *  failure: a padawan served after the failed one, or the master's own flash,
   *  moves the shared stage on. Saving each controller's last live stage in
   *  `applyControllerUpdate` would fix that (PLAN.md Backlog). */
  failedStage?: FirmwareStage | null;
}

// Which row shows a byte-progress percentage, by role. The master shows it
// only while it receives the file (Download); a padawan shows it only while it
// receives from the master (the 'transfer' stage = "Receive"). The master's
// 'transfer' step shows no percent: each padawan's own Receive row has it.
// Verify / Flash / Reboot are never byte-driven.
function isByteBearing(stage: FirmwareStage, isMaster: boolean): boolean {
  return isMaster ? stage === 'download' : stage === 'transfer';
}

function clampPercent(
  bytesSent: number | undefined,
  totalBytes: number | undefined,
): number | null {
  if (typeof totalBytes !== 'number' || totalBytes <= 0) return null;
  if (typeof bytesSent !== 'number') return null;
  // Clamp so a stale bytesSent overflow can't render as "117%".
  return Math.round(Math.max(0, Math.min(1, bytesSent / totalBytes)) * 100);
}

// Project one controller's server-side state onto the (phase, currentStage,
// failedStage) triple the row state machine consumes.
function deriveProgress(
  state: ControllerFlashStateBySlot | undefined,
  failedStage: FirmwareStage | null,
): { phase: FirmwarePhase; currentStage: FirmwareStage | null; failedStage: FirmwareStage | null } {
  if (state === undefined) return { phase: 'idle', currentStage: null, failedStage: null };
  switch (state.stage) {
    case 'QUEUED':
      // Accepted but nothing started — every row pending.
      return { phase: 'flashing', currentStage: null, failedStage: null };
    case 'UPLOADING_TO_MASTER':
    case 'SENDING':
    case 'VERIFYING':
    case 'FLASHING':
    case 'REBOOTING':
      return {
        phase: 'flashing',
        currentStage: mapServerStageToUiStage(state.stage),
        failedStage: null,
      };
    case 'FINALIZING':
      // Post-reboot heartbeat wait — surface Reboot as the active row.
      return { phase: 'flashing', currentStage: 'reboot', failedStage: null };
    case 'VERSION_CONFIRMED':
      return { phase: 'done', currentStage: null, failedStage: null };
    case 'FAILED':
      return { phase: 'failed', currentStage: null, failedStage };
  }
}

// The master's part in a job it isn't a target of; it skips the other stages.
const RELAY_STAGES: ReadonlySet<FirmwareStage> = new Set(['download', 'transfer']);

/**
 * Build the 5-row column model for a single controller from its own state.
 * A master that only relays the job has none: see `relayStageColumn`.
 */
export function controllerStageColumn(
  controller: Pick<FirmwareControllerView, 'id' | 'label' | 'glyph' | 'isMaster'>,
  state: ControllerFlashStateBySlot | undefined,
  options: ControllerStageColumnOptions = {},
): StageColumnModel {
  const role = state === undefined ? 'idle' : controller.isMaster ? 'master' : 'padawan';
  return buildColumn(controller, role, state, options);
}

// How far along a controller is. FAILED has no place in the order.
const STAGE_PROGRESS: Record<Exclude<ServerFwStage, 'FAILED'>, number> = {
  QUEUED: 0,
  UPLOADING_TO_MASTER: 1,
  SENDING: 2,
  VERIFYING: 3,
  FLASHING: 4,
  REBOOTING: 5,
  FINALIZING: 6,
  VERSION_CONFIRMED: 7,
};

// The relay's steps are done only when every padawan is past them. A FAILED one
// needs nothing more, so it counts only when all have failed.
function furthestBehind(
  states: readonly ControllerFlashStateBySlot[],
): ControllerFlashStateBySlot | undefined {
  const progressOf = (s: ControllerFlashStateBySlot) =>
    s.stage === 'FAILED' ? Infinity : STAGE_PROGRESS[s.stage];
  return states.reduce<ControllerFlashStateBySlot | undefined>(
    (behind, s) => (behind === undefined || progressOf(s) < progressOf(behind) ? s : behind),
    undefined,
  );
}

/**
 * Build the column for a master that isn't a target of the job but relays it:
 * the server uploads the file to the master, which sends it to each padawan.
 * The master has no state of its own in such a job, so Download and Transfer
 * follow the padawan furthest behind (the server reports the upload on every
 * target).
 */
export function relayStageColumn(
  master: Pick<FirmwareControllerView, 'id' | 'label' | 'glyph'>,
  padawanStates: readonly ControllerFlashStateBySlot[],
  options: ControllerStageColumnOptions = {},
): StageColumnModel {
  return buildColumn(
    { ...master, isMaster: true },
    'relay',
    furthestBehind(padawanStates),
    options,
  );
}

/**
 * Build the 5-row column model for a role and the state it follows.
 *
 * Role rules applied on top of the row state machine:
 *  - Padawan Download row → 'na' ("Master only"); padawans never download.
 *  - Relay rows after Transfer → 'na' ("Not being flashed").
 *  - Step-2 label = "Transfer" (master) / "Receive" (padawan); same stage id.
 *  - Percent attaches to the byte-bearing row (master Download, padawan
 *    Receive): live % while current, 100% when done. A padawan Receive
 *    suppresses the stale full-bar carried over from the upload phase (starts
 *    at 0).
 */
function buildColumn(
  controller: Pick<FirmwareControllerView, 'id' | 'label' | 'glyph' | 'isMaster'>,
  role: StageColumnRole,
  state: ControllerFlashStateBySlot | undefined,
  options: ControllerStageColumnOptions,
): StageColumnModel {
  const { isMaster } = controller;
  const progress = deriveProgress(state, options.failedStage ?? null);
  // `'bytesSent' in state` narrows to the in-flight union arm that carries bytes.
  const bytes = state !== undefined && 'bytesSent' in state ? state : null;

  const rows: StageBoardRow[] = FIRMWARE_STAGES.map((stage, i) => {
    let rowState: StageBoardRowState = stageRowState({
      stage,
      phase: progress.phase,
      currentStage: progress.currentStage,
      failedStage: progress.failedStage,
    });
    const skippedByRelay = role === 'relay' && !RELAY_STAGES.has(stage);
    if ((stage === 'download' && !isMaster) || skippedByRelay) rowState = 'na';

    const labelKey: StageRowLabelKey =
      stage === 'transfer'
        ? isMaster
          ? 'firmware_view.stages.transfer.label'
          : 'firmware_view.stages.receive.label'
        : `firmware_view.stages.${stage}.label`;

    const hintKey: StageRowHintKey = skippedByRelay
      ? 'firmware_view.stages.not_flashed'
      : stage === 'download' && !isMaster
        ? 'firmware_view.stages.master_only'
        : stage === 'transfer'
          ? isMaster
            ? 'firmware_view.stages.transfer.hint'
            : 'firmware_view.stages.receive.hint'
          : `firmware_view.stages.${stage}.hint`;

    let percent: number | null = null;
    if (isByteBearing(stage, isMaster)) {
      if (rowState === 'current') {
        const raw = bytes !== null ? clampPercent(bytes.bytesSent, bytes.totalBytes) : null;
        // A padawan Receive that's still in progress but reads a full bar is
        // the upload byte-count carried into the send phase (the orchestrator
        // re-emits the prior stage's bytes on the transition), NOT real receive
        // progress — start at 0 until a genuine deploy-progress event arrives.
        // Accepted tradeoff: if a receive genuinely peaks at 100% while still
        // 'current' (the final byte update lands a frame before the VERIFYING
        // transition), this shows 0 for that one frame. It self-heals on the
        // next event — the row flips to 'done' and shows 100%; no correctness
        // impact, only a possible 1-frame blip at the very end of transfer.
        percent = !isMaster && raw === 100 ? 0 : raw;
      } else if (rowState === 'done') {
        percent = 100;
      }
    }

    return { stage, state: rowState, index: i + 1, labelKey, hintKey, percent };
  });

  return {
    id: controller.id,
    label: controller.label,
    glyph: controller.glyph,
    isMaster,
    role,
    rows,
  };
}
