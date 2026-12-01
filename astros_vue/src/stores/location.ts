import { ref } from 'vue';
import { defineStore } from 'pinia';
import type { ControllerLocation, LocationCollection } from '@/models';
import { Location } from '@/enums';
import apiService from '@/api/apiService';
import { LOCATIONS, LOCATIONS_LOAD } from '@/api/endpoints';
import { isAxiosError } from 'axios';
import {
  refusedReleaseMs,
  type RefusedReleaseMs,
  type ReleaseMsLocations,
} from '@/utils/maestroReleaseMs';

export type SaveLocationsResult =
  | { success: true }
  // releaseMsProblems: present when the server refused release times (T-013's 400)
  | { success: false; error: string; releaseMsProblems?: RefusedReleaseMs[] };

export const useLocationStore = defineStore('location', () => {
  const coreLocation = ref<ControllerLocation | null>(null);
  const domeLocation = ref<ControllerLocation | null>(null);
  const bodyLocation = ref<ControllerLocation | null>(null);
  const isLoading = ref(false);
  const isSaving = ref(false);

  async function loadLocationsFromApi() {
    isLoading.value = true;
    try {
      const response = await apiService.get(LOCATIONS_LOAD);

      if (response.coreModule) {
        coreLocation.value = response.coreModule;
      }
      if (response.domeModule) {
        domeLocation.value = response.domeModule;
      }
      if (response.bodyModule) {
        bodyLocation.value = response.bodyModule;
      }

      return { success: true, data: response };
    } catch (error) {
      console.error('Failed to load locations:', error);
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      isLoading.value = false;
    }
  }

  async function saveLocationsToApi(): Promise<SaveLocationsResult> {
    // A refusal's positions index what was sent, so send a copy: the saving
    // overlay stops the mouse, but not edits made from the keyboard.
    const sent: ReleaseMsLocations = JSON.parse(
      JSON.stringify({
        coreModule: coreLocation.value,
        domeModule: domeLocation.value,
        bodyModule: bodyLocation.value,
      }),
    );
    try {
      isSaving.value = true;

      await apiService.put(LOCATIONS, sent);

      return { success: true };
    } catch (error) {
      console.error('Failed to save locations:', error);
      const message = error instanceof Error ? error.message : String(error);
      const releaseMsProblems =
        isAxiosError(error) && error.response?.status === 400
          ? refusedReleaseMs(sent, error.response.data)
          : null;
      return releaseMsProblems
        ? { success: false, error: message, releaseMsProblems }
        : { success: false, error: message };
    } finally {
      isSaving.value = false;
    }
  }

  function setLocation(locationEnum: Location, location: ControllerLocation) {
    switch (locationEnum) {
      case Location.CORE:
        coreLocation.value = location;
        break;
      case Location.DOME:
        domeLocation.value = location;
        break;
      case Location.BODY:
        bodyLocation.value = location;
        break;
    }
  }

  function getLocation(locationEnum: Location) {
    switch (locationEnum) {
      case Location.CORE:
        return coreLocation.value;
      case Location.DOME:
        return domeLocation.value;
      case Location.BODY:
        return bodyLocation.value;
      default:
        return null;
    }
  }

  function getLocationCollection(): LocationCollection {
    return {
      coreModule: coreLocation.value as ControllerLocation,
      domeModule: domeLocation.value as ControllerLocation,
      bodyModule: bodyLocation.value as ControllerLocation,
    };
  }

  function clearLocation(locationEnum: Location) {
    switch (locationEnum) {
      case Location.CORE:
        coreLocation.value = null;
        break;
      case Location.DOME:
        domeLocation.value = null;
        break;
      case Location.BODY:
        bodyLocation.value = null;
        break;
    }
  }

  function clearAllLocations() {
    coreLocation.value = null;
    domeLocation.value = null;
    bodyLocation.value = null;
  }

  return {
    coreLocation,
    domeLocation,
    bodyLocation,
    isLoading,
    isSaving,
    loadLocationsFromApi,
    saveLocationsToApi,
    setLocation,
    getLocation,
    getLocationCollection,
    clearLocation,
    clearAllLocations,
  };
});
