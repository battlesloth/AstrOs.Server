import { describe, it, expect, beforeEach, afterEach, vi, MockInstance } from 'vitest';
import { Kysely, NoResultError } from 'kysely';
import { Database } from '../types.js';
import { createKyselyConnection, migrateToLatest } from '../database.js';
import { ScriptRepository } from './script_repository.js';
import {
  BaseChannel,
  GpioChannel,
  MaestroChannel,
  MaestroEvent,
  MissingChannel,
  ModuleChannelTypes,
  ModuleSubType,
  ModuleType,
  RandomMaestroEvent,
  Script,
  ScriptChannel,
  ScriptChannelState,
  ScriptChannelType,
  ScriptEvent,
} from '../../models/index.js';
import { scriptChannelState } from '../../scripting/script_channel_state.js';
import { logger } from 'src/logger.js';
import * as uartRepository from './module_repositories/uart_repository.js';

// readMaestroChannel passes through unless a test sets an error for it to
// fail with. Mocked through the specifier script_repository.ts imports.
const maestroRead = vi.hoisted(() => ({ error: undefined as Error | undefined }));
vi.mock('./module_repositories/uart_repository.js', async (importOriginal) => {
  const original = await importOriginal<typeof uartRepository>();
  return {
    ...original,
    readMaestroChannel: (...args: Parameters<typeof original.readMaestroChannel>) =>
      maestroRead.error === undefined
        ? original.readMaestroChannel(...args)
        : Promise.reject(maestroRead.error),
  };
});

// T-034: every script channel the API returns carries its state, and the
// scripter's load (getScriptAllowingMissing) returns a channel whose row is
// gone rather than failing.
describe('ScriptRepository: script channel state', () => {
  let db: Kysely<Database>;
  let raw: ReturnType<typeof createKyselyConnection>['raw'];
  let repo: ScriptRepository;
  let warnSpy: MockInstance<typeof logger.warn>;

  beforeEach(async () => {
    // A missing channel logs by design (the reader at error, the load at
    // warn), as do dropped spans: keep them out of the test output.
    warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const conn = createKyselyConnection();
    db = conn.db;
    raw = conn.raw;
    await migrateToLatest(db);
    repo = new ScriptRepository(db);
    seed();
    await repo.upsertScript(script());
  });

  afterEach(async () => {
    maestroRead.error = undefined;
    vi.restoreAllMocks();
    await db.destroy();
  });

  const MISSING_MESSAGE =
    'ScriptRepository.readScriptChannels: channel row gone or type unknown; loaded as missing';

  // The load's own warnings for channels it returned as missing.
  function missingWarnings(): unknown[] {
    return warnSpy.mock.calls.filter((call) => call[1] === MISSING_MESSAGE).map((call) => call[0]);
  }

  function locationId(name: string): string {
    return (raw.prepare('SELECT id FROM locations WHERE name = ?').get(name) as { id: string }).id;
  }

  // A dome Maestro with a servo channel (1) and a digital one (2), and a body
  // GPIO channel.
  function seed(): void {
    raw
      .prepare(
        `INSERT INTO uart_modules (id, location_id, name, uart_type, uart_channel, baud_rate)
         VALUES ('maestro-mod', ?, 'Dome Maestro', 4, 1, 115200)`,
      )
      .run(locationId('dome'));
    raw
      .prepare(
        `INSERT INTO maestro_boards (id, parent_id, board_id, name, channel_count)
         VALUES ('board-1', 'maestro-mod', 0, 'Board 1', 24)`,
      )
      .run();
    raw
      .prepare(
        `INSERT INTO maestro_channels
           (id, board_id, channel_number, name, enabled, is_servo, min_pos, max_pos, home_pos, inverted)
         VALUES ('servo-ch', 'board-1', 1, 'Right Pan', 1, 1, 600, 2400, 1500, 0),
                ('digital-ch', 'board-1', 2, 'Periscope Light', 1, 0, 600, 2400, 1500, 0)`,
      )
      .run();
    raw
      .prepare(
        `INSERT INTO gpio_channels (id, location_id, channel_number, name, default_high, enabled)
         VALUES ('gpio-1', ?, 0, 'Holo Light', 0, 1)`,
      )
      .run(locationId('body'));
  }

  const SERVO_POINT: MaestroEvent = {
    channel: 1,
    isServo: true,
    position: 1800,
    speed: 20,
    acceleration: 0,
  };

  const SERVO_SPAN: RandomMaestroEvent = {
    channel: 1,
    isServo: true,
    minGapMs: 400,
    maxGapMs: 2000,
    minPos: 20,
    maxPos: 100,
    minMove: 15,
    maxMove: 60,
    minSpeed: 0,
    maxSpeed: 0,
  };

  function maestroEvent(
    id: string,
    time: number,
    endTime: number | null,
    event: MaestroEvent | RandomMaestroEvent,
  ): ScriptEvent {
    return {
      id,
      scriptChannel: 'sc-servo',
      moduleType: ModuleType.uart,
      moduleSubType: ModuleSubType.maestro,
      time,
      endTime,
      event: { ...event },
    };
  }

  function scriptChannel(
    id: string,
    channelType: ScriptChannelType,
    moduleChannelType: string,
    moduleChannel: BaseChannel,
    events: ScriptEvent[] = [],
  ): ScriptChannel {
    return {
      id,
      scriptId: 's-1',
      channelType,
      parentModuleId: moduleChannel.parentId,
      moduleChannelId: moduleChannel.id,
      moduleChannelType,
      moduleChannel,
      maxDuration: 0,
      events: Object.fromEntries(events.map((e) => [e.id, e])),
      label: null,
      // The client's word, which nothing stores.
      channelState: ScriptChannelState.Disabled,
    };
  }

  function script(): Script {
    return {
      id: 's-1',
      scriptName: 'States',
      description: '',
      lastSaved: new Date(),
      durationDS: 0,
      playlistCount: 0,
      deploymentStatus: {},
      needsRepair: false,
      scriptChannels: [
        scriptChannel(
          'sc-servo',
          ScriptChannelType.SERVO,
          ModuleChannelTypes.MaestroChannel,
          new MaestroChannel(
            'servo-ch',
            'board-1',
            'Right Pan',
            true,
            1,
            true,
            600,
            2400,
            1500,
            false,
            5000,
          ),
          [
            maestroEvent('e-point', 1, null, SERVO_POINT),
            maestroEvent('e-span', 2, 18.5, SERVO_SPAN),
          ],
        ),
        scriptChannel(
          'sc-digital',
          ScriptChannelType.GPIO,
          ModuleChannelTypes.MaestroChannel,
          new MaestroChannel(
            'digital-ch',
            'board-1',
            'Periscope Light',
            true,
            2,
            false,
            600,
            2400,
            1500,
            false,
            5000,
          ),
        ),
        scriptChannel(
          'sc-gpio',
          ScriptChannelType.GPIO,
          ModuleChannelTypes.GpioChannel,
          new GpioChannel('gpio-1', locationId('body'), 0, true, 'Holo Light', false),
        ),
      ],
    };
  }

  function states(loaded: Script): Record<string, ScriptChannelState> {
    return Object.fromEntries(loaded.scriptChannels.map((ch) => [ch.id, ch.channelState]));
  }

  describe('getScript', () => {
    it("works out each channel's state, whatever the saved request said", async () => {
      expect(states(await repo.getScript('s-1'))).toEqual({
        'sc-servo': ScriptChannelState.Ok,
        'sc-digital': ScriptChannelState.Ok,
        'sc-gpio': ScriptChannelState.Ok,
      });
    });

    it('reads the channels as the Modules page left them', async () => {
      raw.prepare("UPDATE maestro_channels SET enabled = 0 WHERE id = 'servo-ch'").run();
      raw.prepare("UPDATE maestro_channels SET is_servo = 1 WHERE id = 'digital-ch'").run();
      raw.prepare("UPDATE gpio_channels SET enabled = 0 WHERE id = 'gpio-1'").run();

      expect(states(await repo.getScript('s-1'))).toEqual({
        'sc-servo': ScriptChannelState.Disabled,
        'sc-digital': ScriptChannelState.TypeChanged,
        'sc-gpio': ScriptChannelState.Disabled,
      });
    });

    it('still throws NoResultError for a channel whose row is gone', async () => {
      raw.prepare("DELETE FROM uart_modules WHERE id = 'maestro-mod'").run();

      await expect(repo.getScript('s-1')).rejects.toBeInstanceOf(NoResultError);
    });
  });

  describe('getScriptAllowingMissing', () => {
    it('returns a channel whose row is gone as missing, with its stored label and events', async () => {
      // As the Modules page does, the module and its channel rows go (here by
      // cascade).
      raw.prepare("DELETE FROM uart_modules WHERE id = 'maestro-mod'").run();

      const loaded = await repo.getScriptAllowingMissing('s-1');

      expect(states(loaded)).toEqual({
        'sc-servo': ScriptChannelState.Missing,
        'sc-digital': ScriptChannelState.Missing,
        'sc-gpio': ScriptChannelState.Ok,
      });
      const servo = loaded.scriptChannels.find((ch) => ch.id === 'sc-servo');
      expect(servo?.label).toEqual({
        channelName: 'Right Pan',
        locationName: 'dome',
        moduleName: 'Dome Maestro',
      });
      expect(servo?.moduleChannel).toStrictEqual(new MissingChannel());
      // A caller that judges the loaded lane, not the reader's result, gets
      // the same answer.
      expect(servo && scriptChannelState(servo.channelType, servo.moduleChannel)).toBe(
        ScriptChannelState.Missing,
      );
      // It serializes exactly as a BaseChannel: a field of its own would
      // reach Vue's moduleChannel.
      expect(JSON.parse(JSON.stringify(servo?.moduleChannel))).toStrictEqual({
        id: '',
        parentId: '',
        channelName: '',
        enabled: false,
        moduleType: ModuleType.none,
        moduleSubType: ModuleSubType.none,
      });
      // The span is kept although its channel's sub-type is unknown.
      expect(servo?.events).toEqual({
        'e-point': maestroEvent('e-point', 1, null, SERVO_POINT),
        'e-span': maestroEvent('e-span', 2, 18.5, SERVO_SPAN),
      });
      expect(loaded.scriptChannels.find((ch) => ch.id === 'sc-gpio')?.moduleChannel).toBeInstanceOf(
        GpioChannel,
      );
    });

    // A channel the scripter's load could read is judged as getScript judges
    // it: a hand-coded span whose sub-type isn't its channel's is dropped by
    // both, or every save of the script would be refused.
    it('loads the same script as getScript when no channel is missing', async () => {
      raw.prepare("UPDATE maestro_channels SET is_servo = 1 WHERE id = 'digital-ch'").run();
      raw.prepare("UPDATE gpio_channels SET enabled = 0 WHERE id = 'gpio-1'").run();
      raw
        .prepare(
          `INSERT INTO script_events
             (id, script_id, script_channel_id, module_type, module_sub_type, time, end_time, data)
           VALUES ('e-gpio-span', 's-1', 'sc-servo', ?, ?, 30, 80, '{"minGapMs":50,"maxGapMs":400}')`,
        )
        .run(ModuleType.gpio, ModuleSubType.genericGpio);
      const scripter = await repo.getScriptAllowingMissing('s-1');

      expect(scripter).toStrictEqual(await repo.getScript('s-1'));
      const servo = scripter.scriptChannels.find((ch) => ch.id === 'sc-servo');
      expect(Object.keys(servo?.events ?? {}).sort()).toEqual(['e-point', 'e-span']);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringMatching(/dropping random span e-gpio-span .* does not match its channel's/),
      );
      expect(missingWarnings()).toEqual([]);
    });

    // supportsRandomSpan still applies to a missing channel's span: only the
    // comparison with the channel's (unknown) sub-type is skipped.
    it("drops a missing channel's span on a sub-type without a span payload, with a warning", async () => {
      raw
        .prepare(
          `INSERT INTO script_events
             (id, script_id, script_channel_id, module_type, module_sub_type, time, end_time, data)
           VALUES ('e-serial', 's-1', 'sc-servo', ?, ?, 30, 80, '{"value":"at 3"}')`,
        )
        .run(ModuleType.uart, ModuleSubType.genericSerial);
      raw.prepare("DELETE FROM uart_modules WHERE id = 'maestro-mod'").run();
      const loaded = await repo.getScriptAllowingMissing('s-1');

      const servo = loaded.scriptChannels.find((ch) => ch.id === 'sc-servo');
      expect(Object.keys(servo?.events ?? {}).sort()).toEqual(['e-point', 'e-span']);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringMatching(/dropping random span e-serial .* has no span payload/),
      );
    });

    // Only a missing row is tolerated; any other read failure still throws (a
    // 500 from the route). The failure is injected into readMaestroChannel
    // alone rather than by breaking maestro_channels: the label read that
    // follows reads that table too, so a broken table would fail the load even
    // if the channel read tolerated every error.
    it('still throws a channel read failure other than a missing row', async () => {
      const failure = new Error('SQLITE_IOERR: disk I/O error');
      maestroRead.error = failure;

      await expect(repo.getScriptAllowingMissing('s-1')).rejects.toBe(failure);
    });

    // Only a hand edit makes one. Its row isn't gone, so the scripter's load
    // is getScript's here (T-034 Contract): Missing, its spans compared with
    // sub-type none and dropped.
    it('a script channel of a type the server does not load reads as missing, as getScript reads it', async () => {
      raw
        .prepare(
          "UPDATE script_channels SET module_channel_type = 'FutureChannel' WHERE id = 'sc-servo'",
        )
        .run();

      const strict = await repo.getScript('s-1');
      const scripter = await repo.getScriptAllowingMissing('s-1');

      expect(scripter).toStrictEqual(strict);
      const servo = scripter.scriptChannels.find((ch) => ch.id === 'sc-servo');
      expect(servo?.channelState).toBe(ScriptChannelState.Missing);
      // the strict load's placeholder too: a refusal at Run may judge it
      const strictServo = strict.scriptChannels.find((ch) => ch.id === 'sc-servo');
      expect(strictServo?.moduleChannel).toBeInstanceOf(MissingChannel);
      expect(
        strictServo && scriptChannelState(strictServo.channelType, strictServo.moduleChannel),
      ).toBe(ScriptChannelState.Missing);
      expect(Object.keys(servo?.events ?? {})).toEqual(['e-point']);
      const futureChannel = expect.objectContaining({
        scriptId: 's-1',
        scriptChannelId: 'sc-servo',
        moduleChannelType: 'FutureChannel',
      });
      expect(missingWarnings()).toEqual([futureChannel, futureChannel]);
    });

    it('warns once for each channel it loads as missing, naming the script and the lane', async () => {
      raw.prepare("DELETE FROM uart_modules WHERE id = 'maestro-mod'").run();

      await repo.getScriptAllowingMissing('s-1');

      expect(missingWarnings()).toEqual([
        {
          scriptId: 's-1',
          scriptChannelId: 'sc-servo',
          moduleChannelType: ModuleChannelTypes.MaestroChannel,
          moduleChannelId: 'servo-ch',
        },
        {
          scriptId: 's-1',
          scriptChannelId: 'sc-digital',
          moduleChannelType: ModuleChannelTypes.MaestroChannel,
          moduleChannelId: 'digital-ch',
        },
      ]);
    });

    // T-036's wizard falls back to the type and events for such a lane.
    it('gives a missing channel with no stored label a null label', async () => {
      raw
        .prepare(
          `UPDATE script_channels
             SET label_channel_name = NULL, label_location_name = NULL, label_module_name = NULL
           WHERE id = 'sc-servo'`,
        )
        .run();
      raw.prepare("DELETE FROM uart_modules WHERE id = 'maestro-mod'").run();

      const loaded = await repo.getScriptAllowingMissing('s-1');

      const servo = loaded.scriptChannels.find((ch) => ch.id === 'sc-servo');
      expect(servo?.channelState).toBe(ScriptChannelState.Missing);
      expect(servo?.label).toBeNull();
    });

    // Only a channel row is tolerated: a script that isn't there still fails.
    it('still throws NoResultError for a script id with no script', async () => {
      await expect(repo.getScriptAllowingMissing('no-such-script')).rejects.toBeInstanceOf(
        NoResultError,
      );
    });
  });
});
