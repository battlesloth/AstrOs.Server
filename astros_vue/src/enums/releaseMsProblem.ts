// Mirrors astros_api/src/models/control_module/uart/sub_modules/maestro/release_ms.ts
// ReleaseMsProblem: the wire codes in a refused save's `problems` list
// (pinned by enums/__tests__/releaseMsProblem.spec.ts).
export enum ReleaseMsProblem {
  // not a finite whole number of ms
  NotInteger = 'RELEASE_MS_NOT_INTEGER',
  // a whole number outside RELEASE_MS_MIN–RELEASE_MS_MAX
  OutOfRange = 'RELEASE_MS_OUT_OF_RANGE',
}
