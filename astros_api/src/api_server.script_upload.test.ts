import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { v4 as uuid } from 'uuid';
import { ApiServer } from './api_server.js';
import { getDb } from './dal/database.js';
import { LocationsRepository } from './dal/repositories/locations_repository.js';
import { ScriptRepository } from './dal/repositories/script_repository.js';
import { SerialMessageType } from './serial/serial_message.js';
// Relative, as script_converter.ts imports it, so the spy is on the converter's
// logger instance (CLAUDE.md Vitest gotchas).
import { logger } from './logger.js';
// the repositories log through this specifier, a separate instance under vitest
import { logger as repoLogger } from 'src/logger.js';
import {
  GpioChannel,
  ModuleChannelTypes,
  RandomGpioEvent,
  ScriptChannel,
  ScriptChannelType,
  ScriptEventTypes,
  GpioEvent,
  ScriptChannelState,
} from './models/index.js';

function mockRes() {
  const res: { status: Mock; json: Mock } = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

// GET /api/scripts/upload (T-010): a GPIO span on body's seeded channel 3,
// enabled here. Body is the location seeded with a controller (the master),
// so its script is the one deployed.
describe('ApiServer script upload', () => {
  let server: ApiServer;
  let postMessage: Mock;
  let gpioChannel: GpioChannel;

  beforeEach(async () => {
    server = await ApiServer.bootstrap({
      configOverrides: {
        apiPort: 0,
        websocketPort: 0,
        jwtKey: 'script-upload-test-key',
        skipSerialSetup: true,
      },
    });
    const db = getDb();
    const body = (await new LocationsRepository(db).getLocations()).find(
      (l) => l.locationName === 'body',
    );
    if (body === undefined) throw new Error('seed failed: body location missing');
    const row = await db
      .updateTable('gpio_channels')
      .set({ enabled: 1 })
      .where('location_id', '=', body.id)
      .where('channel_number', '=', 3)
      .returning('id')
      .executeTakeFirst();
    if (row === undefined) throw new Error('seed failed: body GPIO channel 3 missing');
    gpioChannel = new GpioChannel(row.id, body.id, 3, true, 'GPIO 3', false);

    // the converter warns for each skipped span; asserted in the skip case
    vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    postMessage = vi.fn();
    // terminate: shutdown() calls it.
    (server as unknown as { serialWorker: { postMessage: Mock; terminate: Mock } }).serialWorker = {
      postMessage,
      terminate: vi.fn(),
    };
  });

  afterEach(async () => {
    await server?.shutdown();
    vi.restoreAllMocks();
  });

  // A script holding one GPIO span from 2 to 16 s.
  async function saveSpanScript(span: RandomGpioEvent) {
    return saveGpioScript(2, 16, span);
  }

  // A script holding one event on body's GPIO channel 3; times in seconds.
  async function saveGpioScript(time: number, endTime: number | null, event: ScriptEventTypes) {
    const scriptId = uuid();
    const eventId = uuid();
    const channel: ScriptChannel = {
      id: uuid(),
      scriptId,
      channelType: ScriptChannelType.GPIO,
      parentModuleId: gpioChannel.parentId,
      moduleChannelId: gpioChannel.id,
      moduleChannelType: ModuleChannelTypes.GpioChannel,
      moduleChannel: gpioChannel,
      maxDuration: 0,
      events: {},
      label: null,
      channelState: ScriptChannelState.Ok,
    };
    channel.events[eventId] = {
      id: eventId,
      scriptChannel: channel.id,
      moduleType: gpioChannel.moduleType,
      moduleSubType: gpioChannel.moduleSubType,
      time,
      endTime,
      event,
    };
    await new ScriptRepository(getDb()).upsertScript({
      id: scriptId,
      scriptName: 'upload test',
      description: '',
      lastSaved: new Date(),
      durationDS: 0,
      playlistCount: 0,
      deploymentStatus: {},
      needsRepair: false,
      scriptChannels: [channel],
    });
    return { scriptId, scriptChannelId: channel.id, eventId };
  }

  async function upload(id: string) {
    const res = mockRes();
    await (
      server as unknown as {
        uploadScript: (req: unknown, res: unknown, next: unknown) => Promise<void>;
      }
    ).uploadScript({ query: { id } }, res, vi.fn());
    return res;
  }

  it('answers the spans the converter skipped, and still uploads', async () => {
    // GPIO's floor is 20 ms
    const saved = await saveSpanScript({ minGapMs: 10, maxGapMs: 400 });

    const res = await upload(saved.scriptId);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      message: 'success',
      skipped: [
        {
          eventId: saved.eventId,
          scriptChannelId: saved.scriptChannelId,
          reason: 'SPAN_PARAMETERS_INVALID',
        },
      ],
    });
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(postMessage.mock.calls[0][0].type).toBe(SerialMessageType.DEPLOY_SCRIPT);
    // the detail stays in the log only
    expect(logger.warn).toHaveBeenCalledWith(
      `ScriptConverter: skipping random span ${saved.eventId} on channel ${saved.scriptChannelId} ` +
        `in script ${saved.scriptId}: minGapMs 10 is below 20`,
    );
  });

  // T-026: a script plays whole or not at all.
  it('refuses a script with a point it cannot convert, and posts nothing', async () => {
    const saved = await saveGpioScript(1, null, { setHigh: true } as GpioEvent);
    // disabled on the Modules page after the script was built
    await getDb()
      .updateTable('gpio_channels')
      .set({ enabled: 0 })
      .where('id', '=', gpioChannel.id)
      .execute();

    const res = await upload(saved.scriptId);

    expect(res.status).toHaveBeenCalledWith(422);
    expect(res.json).toHaveBeenCalledWith({
      message: 'script_not_converted',
      problems: [
        {
          code: 'SCRIPT_CHANNEL_UNAVAILABLE',
          eventId: saved.eventId,
          scriptChannelId: saved.scriptChannelId,
        },
      ],
    });
    // the controllers keep their stored copy
    expect(postMessage).not.toHaveBeenCalled();
  });

  // T-037: a channel deleted since the script was saved. Opening the script
  // repairs it, so the refusal says so instead of "check the server log".
  it('refuses a script whose channel needs repair, and posts nothing', async () => {
    const saved = await saveGpioScript(1, null, { setHigh: true } as GpioEvent);
    // the channel reader logs the missing row at error, and the load warns
    vi.spyOn(repoLogger, 'error').mockImplementation(() => undefined);
    const repoWarnSpy = vi.spyOn(repoLogger, 'warn').mockImplementation(() => undefined);
    // its channel row gone, as a deleted module leaves a channel (GPIO
    // channels are never deleted, so a hand edit stands in)
    await getDb()
      .updateTable('script_channels')
      .set({ module_channel_id: 'gone' })
      .where('id', '=', saved.scriptChannelId)
      .execute();

    const res = await upload(saved.scriptId);

    expect(res.status).toHaveBeenCalledWith(422);
    expect(res.json).toHaveBeenCalledWith({
      message: 'script_not_converted',
      problems: [
        {
          code: 'SCRIPT_CHANNEL_NEEDS_REPAIR',
          eventId: null,
          scriptChannelId: saved.scriptChannelId,
        },
      ],
    });
    expect(postMessage).not.toHaveBeenCalled();
    // the upload's lenient load read the gone row as missing
    expect(repoWarnSpy).toHaveBeenCalledWith(
      expect.objectContaining({ scriptChannelId: saved.scriptChannelId }),
      'ScriptRepository.readScriptChannels: channel row gone or type unknown; loaded as missing',
    );
  });

  it('answers an empty list when every span is sent', async () => {
    const saved = await saveSpanScript({ minGapMs: 50, maxGapMs: 400 });

    const res = await upload(saved.scriptId);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ message: 'success', skipped: [] });
    // an empty list after a failed conversion would look the same: check the
    // span went out
    expect(postMessage).toHaveBeenCalledTimes(1);
    const deployed = postMessage.mock.calls[0][0];
    expect(deployed.type).toBe(SerialMessageType.DEPLOY_SCRIPT);
    expect(JSON.stringify(deployed.data)).toContain('7|14000|3|14000|50|400');
  });
});
