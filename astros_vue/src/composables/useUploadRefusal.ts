import { useI18n } from 'vue-i18n';
import { useToast } from '@/composables/useToast';
import { ScriptUploadProblem } from '@/enums/scriptUploadProblem';
import type { UploadProblem } from '@/models';

// As long as T-010's skipped-span warnings: the script didn't reach the
// controllers, and the toast is the only place that says why.
const UPLOAD_REFUSED_ERROR_MS = 10_000;

// Shows why the server refused an upload (T-026): one error for events whose
// channel is disabled or can't be found, fixed on the Modules page; one for
// events that can't be sent as stored, fixed in the script; one for channels
// deleted or switched between servo and digital, fixed by opening the script
// (T-037); and one, without a count, for anything else (a read failure, an
// unexpected error, or a code from a newer server), which only the server log
// explains. Call from setup.
export function useUploadRefusal() {
  const { t } = useI18n();
  const { error } = useToast();

  return (problems: readonly UploadProblem[]) => {
    const channel = problems.filter(
      (p) => p.code === ScriptUploadProblem.ChannelUnavailable,
    ).length;
    const event = problems.filter((p) => p.code === ScriptUploadProblem.EventInvalid).length;
    const repair = problems.filter((p) => p.code === ScriptUploadProblem.ChannelNeedsRepair).length;
    const other = problems.length - channel - event - repair;

    if (channel > 0) {
      error(t('scripts_view.upload_refused_channel', { count: channel }), UPLOAD_REFUSED_ERROR_MS);
    }
    if (event > 0) {
      error(t('scripts_view.upload_refused_event', { count: event }), UPLOAD_REFUSED_ERROR_MS);
    }
    if (repair > 0) {
      error(t('scripts_view.upload_refused_repair', { count: repair }), UPLOAD_REFUSED_ERROR_MS);
    }
    if (other > 0) {
      error(t('scripts_view.upload_refused_failed'), UPLOAD_REFUSED_ERROR_MS);
    }
  };
}
