import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiServer } from './api_server.js';
import { firmwareUploadLimitHandler } from './controllers/firmware_upload_controller.js';
import { FirmwareUploadStore } from './firmware/firmware_upload_store.js';

// Records the options of every fileUpload() mount, then calls the real
// middleware factory, so the server boots unchanged.
const fileUploadOptions = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock('express-fileupload', async (importOriginal) => {
  const actual = await importOriginal<{ default: (opts: Record<string, unknown>) => unknown }>();
  return {
    default: (opts: Record<string, unknown>) => {
      fileUploadOptions.push(opts);
      return actual.default(opts);
    },
  };
});

// T-042: in the container os.tmpdir() is on the overlay and the firmware
// store on the bind mount, so the firmware route must stage uploads in the
// store's stagingDir (same filesystem as the upload slot), and boot must
// clear what a killed process left there.
describe('ApiServer firmware upload staging', () => {
  let server: ApiServer | undefined;
  let cacheRoot: string;

  beforeEach(() => {
    fileUploadOptions.length = 0;
    cacheRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'astros-fw-staging-'));
  });

  afterEach(async () => {
    await server?.shutdown();
    server = undefined;
    vi.restoreAllMocks();
    fs.rmSync(cacheRoot, { recursive: true, force: true });
  });

  function boot(firmwareCachePath = cacheRoot): Promise<ApiServer> {
    return ApiServer.bootstrap({
      configOverrides: {
        apiPort: 0,
        websocketPort: 0,
        jwtKey: 'fw-staging-test-key',
        skipSerialSetup: true,
        firmwareCachePath,
      },
    });
  }

  it("mounts the firmware route's fileUpload with the store's stagingDir; audio keeps tmpdir()", async () => {
    server = await boot();
    const store = (server as unknown as { firmwareUploadStore: FirmwareUploadStore })
      .firmwareUploadStore;

    const firmware = fileUploadOptions.filter((o) => o.limitHandler === firmwareUploadLimitHandler);
    const others = fileUploadOptions.filter((o) => o.limitHandler !== firmwareUploadLimitHandler);
    expect(firmware).toHaveLength(1);
    expect(others).toHaveLength(1);

    expect(firmware[0].tempFileDir).toBe(store.stagingDir);
    expect(store.stagingDir).toBe(path.join(cacheRoot, 'staging'));
    // The audio route is out of scope: its .mv() copes with EXDEV.
    expect(others[0].tempFileDir).toBe(os.tmpdir());
  });

  it('sweeps staging/ during boot, before the HTTP server listens, and leaves the upload slot alone', async () => {
    const stagingDir = path.join(cacheRoot, 'staging');
    const uploadsDir = path.join(cacheRoot, 'uploads');
    fs.mkdirSync(stagingDir, { recursive: true });
    fs.mkdirSync(uploadsDir, { recursive: true });
    // What a killed process leaves: express-fileupload's temp write and the
    // controller's staged copy.
    fs.writeFileSync(path.join(stagingDir, 'tmp-1-4242'), 'partial');
    fs.writeFileSync(
      path.join(stagingDir, 'astros-firmware-upload-3c3c3c3c-3c3c-4c3c-8c3c-3c3c3c3c3c3c.bin'),
      'partial',
    );
    const slotFile = path.join(uploadsDir, 'upload-4b4b4b4b-4b4b-4b4b-8b4b-4b4b4b4b4b4b.bin');
    fs.writeFileSync(slotFile, 'stored firmware');

    const listen = vi.spyOn(net.Server.prototype, 'listen');
    const realSweep = FirmwareUploadStore.prototype.sweepStaging;
    let listensWhenSweepDone: number | undefined;
    const sweep = vi
      .spyOn(FirmwareUploadStore.prototype, 'sweepStaging')
      .mockImplementation(async function (this: FirmwareUploadStore) {
        await realSweep.call(this);
        listensWhenSweepDone = listen.mock.calls.length;
      });

    server = await boot();

    expect(sweep).toHaveBeenCalledTimes(1);
    expect(fs.readdirSync(stagingDir)).toEqual([]);
    expect(fs.readFileSync(slotFile, 'utf8')).toBe('stored firmware');
    // The sweep finished before the API (or WS) server bound a port.
    expect(listensWhenSweepDone).toBe(0);
    expect(listen).toHaveBeenCalled();
  });

  // express-fileupload creates a missing tempFileDir with a synchronous
  // mkdirSync inside busboy's 'file' event; a throw there is unhandled and
  // exits the process. Without a token too: the mounts run before auth.
  it('answers 500 upload_io_failed to a multipart POST, and keeps serving, when staging/ cannot be created', async () => {
    // A regular file where a parent directory should be: mkdir fails ENOTDIR.
    const blocker = path.join(cacheRoot, 'not-a-dir');
    fs.writeFileSync(blocker, '');
    server = await boot(path.join(blocker, 'firmware-cache'));
    const base = `http://127.0.0.1:${server.getBoundApiPort()}`;
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(4096)]), 'app.bin');
    // Outside vitest that throw exits the process; vitest catches it instead,
    // so listen for it here to fail this test by name.
    const uncaught = vi.fn();
    process.on('uncaughtException', uncaught);
    try {
      const res = await fetch(`${base}/api/firmware/upload`, { method: 'POST', body: form });

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: 'upload_io_failed',
        detail: expect.stringContaining('ENOTDIR'),
      });
      const after = await fetch(`${base}/api/check-session`);
      expect(after.status).toBe(401);
      expect(uncaught).not.toHaveBeenCalled();
    } finally {
      process.off('uncaughtException', uncaught);
    }
  });
});

// vitest.config.ts sets FIRMWARE_CACHE_PATH, so a test that boots ApiServer
// without a firmwareCachePath sweeps a temp dir's staging/, never the
// developer's real ~/.config/astrosserver/firmware-cache/staging/.
describe('vitest firmware cache isolation', () => {
  it('points FIRMWARE_CACHE_PATH at a temp dir for every test', () => {
    expect(process.env.FIRMWARE_CACHE_PATH).toBe(
      path.join(os.tmpdir(), 'astros-api-vitest-firmware-cache'),
    );
  });
});
