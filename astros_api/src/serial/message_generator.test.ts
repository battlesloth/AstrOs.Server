import { expect, describe, it } from 'vitest';
import { MessageGenerator } from './message_generator.js';
import { MessageHelper } from './message_helper.js';
import { SerialMessageType } from './serial_message.js';
import type {
  FwTransferBegin,
  FwChunk,
  FwTransferEnd,
  FwDeployBegin,
} from '../models/firmware/firmware_messages.js';
import { createConfigSync } from '../models/config/config_sync.js';
import { createScriptRun } from '../models/scripts/script_run.js';
import { createScriptUpload } from '../models/scripts/script_upload.js';
import { ServoTest } from '../models/servo_test.js';
import {
  createControllerLocation,
  GpioChannel,
  MaestroChannel,
  ModuleSubType,
  UartModule,
} from '../models/index.js';
import type { ControllerLocation, MaestroBoard, MaestroModule } from '../models/index.js';
import { v4 as uuid } from 'uuid';

const RS = MessageHelper.RS;
const GS = MessageHelper.GS;
const US = MessageHelper.US;

describe('Message Generator Tests', () => {
  it('generate Registraion sync', () => {
    const generator = new MessageGenerator();

    const message = generator.generateMessage(
      SerialMessageType.REGISTRATION_SYNC,
      '123',
      'payload',
    );

    expect(message.controllers.length).toBe(1);
    expect(message.controllers[0]).toBe('00:00:00:00:00:00');
    expect(message.msg).toBe(`1${RS}REGISTRATION_SYNC${RS}123\n`);
  });

  it('generate Run Script', () => {
    const generator = new MessageGenerator();

    const loc = createControllerLocation(uuid(), 'dome', '', '');
    loc.controller = { id: uuid(), name: 'dome', address: 'AA:BB:CC:DD:EE:01' };
    const scriptRun = createScriptRun('script-xyz', [loc]);

    const message = generator.generateMessage(SerialMessageType.RUN_SCRIPT, 'msg-1', scriptRun);

    expect(message.controllers).toContain('AA:BB:CC:DD:EE:01');
    expect(message.metaData).toBe('script-xyz');
    expect(message.msg).toContain(`${RS}RUN_SCRIPT${RS}msg-1`);
    expect(message.msg).toContain(`AA:BB:CC:DD:EE:01${US}dome${US}script-xyz`);
  });

  it('generate Deploy Script', () => {
    const generator = new MessageGenerator();

    const loc = createControllerLocation(uuid(), 'dome', '', '');
    loc.controller = { id: uuid(), name: 'dome', address: 'AA:BB:CC:DD:EE:01' };
    const scripts = new Map<string, string>();
    scripts.set(loc.id, 'script-content-here');
    const upload = createScriptUpload('script-xyz', scripts, [loc]);

    const message = generator.generateMessage(SerialMessageType.DEPLOY_SCRIPT, 'msg-1', upload);

    expect(message.controllers).toContain('AA:BB:CC:DD:EE:01');
    expect(message.metaData).toBe('script-xyz');
    expect(message.msg).toContain(`${RS}DEPLOY_SCRIPT${RS}msg-1`);
    expect(message.msg).toContain(
      `AA:BB:CC:DD:EE:01${US}dome${US}script-xyz${US}script-content-here`,
    );
  });

  it('generate Panic Stop', () => {
    const generator = new MessageGenerator();

    const loc = createControllerLocation(uuid(), 'dome', '', '');
    loc.controller = { id: uuid(), name: 'dome', address: 'AA:BB:CC:DD:EE:01' };
    const scriptRun = createScriptRun('panic', [loc]);

    const message = generator.generateMessage(SerialMessageType.PANIC_STOP, 'msg-1', scriptRun);

    expect(message.controllers).toContain('AA:BB:CC:DD:EE:01');
    expect(message.msg).toContain(`${RS}PANIC_STOP${RS}msg-1`);
    expect(message.msg).toContain(`AA:BB:CC:DD:EE:01${US}dome${US}PANIC`);
  });

  it('generate Servo Test', () => {
    const generator = new MessageGenerator();

    const cmd: ServoTest = {
      controllerAddress: 'AA:BB:CC:DD:EE:01',
      controllerName: 'dome',
      moduleSubType: ModuleSubType.maestro,
      moduleIdx: 3,
      channelNumber: 5,
      msValue: 1500,
    };

    const message = generator.generateMessage(SerialMessageType.SERVO_TEST, 'msg-1', cmd);

    expect(message.controllers).toContain('AA:BB:CC:DD:EE:01');
    expect(message.msg).toContain(
      `AA:BB:CC:DD:EE:01${US}dome${US}${ModuleSubType.maestro}:3:5:1500`,
    );
  });

  it('generate Format SD', () => {
    const generator = new MessageGenerator();

    const controllers = [
      { address: 'AA:BB:CC:DD:EE:01', name: 'dome' },
      { address: 'AA:BB:CC:DD:EE:02', name: 'body' },
    ];

    const message = generator.generateMessage(SerialMessageType.FORMAT_SD, 'msg-1', controllers);

    expect(message.msg).toContain(`${RS}FORMAT_SD${RS}msg-1`);
    expect(message.msg).toContain(`AA:BB:CC:DD:EE:01${US}dome${US}FORMAT`);
    expect(message.msg).toContain(`AA:BB:CC:DD:EE:02${US}body${US}FORMAT`);
  });

  it('should return empty message for unknown type', () => {
    const generator = new MessageGenerator();

    const message = generator.generateMessage(999 as SerialMessageType, 'msg-1', null);

    expect(message.msg).toBe('\n');
    expect(message.controllers).toHaveLength(0);
  });

  it('generate Deploy Config', () => {
    const generator = new MessageGenerator();

    const addr1 = '00:00:00:00:00:00';
    const ctrlName1 = 'body';
    const idx1 = 4;

    const addr2 = '11:11:11:11:11:11';
    const ctrlName2 = 'core';
    const idx2 = 9;

    const addr3 = '22:22:22:22:22:22';
    const ctrlName3 = 'dome';
    const idx3 = 14;

    const locations = generateControllerLocations(
      addr1,
      ctrlName1,
      idx1,
      addr2,
      ctrlName2,
      idx2,
      addr3,
      ctrlName3,
      idx3,
    );

    const configSync = createConfigSync(locations);

    const message = generator.generateMessage(SerialMessageType.DEPLOY_CONFIG, '123', configSync);

    expect(message.msg).toBe(
      `5${RS}DEPLOY_CONFIG${RS}123${GS}` +
        `${addr1}${US}${ctrlName1}${US}5@1|0|1|0;1@${idx1}:1:9600@1:1:1:800:2000:1400:0:5000|2:1:0:500:2500:1500:1:15000` +
        RS +
        `${addr2}${US}${ctrlName2}${US}5@1|0|1|0;1@${idx2}:1:9600@1:1:1:800:2000:1400:0:5000|2:1:0:500:2500:1500:1:15000` +
        RS +
        `${addr3}${US}${ctrlName3}${US}5@1|0|1|0;1@${idx3}:1:9600@1:1:1:800:2000:1400:0:5000|2:1:0:500:2500:1500:1:15000\n`,
    );
  });

  // -------------------------------------------------------------------------
  // Firmware OTA outgoing messages (.docs/protocol.md § A).
  // -------------------------------------------------------------------------

  it('generate FW_TRANSFER_BEGIN serializes transferId + size + hash + chunk-size + targets', () => {
    const generator = new MessageGenerator();
    const payload: FwTransferBegin = {
      transferId: 'xfer-1',
      totalSize: 1234567,
      sha256Hex: 'a'.repeat(64),
      chunkSize: 4096,
      targets: ['core', 'dome', 'master'],
    };

    const message = generator.generateMessage(
      SerialMessageType.FW_TRANSFER_BEGIN,
      'msg-1',
      payload,
    );

    expect(message.controllers).toEqual(['core', 'dome', 'master']);
    expect(message.metaData).toBe('xfer-1');
    expect(message.msg).toBe(
      `30${RS}FW_TRANSFER_BEGIN${RS}msg-1${GS}` +
        `xfer-1${US}1234567${US}${'a'.repeat(64)}${US}4096${US}` +
        `core${RS}dome${RS}master\n`,
    );
  });

  it('generate FW_CHUNK serializes seq + len + base64 + crc', () => {
    const generator = new MessageGenerator();
    const payload: FwChunk = {
      transferId: 'xfer-1',
      seq: 42,
      payloadLen: 128,
      base64Bytes: 'aGVsbG8gd29ybGQ=',
      crc16Hex: 'beef',
    };

    const message = generator.generateMessage(SerialMessageType.FW_CHUNK, 'msg-2', payload);

    expect(message.metaData).toBe('xfer-1');
    expect(message.controllers).toEqual([]);
    expect(message.msg).toBe(
      `32${RS}FW_CHUNK${RS}msg-2${GS}xfer-1${US}42${US}128${US}aGVsbG8gd29ybGQ=${US}beef\n`,
    );
  });

  it('generate FW_TRANSFER_END serializes total-chunks + final-hash', () => {
    const generator = new MessageGenerator();
    const payload: FwTransferEnd = {
      transferId: 'xfer-1',
      totalChunks: 9376,
      finalSha256Hex: 'b'.repeat(64),
    };

    const message = generator.generateMessage(SerialMessageType.FW_TRANSFER_END, 'msg-3', payload);

    expect(message.metaData).toBe('xfer-1');
    expect(message.controllers).toEqual([]);
    expect(message.msg).toBe(
      `35${RS}FW_TRANSFER_END${RS}msg-3${GS}xfer-1${US}9376${US}${'b'.repeat(64)}\n`,
    );
  });

  it('generate FW_DEPLOY_BEGIN serializes ordered controller list', () => {
    const generator = new MessageGenerator();
    const payload: FwDeployBegin = {
      transferId: 'xfer-1',
      order: ['core', 'dome', 'master'],
    };

    const message = generator.generateMessage(SerialMessageType.FW_DEPLOY_BEGIN, 'msg-4', payload);

    expect(message.metaData).toBe('xfer-1');
    expect(message.controllers).toEqual(['core', 'dome', 'master']);
    expect(message.msg).toBe(
      `37${RS}FW_DEPLOY_BEGIN${RS}msg-4${GS}xfer-1${US}core${RS}dome${RS}master\n`,
    );
  });
});

function generateControllerLocations(
  addr1: string,
  name1: string,
  idx1: number,
  addr2: string,
  name2: string,
  idx2: number,
  addr3: string,
  name3: string,
  idx3: number,
): ControllerLocation[] {
  const locations: ControllerLocation[] = [];

  locations.push(generateControllerLocation(name1, addr1, idx1));
  locations.push(generateControllerLocation(name2, addr2, idx2));
  locations.push(generateControllerLocation(name3, addr3, idx3));

  return locations;
}

function generateControllerLocation(
  name: string,
  address: string,
  maestroIdx: number,
): ControllerLocation {
  const location = createControllerLocation(uuid(), name, '', '');

  location.controller = { id: uuid(), name, address };

  for (let i = 0; i < 4; i++) {
    location.gpioModule?.channels.push(
      new GpioChannel(uuid(), location.id, i, true, `GPIO ${i}`, i % 2 === 0),
    );
  }

  location.uartModules.push(generateMaestroModule(maestroIdx, name, address));

  return location;
}

function generateMaestroModule(idx: number, name: string, location: string): UartModule {
  const module = new UartModule(
    idx,
    uuid(),
    `Maestro ${idx}`,
    location,
    ModuleSubType.maestro,
    1,
    9600,
  );

  const subModule: MaestroModule = { boards: [] };
  subModule.boards.push(generateMaestroBoard(module.id));

  module.subModule = subModule;
  return module;
}

function generateMaestroBoard(parentId: string): MaestroBoard {
  const board: MaestroBoard = {
    id: uuid(),
    parentId,
    boardId: 0,
    name: 'board',
    channelCount: 24,
    channels: [],
  };

  board.channels.push(
    new MaestroChannel(uuid(), board.id, `channel 1`, true, 1, true, 800, 2000, 1400, false, 5000),
  );

  board.channels.push(
    new MaestroChannel(uuid(), board.id, `channel 2`, true, 2, false, 500, 2500, 1500, true, 15000),
  );

  return board;
}
