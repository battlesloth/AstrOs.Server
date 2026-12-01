import { describe, it, expect } from 'vitest';
import { freshFirmwareVersions, partitionConfigSync } from './config_sync_gate.js';
import { createControllerLocation } from 'src/models/control_module/controller_location.js';
import { MASTER_POLL_ADDRESS } from 'src/firmware/post_deploy_heartbeat.js';

function location(name: string, controllerName: string, address: string) {
  const loc = createControllerLocation(`${name}-id`, name, '', '');
  loc.controller = { id: `${controllerName}-id`, name: controllerName, address };
  return loc;
}

const body = location('body', 'master', MASTER_POLL_ADDRESS);
const dome = location('dome', 'dome-ctl', 'AA:BB:CC:DD:EE:01');
const core = location('core', 'core-ctl', 'AA:BB:CC:DD:EE:02');

describe('partitionConfigSync', () => {
  it('syncs a controller at the minimum and skips one below it, with its version', () => {
    const versions = new Map([
      [MASTER_POLL_ADDRESS, '1.3.0'],
      ['AA:BB:CC:DD:EE:01', '1.2.2'],
    ]);

    expect(partitionConfigSync([body, dome], versions, '1.3.0')).toEqual({
      toSync: [body],
      skipped: [
        {
          location: 'dome',
          controllerName: 'dome-ctl',
          reason: 'firmware_below_minimum',
          firmwareVersion: '1.2.2',
          minimum: '1.3.0',
        },
      ],
    });
  });

  // Right after an API restart, before the first poll, no version is known.
  it('skips a controller with no cached version as unknown, without a version field', () => {
    expect(partitionConfigSync([core], new Map(), '1.3.0')).toStrictEqual({
      toSync: [],
      skipped: [
        {
          location: 'core',
          controllerName: 'core-ctl',
          reason: 'firmware_version_unknown',
          minimum: '1.3.0',
        },
      ],
    });
  });

  // meetsMinimum accepts develop and RC builds of the minimum.
  it.each(['1.3.0', '1.3.0-dev.5', '1.3.0-RC.1', '1.4.0'])('syncs firmware %s', (version) => {
    const versions = new Map([['AA:BB:CC:DD:EE:01', version]]);

    expect(partitionConfigSync([dome], versions, '1.3.0')).toEqual({ toSync: [dome], skipped: [] });
  });

  // The master reports the sentinel MAC on POLL_ACK, so its cache entry gates
  // body (that the seeded body controller has this address is pinned in
  // api_server.config_sync.test.ts).
  it('looks up body by its controller address, the sentinel MAC', () => {
    const versions = new Map([[MASTER_POLL_ADDRESS, '1.2.2']]);

    expect(partitionConfigSync([body], versions, '1.3.0').skipped).toEqual([
      expect.objectContaining({ location: 'body', reason: 'firmware_below_minimum' }),
    ]);
  });

  it('keeps the locations in their given order', () => {
    const versions = new Map([
      [MASTER_POLL_ADDRESS, '1.3.0'],
      ['AA:BB:CC:DD:EE:01', '1.3.0'],
      ['AA:BB:CC:DD:EE:02', '1.3.0'],
    ]);

    expect(partitionConfigSync([dome, core, body], versions, '1.3.0').toSync).toEqual([
      dome,
      core,
      body,
    ]);
  });

  // The next bump of the minimum: the gate and the reply use the value given.
  it('gates on the minimum passed, and reports it', () => {
    const versions = new Map([
      ['AA:BB:CC:DD:EE:01', '1.3.5'],
      ['AA:BB:CC:DD:EE:02', '1.4.0-dev.1'],
    ]);

    expect(partitionConfigSync([dome, core], versions, '1.4.0')).toStrictEqual({
      toSync: [core],
      skipped: [
        {
          location: 'dome',
          controllerName: 'dome-ctl',
          reason: 'firmware_below_minimum',
          firmwareVersion: '1.3.5',
          minimum: '1.4.0',
        },
      ],
    });
  });
});

describe('freshFirmwareVersions', () => {
  const reports = new Map([
    ['AA:BB:CC:DD:EE:01', { version: '1.3.0', receivedAt: 1_000 }],
    ['AA:BB:CC:DD:EE:02', { version: '1.3.1', receivedAt: 5_000 }],
  ]);

  // The watchdog's DOWN rule: older than the timeout is stale, exactly at it is not.
  it('keeps a version reported exactly maxAgeMs ago', () => {
    expect(freshFirmwareVersions(reports, 11_000, 10_000)).toEqual(
      new Map([
        ['AA:BB:CC:DD:EE:01', '1.3.0'],
        ['AA:BB:CC:DD:EE:02', '1.3.1'],
      ]),
    );
  });

  it('drops a version reported longer than maxAgeMs ago', () => {
    expect(freshFirmwareVersions(reports, 11_001, 10_000)).toEqual(
      new Map([['AA:BB:CC:DD:EE:02', '1.3.1']]),
    );
  });

  it('drops every version once all are stale', () => {
    expect(freshFirmwareVersions(reports, 15_001, 10_000)).toEqual(new Map());
  });

  // The wall clock stepped back past a stamp: fail closed until the next poll.
  it('drops a version stamped after now', () => {
    expect(freshFirmwareVersions(reports, 4_999, 10_000)).toEqual(
      new Map([['AA:BB:CC:DD:EE:01', '1.3.0']]),
    );
  });
});
