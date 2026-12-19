import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { useScriptResources } from '@/composables/useScriptResources';
import { useLocationStore } from './location';
import apiService from '@/api/apiService';
import { SCRIPTS } from '@/api/endpoints';
import type {
  Channel,
  ChannelDetails,
  CopyTarget,
  ModuleChannelType,
  RepairChoice,
  Script,
  ScriptChannel,
  ScriptChannelLabel,
  ScriptChannelResource,
  ScriptEvent,
  ScriptStatus,
} from '@/models';
import {
  ModuleSubType,
  ScriptChannelType,
  ScriptChannelState,
  Location,
  UploadStatus,
} from '@/enums';
import { v4 as uuid } from 'uuid';
import { moduleChannelTypeFromSubType } from '@/models';
import { useEventConverter } from '@/composables/useEventConverter';
import type { ChannelTestValue } from '@/models/scripter/channelTestValue';
import { generateShortId } from '@/utils/shortId';
import { findCopyConflict } from '@/utils/spanRules';

export const useScripterStore = defineStore('scripter', () => {
  const isLoading = ref(false);
  const isSaving = ref(false);
  const script = ref<Script | null>(null);
  // `script` as it was loaded, created or last saved. Whatever assigns `script`
  // sets this too; all else changes the script in place (saveScript relies on it).
  const savedSnapshot = ref<string>('');

  const locationsStore = useLocationStore();

  function editableSnapshot(s: Script): string {
    return JSON.stringify({
      id: s.id,
      scriptName: s.scriptName,
      description: s.description,
      lastSaved: s.lastSaved,
      scriptChannels: s.scriptChannels,
    });
  }

  function takeSnapshot() {
    if (!script.value) {
      savedSnapshot.value = '';
      return;
    }
    savedSnapshot.value = editableSnapshot(script.value);
  }

  // The store outlives a visit. A script left behind, its changes perhaps
  // discarded, would be shown, saved and prompted about as the one opened next.
  function clearScript() {
    script.value = null;
    savedSnapshot.value = '';
  }

  const isDirty = computed(() => {
    if (!script.value || !savedSnapshot.value) return false;
    return editableSnapshot(script.value) !== savedSnapshot.value;
  });

  const { convertEventsForChannelType } = useEventConverter();

  const {
    loadResources,
    applyScript,
    getLocationDetailsList,
    getChannelDetailsMap,
    getChannelDetailsList,
    getScriptChannelResource,
    setChannelAvailability,
  } = useScriptResources();

  async function createNewScript() {
    clearScript();
    isLoading.value = true;
    try {
      const result = await locationsStore.loadLocationsFromApi();

      if (!result.success) {
        throw new Error(`Failed to load locations for scripter: ${result.error}`);
      }

      loadResources(locationsStore.getLocationCollection());

      const newScript: Script = {
        id: generateShortId('s'),
        scriptName: 'New Script',
        description: '',
        lastSaved: new Date('1970-01-01T00:00:00Z'),
        deploymentStatus: {
          [Location.BODY]: { date: undefined, value: UploadStatus.NOT_UPLOADED },
          [Location.CORE]: { date: undefined, value: UploadStatus.NOT_UPLOADED },
          [Location.DOME]: { date: undefined, value: UploadStatus.NOT_UPLOADED },
          [Location.UNKNOWN]: { date: undefined, value: UploadStatus.NOT_UPLOADED },
        },
        scriptChannels: [],
        durationDS: 0,
        playlistCount: 0,
        needsRepair: false,
      };

      script.value = newScript;
      applyScript(newScript);
      takeSnapshot();
      return { success: true };
    } catch (error) {
      console.error('Failed to create new script:', error);
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      isLoading.value = false;
    }
  }

  async function loadScripterData(scriptId: string) {
    clearScript();
    isLoading.value = true;
    try {
      const result = await locationsStore.loadLocationsFromApi();

      if (!result.success) {
        throw new Error(`Failed to load locations for scripter: ${result.error}`);
      }

      loadResources(locationsStore.getLocationCollection());

      const response = await apiService.get(`${SCRIPTS}/?id=${scriptId}`);

      if (!response) {
        throw new Error('Script not found');
      }

      const loadedScript = response as Script;

      script.value = loadedScript;
      applyScript(loadedScript);
      takeSnapshot();
      return { success: true };
    } catch (error) {
      console.error('Failed to load scripter data:', error);
      // an answer that can't be used may be in the store already
      clearScript();
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      isLoading.value = false;
    }
  }

  async function saveScript() {
    isSaving.value = true;
    try {
      console.log('channels to save:', script.value?.scriptChannels);

      const sent = script.value;
      const sentSnapshot = sent ? editableSnapshot(sent) : '';
      const response = await apiService.put(SCRIPTS, sent);

      if (!response || response.message !== 'success') {
        throw new Error('Failed to save script');
      }

      // As it was sent: an edit made since isn't saved. A script opened since,
      // the same one again included, took its own snapshot.
      if (script.value === sent) savedSnapshot.value = sentSnapshot;
      return { success: true };
    } catch (error) {
      console.error('Failed to save script:', error);
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      isSaving.value = false;
    }
  }

  function addChannel(
    resourceId: string,
    channelType: ScriptChannelType,
  ): {
    success: boolean;
    id: string;
    name: string;
  } {
    const resource = getScriptChannelResource(resourceId, channelType);
    if (!resource || !script.value) return { success: false, id: '', name: '' };

    const newChannel: ScriptChannel = {
      id: uuid(),
      scriptId: script.value.id,
      channelType: resource.scriptChannelType,
      parentModuleId: resource.parentModuleId,
      moduleChannelId: resource.channel.id,
      moduleChannelType: moduleChannelTypeFromSubType(resource.channel.moduleSubType),
      moduleChannel: resource.channel,
      maxDuration: 0,
      events: {},
      label: null,
      // a channel offered by the add dialog is enabled and of its lane's type
      channelState: ScriptChannelState.Ok,
    };

    script.value.scriptChannels.push(newChannel);
    setChannelAvailability(resourceId, channelType, false);

    return { success: true, id: newChannel.id, name: resource.name };
  }

  function getChannel(id: string): ScriptChannel | null {
    if (!script.value) return null;
    const channel = script.value.scriptChannels.find((ch) => ch.id === id);
    return channel || null;
  }

  function removeChannel(id: string) {
    if (!script.value) return;
    const index = script.value.scriptChannels.findIndex((ch) => ch.id === id);
    if (index === -1) {
      console.warn(`Channel with id ${id} not found in script.`);
      return;
    }
    const [removed] = script.value.scriptChannels.splice(index, 1);
    // A broken channel holds no resource (applyScript marks only ok ones), so
    // it frees none: its channel may be listed, and held by another lane.
    if (removed!.channelState === ScriptChannelState.Ok) {
      setChannelAvailability(removed!.moduleChannelId, removed!.channelType, true);
    }
  }

  function swapChannels(
    chAResourceId: string,
    chBResourceId: string,
    chType: ScriptChannelType,
  ): { success: boolean; error?: string; chA?: Channel; chB?: Channel } {
    if (!script.value) {
      return { success: false, error: 'No script loaded.' };
    }

    const resourceA = getScriptChannelResource(chAResourceId, chType);
    const resourceB = getScriptChannelResource(chBResourceId, chType);

    if (!resourceA || !resourceB) {
      return {
        success: false,
        error: `Channel resource not found: ${resourceA ? `chBResourceId:${chBResourceId}` : resourceB ? `chAResourceId:${chAResourceId}` : `chAResourceId:${chAResourceId}, chBResourceId:${chBResourceId}`}`,
      };
    }

    // A broken lane is set aside: it holds no resource, so a swap onto its
    // channel (listed, free) takes the unused-channel path and leaves it. A
    // swap from it never starts: getResourceIdByChannelId gives it no
    // resource. Only the wizard re-points a broken lane.
    const holds = (ch: ScriptChannel, resource: ScriptChannelResource) =>
      ch.channelState === ScriptChannelState.Ok && ch.moduleChannel.id === resource.channel.id;
    const idxA = script.value.scriptChannels.findIndex((ch) => holds(ch, resourceA));
    const idxB = script.value?.scriptChannels.findIndex((ch) => holds(ch, resourceB));

    if (idxA === undefined || idxA === -1) {
      return { success: false, error: `Channel with id ${chAResourceId} not found in script.` };
    }

    if (idxB === undefined || idxB === -1) {
      console.warn(
        `Channel with id ${chBResourceId} not found in script. Assume we are swapping for an unused channel.`,
      );
      setChannelAvailability(chAResourceId, chType, true);
      setChannelAvailability(chBResourceId, chType, false);
      swapToUnusedChannel(idxA, resourceA, resourceB);
    } else {
      swapTwoChannels(idxA, resourceA, idxB, resourceB);
    }

    const chAId = script.value.scriptChannels[idxA]!.id;
    let chBId: string = '';
    if (idxB !== -1) {
      chBId = script.value.scriptChannels[idxB]!.id;
    }

    return {
      success: true,
      chA: {
        id: chAId,
        name: resourceA.name,
        channelType: resourceA.scriptChannelType,
        events: [],
      },
      chB: {
        id: chBId,
        name: resourceB.name,
        channelType: resourceB.scriptChannelType,
        events: [],
      },
    };
  }

  function swapToUnusedChannel(
    index: number,
    original: ScriptChannelResource,
    replacement: ScriptChannelResource,
  ) {
    updateChannelValues(index, original, replacement);
  }

  function swapTwoChannels(
    idxA: number,
    resourceA: ScriptChannelResource,
    idxB: number,
    resourceB: ScriptChannelResource,
  ) {
    updateChannelValues(idxA, resourceA, resourceB);
    updateChannelValues(idxB, resourceB, resourceA);
  }

  function updateChannelValues(
    index: number,
    original: ScriptChannelResource,
    replacement: ScriptChannelResource,
  ) {
    const events = script.value!.scriptChannels[index]!.events;

    script.value!.scriptChannels[index]!.parentModuleId = replacement.parentModuleId;
    script.value!.scriptChannels[index]!.moduleChannelId = replacement.channel.id;
    script.value!.scriptChannels[index]!.channelType = replacement.scriptChannelType;
    script.value!.scriptChannels[index]!.moduleChannelType = moduleChannelTypeFromSubType(
      replacement.channel.moduleSubType,
    );
    script.value!.scriptChannels[index]!.moduleChannel = replacement.channel;
    // The label named the old channel; the API writes the new one on save.
    script.value!.scriptChannels[index]!.label = null;

    script.value!.scriptChannels[index]!.events = convertEventsForChannelType(
      events,
      original.channel.moduleSubType,
      replacement.channel,
    );
  }

  const LOCATION_RANK: Record<NonNullable<ScriptChannelLabel['locationName']>, number> = {
    [Location.BODY]: 0,
    [Location.CORE]: 1,
    [Location.DOME]: 2,
  };
  const NO_LOCATION_RANK = Object.keys(LOCATION_RANK).length;

  // The loaded script's broken channels (channelState not ok), in the order
  // the repair wizard shows them: body, core, dome, then no location; then by
  // name, with no name last (no label, or an empty channelName, which the
  // wizard heads "<No Name>"); then by id, so the order is stable.
  const brokenChannels = computed<ScriptChannel[]>(() =>
    (script.value?.scriptChannels ?? [])
      .filter((ch) => ch.channelState !== ScriptChannelState.Ok)
      .sort(compareBrokenChannels),
  );

  function compareBrokenChannels(a: ScriptChannel, b: ScriptChannel): number {
    const rank = (ch: ScriptChannel) =>
      ch.label?.locationName ? LOCATION_RANK[ch.label.locationName] : NO_LOCATION_RANK;
    if (rank(a) !== rank(b)) return rank(a) - rank(b);

    const nameA = a.label?.channelName || undefined;
    const nameB = b.label?.channelName || undefined;
    if (nameA !== undefined && nameB !== undefined) {
      const byName = nameA.localeCompare(nameB);
      if (byName !== 0) return byName;
    } else if (nameA !== undefined || nameB !== undefined) {
      return nameA !== undefined ? -1 : 1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  }

  // What a broken channel can be reassigned to: the free channels of its type
  // (the Add dialog's list), at any location, less the targets picked on the
  // wizard's other steps.
  function repairTargets(scriptChannelId: string, exclude: readonly string[]): ChannelDetails[] {
    const channel = getChannel(scriptChannelId);
    if (!channel) {
      // not "no free channel": a wrong id (a moduleChannel id, say) reads as one
      console.warn(`repairTargets: no channel '${scriptChannelId}' in the script.`);
      return [];
    }
    return getChannelDetailsList(channel.channelType, true).filter(
      (target) => !exclude.includes(target.id),
    );
  }

  // Applies the repair wizard's choices, one for each broken channel, all or
  // none: every choice, and every event conversion, is checked before the
  // script changes. Choices are keyed on the script channel's id, never its
  // moduleChannel: every missing channel's placeholder has the id ''. The changes
  // stay unsaved (the snapshot is untouched) until Save.
  function applyRepairs(
    choices: readonly RepairChoice[],
  ): { success: true } | { success: false; error: string } {
    const refuse = (error: string) => ({ success: false as const, error });
    if (!script.value) return refuse('No script loaded.');

    const broken = new Map(brokenChannels.value.map((ch) => [ch.id, ch]));
    const chosen = new Set<string>();
    const picked = new Set<string>();
    const reassigns: { channel: ScriptChannel; target: ScriptChannelResource }[] = [];

    for (const choice of choices) {
      const channel = broken.get(choice.scriptChannelId);
      if (!channel) {
        return refuse(`No broken channel '${choice.scriptChannelId}' in the script.`);
      }
      if (chosen.has(channel.id)) return refuse(`Two choices for channel '${channel.id}'.`);
      chosen.add(channel.id);

      if (choice.action === 'reassign') {
        const target = getScriptChannelResource(choice.resourceId, channel.channelType);
        if (!target?.available) {
          return refuse(`Channel '${choice.resourceId}' isn't free for channel '${channel.id}'.`);
        }
        if (picked.has(target.channelId)) {
          return refuse(`Channel '${choice.resourceId}' is picked twice.`);
        }
        picked.add(target.channelId);
        reassigns.push({ channel, target });
      } else if (choice.action !== 'remove') {
        return refuse(`Unknown repair action for channel '${channel.id}'.`);
      }
    }

    for (const id of broken.keys()) {
      if (!chosen.has(id)) return refuse(`No choice for broken channel '${id}'.`);
    }

    // The converter throws for a payload it can't convert (a hand edit, or a
    // Copy that refreshed a span's isServo: PLAN.md Backlog), and a throw on a
    // later channel or sub-type would leave the earlier ones converted: try
    // each on a copy first.
    for (const { channel, target } of reassigns) {
      try {
        convertChannelEvents(JSON.parse(JSON.stringify(channel.events)), target.channel);
      } catch (error) {
        console.error(
          'applyRepairs: event conversion refused',
          { scriptChannelId: channel.id, target: target.channelId },
          error,
        );
        const reason = error instanceof Error ? error.message : String(error);
        return refuse(
          `The events of channel '${channel.id}' can't move to '${target.channelId}': ${reason}`,
        );
      }
    }

    for (const { channel, target } of reassigns) {
      // converted before the channel is re-pointed, so a throw (the copy
      // passed, so none is expected) can't leave the channel re-pointed with
      // its events unconverted
      channel.events = convertChannelEvents(channel.events, target.channel);
      channel.parentModuleId = target.parentModuleId;
      channel.moduleChannelId = target.channel.id;
      channel.moduleChannelType = moduleChannelTypeFromSubType(target.channel.moduleSubType);
      channel.moduleChannel = target.channel;
      // the target was listed under the channel's type when the locations
      // were read, so then enabled and of that type
      channel.channelState = ScriptChannelState.Ok;
      // The label named the old channel; the API writes the new one on save.
      channel.label = null;
      setChannelAvailability(target.channelId, channel.channelType, false);
    }

    // A removed channel held no resource (applyScript marks only ok ones).
    const removed = new Set(
      choices.filter((c) => c.action === 'remove').map((c) => c.scriptChannelId),
    );
    const channels = script.value.scriptChannels;
    for (let i = channels.length - 1; i >= 0; i--) {
      if (removed.has(channels[i]!.id)) channels.splice(i, 1);
    }

    return { success: true };
  }

  // Converts each event from its own sub-type, never the channel's: a missing
  // channel's moduleChannel is the placeholder, sub-type none. Rewrites the
  // event objects in place, as a swap does, and returns the same map. Not
  // atomic across sub-types: applyRepairs tries it on a copy first, and
  // copyEvent gives it only the new copy.
  function convertChannelEvents(
    events: { [key: string]: ScriptEvent },
    toChannel: ModuleChannelType,
  ): { [key: string]: ScriptEvent } {
    const bySubType = new Map<ModuleSubType, { [key: string]: ScriptEvent }>();
    for (const [key, event] of Object.entries(events)) {
      const group = bySubType.get(event.moduleSubType) ?? {};
      group[key] = event;
      bySubType.set(event.moduleSubType, group);
    }
    for (const [subType, group] of bySubType) {
      convertEventsForChannelType(group, subType, toChannel);
    }
    return events;
  }

  function getResourceIdByChannelId(channelId: string): { success: boolean; resourceId?: string } {
    if (!script.value) {
      return { success: false };
    }

    const channel = script.value.scriptChannels.find((ch) => ch.id === channelId);
    // A broken lane holds no resource. Its moduleChannel can be a channel a
    // healthy lane holds now (listed again since the API read it), and a swap
    // from that id would move the healthy lane.
    if (!channel || channel.channelState !== ScriptChannelState.Ok) {
      return { success: false };
    }

    return { success: true, resourceId: channel.moduleChannel.id };
  }

  function addEventToChannel(
    channelId: string,
    event: ScriptEvent,
  ): { success: boolean; event: ScriptEvent | undefined; channelType: ScriptChannelType } {
    if (!script.value) {
      console.warn('No script loaded.');
      return { success: false, event: undefined, channelType: ScriptChannelType.NONE };
    }

    const idx = script.value?.scriptChannels.findIndex((ch) => ch.id === channelId);
    if (idx === undefined || idx === -1) {
      console.warn(`Channel with id ${channelId} not found in script.`);
      return { success: false, event: undefined, channelType: ScriptChannelType.NONE };
    }

    if (script.value) {
      script.value.scriptChannels[idx]!.events[event.id] = event;
    }

    console.log('channel events:', script.value.scriptChannels[idx]!.events);

    return {
      success: true,
      event: script.value.scriptChannels[idx]!.events[event.id],
      channelType: script.value.scriptChannels[idx]!.channelType,
    };
  }

  function removeEventFromChannel(channelId: string, eventId: string): { success: boolean } {
    if (!script.value) {
      console.warn('No script loaded.');
      return { success: false };
    }

    const idx = script.value?.scriptChannels.findIndex((ch) => ch.id === channelId);
    if (idx === undefined || idx === -1) {
      console.warn(`Channel with id ${channelId} not found in script.`);
      return { success: false };
    }

    if (script.value && script.value.scriptChannels[idx]!.events[eventId]) {
      delete script.value.scriptChannels[idx]!.events[eventId];
      return { success: true };
    } else {
      console.warn(`Event with id ${eventId} not found in channel ${channelId}.`);
      return { success: false };
    }
  }

  // An event's time as it is drawn and saved. The I2C, HCR and Kangaroo dialogs
  // store an emptied Event Time as '', which is 0 s.
  const timeOf = (event: ScriptEvent): number => Number(event.time);

  // The lanes an event can be copied to, in the timeline's order: the script's
  // other healthy lanes of its lane's type, each with what the copy, at the
  // event's own time, would conflict with there. Its own lane is left out: a
  // copy would always land on the original. Throws when one of the event's times,
  // or of those on the lanes (findOverlap), can't be read as a number.
  function copyTargets(channelId: string, eventId: string): CopyTarget[] {
    const source = getChannel(channelId);
    const event = source?.events[eventId];
    if (!source || !event) {
      console.warn(`copyTargets: no event '${eventId}' on channel '${channelId}'.`);
      return [];
    }
    const time = timeOf(event);
    const endTime = event.endTime ?? null;
    if (!Number.isFinite(time) || (endTime !== null && !Number.isFinite(endTime))) {
      throw new Error(
        `Event '${eventId}' has a time that is not a number: ${event.time}, ${event.endTime}`,
      );
    }

    const locationNames = new Map(
      getChannelDetailsList(source.channelType, false).map((d) => [d.id, d.locationName]),
    );
    return script
      .value!.scriptChannels.filter(
        (ch) =>
          ch.id !== source.id &&
          ch.channelType === source.channelType &&
          ch.channelState === ScriptChannelState.Ok,
      )
      .map((ch) => ({
        channelId: ch.id,
        name: ch.moduleChannel.channelName,
        locationName: locationNames.get(ch.moduleChannelId) ?? '',
        conflict: findCopyConflict(
          Object.values(ch.events).map((e) => ({
            id: e.id,
            time: timeOf(e),
            endTime: e.endTime ?? null,
          })),
          time,
          endTime,
        ),
      }));
  }

  // Copies an event to each channel given, at its own time, all or none: every
  // copy is checked, built and converted before the first is added. Returns
  // the store's own (reactive) events, which the timeline's boxes must hold
  // for a drag to count as a change. The copies stay unsaved until Save, which
  // also gives a Maestro event its channel's number.
  function copyEvent(
    channelId: string,
    eventId: string,
    targetChannelIds: readonly string[],
  ): { success: true; events: ScriptEvent[] } | { success: false; error: string } {
    const refuse = (error: string) => ({ success: false as const, error });
    // Logs what the reason alone can't say, for a throw.
    const refuseThrown = (what: string, error: unknown, details: object) => {
      console.error(`copyEvent: ${what}`, { scriptId: script.value?.id, ...details }, error);
      return refuse(`${what}: ${error instanceof Error ? error.message : String(error)}`);
    };

    const event = getChannel(channelId)?.events[eventId];
    if (!event) return refuse(`No event '${eventId}' on channel '${channelId}'.`);
    if (targetChannelIds.length === 0) return refuse('No channel to copy to.');

    let targets: Map<string, CopyTarget>;
    try {
      targets = new Map(copyTargets(channelId, eventId).map((t) => [t.channelId, t]));
    } catch (error) {
      return refuseThrown("The channels can't be checked", error, { channelId, eventId });
    }
    const picked = new Set<string>();
    const copies: { channel: ScriptChannel; copy: ScriptEvent }[] = [];

    for (const id of targetChannelIds) {
      if (picked.has(id)) return refuse(`Channel '${id}' is picked twice.`);
      picked.add(id);

      const target = targets.get(id);
      const channel = getChannel(id);
      if (!target || !channel) return refuse(`Channel '${id}' can't take this event.`);
      if (target.conflict) {
        return refuse(`Event '${target.conflict.id}' is in the way on '${target.name}'.`);
      }

      // deep: a copy that needs no conversion would otherwise share its payload
      // with the original
      const copy: ScriptEvent = {
        ...(JSON.parse(JSON.stringify(event)) as ScriptEvent),
        id: uuid(),
        scriptChannel: id,
        time: timeOf(event),
        endTime: event.endTime ?? null,
      };
      try {
        convertChannelEvents({ [copy.id]: copy }, channel.moduleChannel);
      } catch (error) {
        return refuseThrown(`The event can't be copied to '${target.name}'`, error, {
          channelId,
          eventId,
          to: id,
          fromSubType: event.moduleSubType,
          toSubType: channel.moduleChannel.moduleSubType,
        });
      }
      copies.push({ channel, copy });
    }

    return {
      success: true,
      events: copies.map(({ channel, copy }) => {
        channel.events[copy.id] = copy;
        return channel.events[copy.id]!;
      }),
    };
  }

  function getChannelTestValue(chId: string): ChannelTestValue | null {
    if (!script.value) return null;
    const channel = script.value.scriptChannels.find((ch) => ch.id === chId);
    if (!channel) return null;

    const resource = getScriptChannelResource(channel.moduleChannelId, channel.channelType);
    if (!resource) return null;

    return {
      locationId: resource.locationId,
      moduleId: resource.parentModuleId,
      moduleChannel: channel.moduleChannel,
      moduleType: resource.channel.moduleType,
      moduleSubType: resource.channel.moduleSubType,
      channelId: channel.moduleChannelId,
      channelType: channel.channelType,
    };
  }

  function updateScriptStatus(status: ScriptStatus) {
    if (script.value) {
      // Update the script's deployment status based on the incoming status
      script.value.deploymentStatus = {
        ...script.value.deploymentStatus,
        [status.locationId]: {
          date: status.date,
          value: status.status,
        },
      };
    }
  }

  // Reset the per-run upload record before an upload starts. The test modal
  // derives its captions and the Run gate from deploymentStatus, and a script
  // that was uploaded on an earlier occasion arrives from the API with UPLOADED
  // entries; without this reset, the first ack for one location would let the
  // modal read those stale entries as this run's successes. Unlike
  // ScriptsView.setUploadingStatus (which only flips entries that already
  // exist), this creates a missing entry so the modal can track the location.
  function markUploading(locations: Location[]) {
    if (!script.value) {
      console.warn('markUploading: no script loaded');
      return;
    }
    if (locations.length === 0) return;
    const next = { ...script.value.deploymentStatus };
    for (const location of locations) {
      next[location] = {
        value: UploadStatus.UPLOADING,
        date: script.value.deploymentStatus[location]?.date,
      };
    }
    script.value.deploymentStatus = next;
  }

  return {
    isLoading,
    isSaving,
    isDirty,
    script,
    createNewScript,
    loadScripterData,
    saveScript,
    getLocationDetailsList,
    getChannelDetailsMap,
    getChannelDetailsList,
    getScriptChannelResource,
    addChannel,
    removeChannel,
    swapChannels,
    brokenChannels,
    repairTargets,
    applyRepairs,
    getChannel,
    addEventToChannel,
    copyTargets,
    copyEvent,
    removeEventFromChannel,
    getResourceIdByChannelId,
    getChannelTestValue,
    updateScriptStatus,
    markUploading,
  };
});
