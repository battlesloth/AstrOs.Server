import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiServer } from './api_server.js';
import { logger } from './logger.js';
import { LINE_RESYNC_IDLE_MS } from './serial/line_resync.js';
import { SerialWorkerResponseType } from './serial/serial_worker_response.js';

// Pins the exact strings written to the serial port (T-048). The PTY tests
// can't: the stub master's parser drops empty lines, so a '\n' too many looks
// the same as none.
describe('ApiServer serial writes', () => {
  let server: ApiServer;
  let written: string[];
  let writeError: Error | null;

  beforeEach(async () => {
    server = await ApiServer.bootstrap({
      configOverrides: {
        apiPort: 0,
        websocketPort: 0,
        jwtKey: 'serial-write-test-key',
        skipSerialSetup: true,
      },
    });
    written = [];
    writeError = null;
    (server as unknown as { serialPort: unknown }).serialPort = {
      write: (data: string, done: (err: Error | null) => void) => {
        written.push(data);
        done(writeError);
      },
    };
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    (server as unknown as { serialPort: unknown }).serialPort = undefined;
    await server.shutdown();
  });

  it('puts a line ending before the first message and after a quiet spell, not between close ones', () => {
    const monotonic = vi.spyOn(performance, 'now');
    const wallClock = vi.spyOn(Date, 'now');
    // The wall clock jumps the opposite way to the real gap each time, as a
    // Pi's does once it gets the time from the network.
    const send = (data: string, now: number, wall: number) => {
      monotonic.mockReturnValue(now);
      wallClock.mockReturnValue(wall);
      server.handleSerialWorkerMessage({
        type: SerialWorkerResponseType.SEND_SERIAL_MESSAGE,
        data,
      });
    };

    send('first\n', 50_000, 1_000_000);
    send('close\n', 50_000 + LINE_RESYNC_IDLE_MS - 1, 9_000_000);
    send('quiet\n', 50_000 + 2 * LINE_RESYNC_IDLE_MS, 9_000_000);
    send('close again\n', 50_000 + 2 * LINE_RESYNC_IDLE_MS + 1, 20_000_000);

    expect(written).toEqual(['\nfirst\n', 'close\n', '\nquiet\n', 'close again\n']);
  });

  it('logs a write that fails', () => {
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    writeError = new Error('port gone');

    server.handleSerialWorkerMessage({
      type: SerialWorkerResponseType.SEND_SERIAL_MESSAGE,
      data: 'message\n',
    });

    expect(errorSpy.mock.calls).toEqual([['Error sending serial message: Error: port gone']]);
  });
});
