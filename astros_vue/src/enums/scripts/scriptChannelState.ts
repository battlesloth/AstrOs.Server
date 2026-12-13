// Mirrors astros_api/src/models/scripts/script_channel_state.ts
// ScriptChannelState: whether a script channel's channel, as stored now, can
// still play the script's events. The API works it out on every load; wire
// codes, append only.
// src/enums/__tests__/scriptChannelState.spec.ts pins the two copies together.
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
