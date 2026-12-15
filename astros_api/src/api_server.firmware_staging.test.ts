import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import jsonwebtoken from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiServer } from './api_server.js';
import { firmwareUploadLimitHandler } from './controllers/firmware_upload_controller.js';
import {
  ESP_APP_DESC_MAGIC,
  ESP_APP_DESC_OFFSET,
  ESP_APP_DESC_SIZE,
} from './firmware/esp_app_desc.js';
import { FirmwareUploadStore } from './firmware/firmware_upload_store.js';
// The specifier api_server.ts imports the logger by (CLAUDE.md Vitest gotchas).
import { logger } from './logger.js';

const JWT_KEY = 'fw-staging-test-key';

function signJwt(): string {
  return jsonwebtoken.sign(
    { name: 'fw-staging-test', exp: Math.floor(Date.now() / 1000) + 3600 },
    JWT_KEY,
  );
}

// One multipart POST of `bytes` as the `file` field, with a Bearer token
// unless `token` is null.
function postUpload(
  base: string,
  bytes: Uint8Array,
  token: string | null = signJwt(),
): Promise<Response> {
  const form = new FormData();
  form.append('file', new Blob([bytes]), 'app.bin');
  return fetch(`${base}/api/firmware/upload`, {
    method: 'POST',
    body: form,
    headers: token === null ? {} : { Authorization: `Bearer ${token}` },
  });
}

// A minimal ESP32 app image the store accepts: an esp_app_desc header
// (slot offsets mirror firmware_upload_store.test.ts) plus 1 KB of body.
function makeAppBin(version: string): Uint8Array {
  const head = Buffer.alloc(ESP_APP_DESC_OFFSET + ESP_APP_DESC_SIZE);
  const put = (off: number, str: string) => head.write(str, ESP_APP_DESC_OFFSET + off, 'utf8');
  head.writeUInt32LE(ESP_APP_DESC_MAGIC >>> 0, ESP_APP_DESC_OFFSET);
  put(16, version);
  put(48, 'AstrOs.ESP');
  put(80, '12:00:00');
  put(96, '2026-01-01');
  put(112, 'v5.0.0');
  return new Uint8Array(Buffer.concat([head, Buffer.alloc(1024, 0xcc)]));
}

// Records what would exit a real process: vitest catches these itself.
function watchProcessFailures(): { calls: unknown[]; stop: () => void } {
  const calls: unknown[] = [];
  const onError = (err: unknown) => calls.push(err);
  process.on('uncaughtException', onError);
  process.on('unhandledRejection', onError);
  return {
    calls,
    stop: () => {
      process.off('uncaughtException', onError);
      process.off('unhandledRejection', onError);
    },
  };
}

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
        jwtKey: JWT_KEY,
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
    // controller's staged file.
    fs.writeFileSync(path.join(stagingDir, 'tmp-1-4242'), 'partial');
    fs.writeFileSync(
      path.join(stagingDir, 'astros-firmware-upload-3c3c3c3c-3c3c-4c3c-8c3c-3c3c3c3c3c3c.bin'),
      'partial',
    );
    const slotFile = path.join(uploadsDir, 'upload-4b4b4b4b-4b4b-4b4b-8b4b-4b4b4b4b4b4b.bin');
    fs.writeFileSync(slotFile, 'stored firmware');

    const listen = vi.spyOn(net.Server.prototype, 'listen');
    const realSweep = FirmwareUploadStore.prototype.sweepStagingAtBoot;
    let listensWhenSweepDone: number | undefined;
    const sweep = vi
      .spyOn(FirmwareUploadStore.prototype, 'sweepStagingAtBoot')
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
    // Outside vitest that throw exits the process; vitest catches it instead,
    // so listen for it here to fail this test by name.
    const failures = watchProcessFailures();
    try {
      const res = await postUpload(base, new Uint8Array(4096), null);

      expect(res.status).toBe(500);
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({
        error: 'upload_io_failed',
        detail: expect.stringContaining('ENOTDIR'),
      });
      // Answered before auth: the errno, never the path.
      expect(text).not.toContain(cacheRoot);
      const after = await fetch(`${base}/api/check-session`);
      expect(after.status).toBe(401);
      expect(failures.calls).toEqual([]);
    } finally {
      failures.stop();
    }
  });

  it('stores an upload through the running server, twice, and leaves staging/ empty', async () => {
    server = await boot();
    const base = `http://127.0.0.1:${server.getBoundApiPort()}`;
    const bin = makeAppBin('1.3.0');

    for (const attempt of [1, 2]) {
      const res = await postUpload(base, bin);
      expect(res.status, `upload ${attempt}`).toBe(200);
      expect(await res.json()).toMatchObject({
        sizeBytes: bin.length,
        meta: { version: '1.3.0', projectName: 'AstrOs.ESP', originalFilename: 'app.bin' },
      });
    }

    expect(fs.readdirSync(path.join(cacheRoot, 'staging'))).toEqual([]);
    // The second upload replaced the first: one .bin, its .sha256, its .meta.json.
    const uploads = fs.readdirSync(path.join(cacheRoot, 'uploads'));
    expect(uploads).toHaveLength(3);
    expect(uploads.filter((n) => n.endsWith('.bin'))).toHaveLength(1);
  });

  // The sweep runs at boot only: a request must never clear staging/, where a
  // concurrent upload's staged file lives.
  it('never sweeps staging/ while serving: a file planted after boot survives an upload', async () => {
    server = await boot();
    const base = `http://127.0.0.1:${server.getBoundApiPort()}`;
    const stagingDir = path.join(cacheRoot, 'staging');
    fs.mkdirSync(stagingDir, { recursive: true });
    const planted = path.join(
      stagingDir,
      'astros-firmware-upload-3e3e3e3e-3e3e-4e3e-8e3e-3e3e3e3e3e3e.bin',
    );
    fs.writeFileSync(planted, Buffer.alloc(64));

    const res = await postUpload(base, makeAppBin('1.3.0'));

    expect(res.status).toBe(200);
    expect(fs.existsSync(planted)).toBe(true);
    expect(fs.readdirSync(stagingDir)).toEqual([path.basename(planted)]);
  });
});

// A write failure inside an existing staging/ (ENOSPC, EROFS, EACCES):
// express-fileupload calls next(err), and the app's generic handler answered
// 500 { message: <errno text with the absolute path> } and logged nothing.
describe('ApiServer firmware upload: the temp write into staging/ fails', () => {
  let server: ApiServer | undefined;
  let cacheRoot: string;
  let stagingDir: string;

  beforeEach(() => {
    cacheRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'astros-fw-staging-write-'));
    stagingDir = path.join(cacheRoot, 'staging');
  });

  afterEach(async () => {
    await server?.shutdown();
    server = undefined;
    vi.restoreAllMocks();
    if (fs.existsSync(stagingDir)) fs.chmodSync(stagingDir, 0o755);
    fs.rmSync(cacheRoot, { recursive: true, force: true });
  });

  // A read-only staging/ makes the lib's createWriteStream fail with EACCES.
  // Root ignores the mode bits, so the write would succeed: skipped there.
  it.skipIf(process.getuid?.() === 0)(
    'answers 500 upload_io_failed without the path, logs it, and goes no further',
    async () => {
      server = await ApiServer.bootstrap({
        configOverrides: {
          apiPort: 0,
          websocketPort: 0,
          jwtKey: JWT_KEY,
          skipSerialSetup: true,
          firmwareCachePath: cacheRoot,
        },
      });
      fs.mkdirSync(stagingDir);
      fs.chmodSync(stagingDir, 0o555);
      const errorLog = vi.spyOn(logger, 'error');
      const failures = watchProcessFailures();
      const base = `http://127.0.0.1:${server.getBoundApiPort()}`;
      try {
        const res = await postUpload(base, new Uint8Array(4096));

        expect(res.status).toBe(500);
        const text = await res.text();
        expect(JSON.parse(text)).toEqual({
          error: 'upload_io_failed',
          detail: expect.stringContaining('EACCES'),
        });
        expect(text).not.toContain(cacheRoot);
        expect(errorLog).toHaveBeenCalledWith(
          expect.objectContaining({ stagingDir, err: expect.objectContaining({ code: 'EACCES' }) }),
          'firmware upload: staging write failed',
        );
        // The server still answers, and the failed request never reached the
        // route handler (whose own error answer would be a second response).
        expect((await fetch(`${base}/api/check-session`)).status).toBe(401);
        expect(errorLog.mock.calls.map((c) => c[1])).toEqual([
          'firmware upload: staging write failed',
        ]);
        expect(failures.calls).toEqual([]);
      } finally {
        failures.stop();
      }
    },
  );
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
