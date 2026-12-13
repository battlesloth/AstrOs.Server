// Whether a script channel's channel, as stored now, can still play the
// script's events; the scripter's load, the upload refusal and the Scripts
// page's badge share it
// (.docs/specs/20261202-1059-scripter-repair-wizard-design.md § Seam session).
// scriptChannelState (src/scripting/script_channel_state.ts) works it out; the
// API sends it on every script channel. Wire codes: append only. Vue mirrors
// them in astros_vue/src/enums/scripts/scriptChannelState.ts.
export enum ScriptChannelState {
  Ok = 'ok',
  // a GPIO or Maestro channel turned off on the Modules page
  Disabled = 'disabled',
  // the channel's row is gone (its module was deleted), or its type is one
  // the server doesn't load (only a hand edit makes one)
  Missing = 'missing',
  // a Maestro channel switched between servo and digital since the script
  // used it
  TypeChanged = 'typeChanged',
}
