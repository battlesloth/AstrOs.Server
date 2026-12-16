import { compareTags, isSameVersion } from '@/utils/version';
import type { FirmwareControllerView, FirmwareStatusPillKind } from '@/types/firmware';

export interface SelectModePillInput {
  controller: FirmwareControllerView;
  target: string | null;
}

/**
 * Right-column pill in select mode. Priority: offline > downgrade > upToDate > none.
 * Order matters — an offline controller whose current happens to equal target must
 * render as offline (so the operator sees it can't participate), not upToDate.
 *
 * `upToDate` means the same version by `isSameVersion` (`1.3.0-RC.1` is on
 * `v1.3.0-RC.1`). For a board that isn't offline, returns null, so the row
 * shows no pill on the right, when:
 * - no target is picked;
 * - either version doesn't parse: an unknown board (`—`), a malformed version
 *   or release tag, or the upload's `local-build` target;
 * - an upgrade is waiting to be selected (current below the target).
 */
export function selectModePillKind(input: SelectModePillInput): FirmwareStatusPillKind | null {
  const { controller, target } = input;
  if (controller.status === 'down') return 'offline';
  if (target !== null) {
    const cmp = compareTags(controller.current, target);
    if (!Number.isNaN(cmp) && cmp > 0) return 'downgrade';
    if (isSameVersion(controller.current, target)) return 'upToDate';
  }
  return null;
}
