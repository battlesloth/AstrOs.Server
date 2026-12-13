// One step's choice in the scripter's repair wizard (T-036), keyed on the
// script channel's own id: two missing channels share a placeholder
// moduleChannel, so its id can't tell them apart. applyRepairs (stores/scripter)
// takes one choice per broken channel and applies them all or none.
export type RepairChoice =
  | { scriptChannelId: string; action: 'reassign'; resourceId: string }
  | { scriptChannelId: string; action: 'remove' };
