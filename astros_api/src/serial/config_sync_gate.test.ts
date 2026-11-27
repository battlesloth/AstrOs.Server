import { describe, it, expect } from 'vitest';
import { partitionConfigSync } from './config_sync_gate.js';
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

  // The master reports the sentinel MAC on POLL_ACK, and the seeded master
  // controller (body) has that address, so its cache entry gates body.
  it("gates body by the master's sentinel-MAC entry", () => {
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
});
