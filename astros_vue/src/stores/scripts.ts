import apiService from '@/api/apiService';
import { SCRIPTS, SCRIPTS_ALL, SCRIPTS_COPY, SCRIPTS_RUN, SCRIPTS_UPLOAD } from '@/api/endpoints';
import type { Script, ScriptStatus, SkippedSpan, UploadProblem } from '@/models';
import { SCRIPT_NOT_CONVERTED_MESSAGE } from '@/enums/scriptUploadProblem';
import { refusedField, type RefusedControllers } from '@/utils/firmwareRefusal';
import { isAxiosError } from 'axios';
import { defineStore } from 'pinia';
import { ref } from 'vue';

/**
 * The problems of a refused upload (`422 { message: 'script_not_converted',
 * problems }`, T-026), skipping entries that aren't objects. Empty for any
 * other failure, and for a refusal with no readable entry, which then counts
 * as any other failure.
 */
function refusedUploadProblems(error: unknown): UploadProblem[] {
  if (!isAxiosError(error) || error.response?.status !== 422) return [];
  const body: unknown = error.response.data;
  if (typeof body !== 'object' || body === null) return [];
  const { message, problems } = body as Record<string, unknown>;
  if (message !== SCRIPT_NOT_CONVERTED_MESSAGE || !Array.isArray(problems)) return [];
  return problems.filter(
    (entry): entry is UploadProblem => typeof entry === 'object' && entry !== null,
  );
}

export const useScriptsStore = defineStore('scripts', () => {
  const scripts = ref<Script[]>([]);
  const isLoading = ref(false);
  const isSaving = ref(false);

  async function loadScripts() {
    isLoading.value = true;
    try {
      const response = (await apiService.get(SCRIPTS_ALL)) as Script[];
      scripts.value = [...response];
      return { success: true, data: response };
    } catch (error) {
      console.error('Failed to load scripts:', error);
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      isLoading.value = false;
    }
  }

  async function saveScripts() {
    isSaving.value = true;
    try {
      await apiService.post(SCRIPTS_ALL, scripts.value);
      return { success: true };
    } catch (error) {
      console.error('Failed to save scripts:', error);
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      isSaving.value = false;
    }
  }

  async function copyScript(scriptId: string) {
    try {
      const response = (await apiService.post(SCRIPTS_COPY, { id: scriptId })) as Script;
      scripts.value.push(response);
      return { success: true, data: response };
    } catch (error) {
      console.error('Failed to copy script:', error);
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  async function deleteScript(scriptId: string) {
    try {
      await apiService.delete(SCRIPTS, { id: scriptId });
      scripts.value = scripts.value.filter((s) => s.id !== scriptId);
      return { success: true };
    } catch (error) {
      console.error('Failed to delete script:', error);
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  async function uploadScript(scriptId: string): Promise<
    | { success: true; skipped: SkippedSpan[] }
    | {
        success: false;
        error: string;
        problems: UploadProblem[];
        // A controller below the firmware minimum (T-040): nothing was sent.
        refused?: RefusedControllers;
      }
  > {
    try {
      const reply = await apiService.get(SCRIPTS_UPLOAD, { id: scriptId });
      // Random spans the server sent as buffers (T-010). A server from before
      // T-010 sends no list, which means none were reported.
      const skipped: SkippedSpan[] = Array.isArray(reply?.skipped) ? reply.skipped : [];
      return { success: true, skipped };
    } catch (error) {
      console.error('Failed to upload script:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        problems: refusedUploadProblems(error),
        ...refusedField(error),
      };
    }
  }

  async function runScript(scriptId: string): Promise<
    | { success: true }
    // `refused`: a controller below the firmware minimum (T-040); nothing ran.
    | { success: false; error: string; refused?: RefusedControllers }
  > {
    try {
      await apiService.get(SCRIPTS_RUN, { id: scriptId });
      return { success: true };
    } catch (error) {
      console.error('Failed to run script:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        ...refusedField(error),
      };
    }
  }

  async function updateScriptStatus(status: ScriptStatus) {
    const script = scripts.value.find((s) => s.id === status.scriptId);
    if (script) {
      // Update the script's deployment status based on the incoming status
      script.deploymentStatus = {
        ...script.deploymentStatus,
        [status.locationId]: {
          date: status.date,
          value: status.status,
        },
      };
    } else {
      console.warn(`Script status update skipped: script ${status.scriptId} not found in store`);
    }
  }

  return {
    scripts,
    isLoading,
    isSaving,
    loadScripts,
    saveScripts,
    deleteScript,
    copyScript,
    uploadScript,
    runScript,
    updateScriptStatus,
  };
});
