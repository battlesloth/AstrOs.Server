import { describe, it, expect } from 'vitest';
import {
  FIRMWARE_STAGES,
  stageRowState,
  controllerStageColumn,
  relayStageColumn,
  type StageColumnModel,
} from '@/utils/firmwareStageBoard';
import type {
  ControllerFlashStateBySlot,
  FirmwareControllerView,
  FirmwareStage,
} from '@/types/firmware';

// ---------- moved stageRowState coverage ----------
function rowStates(
  phase: 'flashing' | 'done' | 'failed',
  current: FirmwareStage | null,
  failed: FirmwareStage | null = null,
) {
  return FIRMWARE_STAGES.map((stage) =>
    stageRowState({ stage, phase, currentStage: current, failedStage: failed }),
  );
}

describe('stageRowState', () => {
  it('marks earlier stages done, current stage current, later idle (flashing)', () => {
    // order: download, transfer, verify, flash, reboot
    expect(rowStates('flashing', 'verify')).toEqual(['done', 'done', 'current', 'idle', 'idle']);
  });

  it('marks all rows done when phase is done', () => {
    expect(rowStates('done', null)).toEqual(['done', 'done', 'done', 'done', 'done']);
  });

  it('marks the failed stage failed, earlier done, later idle', () => {
    expect(rowStates('failed', null, 'transfer')).toEqual([
      'done',
      'failed',
      'idle',
      'idle',
      'idle',
    ]);
  });

  it('renders all idle when flashing with null current stage', () => {
    expect(rowStates('flashing', null)).toEqual(['idle', 'idle', 'idle', 'idle', 'idle']);
  });

  it('renders all idle when failed with null failed stage', () => {
    expect(rowStates('failed', null, null)).toEqual(['idle', 'idle', 'idle', 'idle', 'idle']);
  });
});

// ---------- controllerStageColumn ----------
const master: Pick<FirmwareControllerView, 'id' | 'label' | 'glyph' | 'isMaster'> = {
  id: 'body',
  label: 'Body',
  glyph: 'B',
  isMaster: true,
};
const padawan: Pick<FirmwareControllerView, 'id' | 'label' | 'glyph' | 'isMaster'> = {
  id: 'core',
  label: 'Core',
  glyph: 'C',
  isMaster: false,
};

function byStage(col: StageColumnModel, stage: string) {
  const row = col.rows.find((r) => r.stage === stage);
  if (row === undefined) throw new Error(`no row for ${stage}`);
  return row;
}

describe('controllerStageColumn — not in update', () => {
  it('renders role idle when state is undefined', () => {
    const col = controllerStageColumn(padawan, undefined);
    expect(col.role).toBe('idle');
  });

  it('still marks padawan Download as na when not in update', () => {
    const col = controllerStageColumn(padawan, undefined);
    expect(byStage(col, 'download').state).toBe('na');
    expect(byStage(col, 'download').hintKey).toBe('firmware_view.stages.master_only');
  });

  it('keeps master Download as idle (not na) when not in update', () => {
    const col = controllerStageColumn(master, undefined);
    expect(col.role).toBe('idle');
    expect(byStage(col, 'download').state).toBe('idle');
  });
});

describe('controllerStageColumn — master', () => {
  it('marks Download current with live percent while uploading', () => {
    const state: ControllerFlashStateBySlot = {
      controllerId: 'body',
      stage: 'UPLOADING_TO_MASTER',
      bytesSent: 50,
      totalBytes: 100,
    };
    const col = controllerStageColumn(master, state);
    expect(col.role).toBe('master');
    expect(byStage(col, 'download').state).toBe('current');
    expect(byStage(col, 'download').percent).toBe(50);
    expect(byStage(col, 'transfer').labelKey).toBe('firmware_view.stages.transfer.label');
  });

  it('marks completed Download as done with 100% once sending', () => {
    const state: ControllerFlashStateBySlot = {
      controllerId: 'body',
      stage: 'SENDING',
      bytesSent: 10,
      totalBytes: 100,
    };
    const col = controllerStageColumn(master, state);
    expect(byStage(col, 'download').state).toBe('done');
    expect(byStage(col, 'download').percent).toBe(100);
    expect(byStage(col, 'transfer').state).toBe('current');
    // The percent is on each padawan's Receive row, not the master's Transfer.
    expect(byStage(col, 'transfer').percent).toBeNull();
  });

  it('surfaces Reboot as current (not idle) during FINALIZING', () => {
    const state: ControllerFlashStateBySlot = {
      controllerId: 'body',
      stage: 'FINALIZING',
      pendingDetail: 'waiting_heartbeat',
    };
    const col = controllerStageColumn(master, state);
    expect(byStage(col, 'reboot').state).toBe('current');
    expect(byStage(col, 'download').state).toBe('done');
    expect(byStage(col, 'flash').state).toBe('done');
    expect(byStage(col, 'reboot').percent).toBeNull();
  });
});

describe('controllerStageColumn — padawan', () => {
  it('renders Download na (Master only) and Receive current with live percent', () => {
    const state: ControllerFlashStateBySlot = {
      controllerId: 'core',
      stage: 'SENDING',
      bytesSent: 54,
      totalBytes: 100,
    };
    const col = controllerStageColumn(padawan, state);
    expect(col.role).toBe('padawan');
    expect(byStage(col, 'download').state).toBe('na');
    const receive = byStage(col, 'transfer');
    expect(receive.state).toBe('current');
    expect(receive.percent).toBe(54);
    expect(receive.labelKey).toBe('firmware_view.stages.receive.label');
    expect(receive.hintKey).toBe('firmware_view.stages.receive.hint');
  });

  it('starts Receive at 0 when the byte count is the stale full bar carried from upload', () => {
    // On the upload→send transition the orchestrator re-emits the upload byte
    // count (== totalBytes) before real deploy progress arrives. A Receive
    // that's still 'current' but reads a full bar is that stale value, so it
    // shows 0, not 100.
    const state: ControllerFlashStateBySlot = {
      controllerId: 'core',
      stage: 'SENDING',
      bytesSent: 100,
      totalBytes: 100,
    };
    const col = controllerStageColumn(padawan, state);
    const receive = byStage(col, 'transfer');
    expect(receive.state).toBe('current');
    expect(receive.percent).toBe(0);
  });

  it('marks all real steps done on VERSION_CONFIRMED but keeps Download na', () => {
    const state: ControllerFlashStateBySlot = {
      controllerId: 'core',
      stage: 'VERSION_CONFIRMED',
      finalVersion: 'v1.4.2',
    };
    const col = controllerStageColumn(padawan, state);
    expect(byStage(col, 'download').state).toBe('na');
    expect(byStage(col, 'transfer').state).toBe('done');
    // A completed Receive shows 100% (the done branch, mirroring master Download).
    expect(byStage(col, 'transfer').percent).toBe(100);
    expect(byStage(col, 'reboot').state).toBe('done');
  });

  it('never carries a percent on na / idle / failed byte-bearing rows', () => {
    // Locks the percent gating: percent attaches ONLY to a byte-bearing row in
    // 'current' or 'done'. A mutation dropping the rowState checks would surface
    // a number on these rows.
    const notInUpdate = controllerStageColumn(padawan, undefined);
    expect(byStage(notInUpdate, 'download').state).toBe('na');
    expect(byStage(notInUpdate, 'download').percent).toBeNull();

    const queued = controllerStageColumn(padawan, { controllerId: 'core', stage: 'QUEUED' });
    expect(byStage(queued, 'transfer').state).toBe('idle');
    expect(byStage(queued, 'transfer').percent).toBeNull();

    const failed = controllerStageColumn(
      padawan,
      { controllerId: 'core', stage: 'FAILED', error: 'hash_mismatch' },
      { failedStage: 'transfer' },
    );
    expect(byStage(failed, 'transfer').state).toBe('failed');
    expect(byStage(failed, 'transfer').percent).toBeNull();
  });
});

describe('controllerStageColumn — failed', () => {
  it('uses the supplied failedStage to mark the failure row', () => {
    const state: ControllerFlashStateBySlot = {
      controllerId: 'body',
      stage: 'FAILED',
      error: 'hash_mismatch',
    };
    const col = controllerStageColumn(master, state, { failedStage: 'verify' });
    expect(byStage(col, 'verify').state).toBe('failed');
    expect(byStage(col, 'download').state).toBe('done');
    expect(byStage(col, 'reboot').state).toBe('idle');
  });
});

describe('controllerStageColumn — queued', () => {
  it('renders all rows idle with master role once queued', () => {
    const state: ControllerFlashStateBySlot = { controllerId: 'body', stage: 'QUEUED' };
    const col = controllerStageColumn(master, state);
    expect(col.role).toBe('master');
    expect(col.rows.map((r) => r.state)).toEqual(['idle', 'idle', 'idle', 'idle', 'idle']);
  });
});

describe('controllerStageColumn — clamp', () => {
  it('clamps a stale byte-count overflow to 100 on the current Download row', () => {
    const state: ControllerFlashStateBySlot = {
      controllerId: 'body',
      stage: 'UPLOADING_TO_MASTER',
      bytesSent: 1_200_000,
      totalBytes: 1_000_000,
    };
    const col = controllerStageColumn(master, state);
    expect(byStage(col, 'download').percent).toBe(100);
  });
});

describe('controllerStageColumn — failed (null stage)', () => {
  it('renders an all-idle column when FAILED with no attributable stage (current approximation)', () => {
    const state: ControllerFlashStateBySlot = {
      controllerId: 'body',
      stage: 'FAILED',
      error: 'aborted',
    };
    const col = controllerStageColumn(master, state, { failedStage: null });
    // Wire FAILED carries no stage; with failedStage null the rows can't
    // attribute the failure, so every row falls back to idle. Pinned so a
    // future column-level failure treatment is a deliberate, test-visible change.
    expect(col.role).toBe('master');
    expect(col.rows.map((r) => r.state)).toEqual(['idle', 'idle', 'idle', 'idle', 'idle']);
  });
});

describe('relayStageColumn — master forwarding a padawan-only job', () => {
  const states = (col: StageColumnModel) => col.rows.map((r) => r.state);
  const core = (
    stage: 'QUEUED' | 'UPLOADING_TO_MASTER' | 'SENDING' | 'VERIFYING' | 'FLASHING' | 'REBOOTING',
    bytesSent = 0,
  ): ControllerFlashStateBySlot => ({ controllerId: 'core', stage, bytesSent, totalBytes: 100 });
  const dome = (stage: 'SENDING' | 'FLASHING'): ControllerFlashStateBySlot => ({
    controllerId: 'dome',
    stage,
  });
  const coreFailed: ControllerFlashStateBySlot = {
    controllerId: 'core',
    stage: 'FAILED',
    error: 'data_retry_exceeded',
  };

  it('takes the relay role, with the steps it skips marked na', () => {
    const col = relayStageColumn(master, [core('QUEUED')]);
    expect(col.role).toBe('relay');
    expect(states(col)).toEqual(['idle', 'idle', 'na', 'na', 'na']);
    for (const stage of ['verify', 'flash', 'reboot']) {
      expect(byStage(col, stage).hintKey).toBe('firmware_view.stages.not_flashed');
    }
    expect(byStage(col, 'transfer').labelKey).toBe('firmware_view.stages.transfer.label');
    expect(byStage(col, 'transfer').hintKey).toBe('firmware_view.stages.transfer.hint');
  });

  it('shows the upload on Download with its live percent', () => {
    const col = relayStageColumn(master, [core('UPLOADING_TO_MASTER', 50)]);
    expect(states(col)).toEqual(['current', 'idle', 'na', 'na', 'na']);
    expect(byStage(col, 'download').percent).toBe(50);
  });

  it('shows Transfer current, without a percent, while a padawan receives', () => {
    const col = relayStageColumn(master, [core('SENDING', 30)]);
    expect(states(col)).toEqual(['done', 'current', 'na', 'na', 'na']);
    expect(byStage(col, 'download').percent).toBe(100);
    expect(byStage(col, 'transfer').percent).toBeNull();
  });

  it.each([
    core('VERIFYING'),
    core('FLASHING'),
    core('REBOOTING'),
    { controllerId: 'core', stage: 'FINALIZING', pendingDetail: 'waiting' } as const,
    { controllerId: 'core', stage: 'VERSION_CONFIRMED', finalVersion: '1.4.2' } as const,
  ])('keeps both steps done once the padawan is at $stage', (state) => {
    const col = relayStageColumn(master, [state]);
    expect(states(col)).toEqual(['done', 'done', 'na', 'na', 'na']);
  });

  it('follows the padawan furthest behind, whatever the order', () => {
    const behind = dome('SENDING');
    const ahead = core('FLASHING');
    expect(states(relayStageColumn(master, [ahead, behind]))[1]).toBe('current');
    expect(states(relayStageColumn(master, [behind, ahead]))[1]).toBe('current');
  });

  // The server puts every padawan at SENDING when the upload ends, and the
  // firmware serves them one at a time, so a waiting one reads SENDING while
  // the first goes on to confirmed.
  it.each([
    core('VERIFYING'),
    core('REBOOTING'),
    { controllerId: 'core', stage: 'FINALIZING', pendingDetail: 'waiting' } as const,
    { controllerId: 'core', stage: 'VERSION_CONFIRMED', finalVersion: '1.4.2' } as const,
  ])('keeps Transfer current while one padawan is at SENDING and another at $stage', (ahead) => {
    expect(states(relayStageColumn(master, [ahead, dome('SENDING')]))[1]).toBe('current');
  });

  it.each([
    { other: dome('SENDING'), transfer: 'current' },
    {
      other: { controllerId: 'dome', stage: 'VERSION_CONFIRMED', finalVersion: '1.4.2' } as const,
      transfer: 'done',
    },
  ])('skips a failed padawan when the other is at $other.stage', ({ other, transfer }) => {
    for (const order of [
      [coreFailed, other],
      [other, coreFailed],
    ]) {
      const col = relayStageColumn(master, order, { failedStage: 'transfer' });
      expect(states(col)).toEqual(['done', transfer, 'na', 'na', 'na']);
    }
  });

  it('marks the relay step that failed when every padawan failed', () => {
    const domeFailed: ControllerFlashStateBySlot = { ...coreFailed, controllerId: 'dome' };
    const at = (failedStage: FirmwareStage | null) =>
      states(relayStageColumn(master, [coreFailed, domeFailed], { failedStage }));
    expect(at('download')).toEqual(['failed', 'idle', 'na', 'na', 'na']);
    expect(at('transfer')).toEqual(['done', 'failed', 'na', 'na', 'na']);
    // Failed after the relay's part: the padawan's own column shows it.
    expect(at('flash')).toEqual(['done', 'done', 'na', 'na', 'na']);
    // No stage known (the upload never began): no row is blamed.
    expect(at(null)).toEqual(['idle', 'idle', 'na', 'na', 'na']);
  });
});
