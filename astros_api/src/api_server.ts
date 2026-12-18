/**
 * Two-mode entrypoint.
 *
 * - **Production / dev runs** (`node dist/api_server.js`, `tsx src/api_server.ts`):
 *   this file is the main module. The auto-bootstrap block at the bottom (gated by `isMainModule`) calls
 *   `ApiServer.bootstrap()` automatically and installs SIGTERM/SIGINT handlers
 *   that trigger a clean async shutdown. This is how the server runs in the
 *   container.
 *
 * - **Integration test harness** (`src/test_harness/integration_harness.ts`):
 *   the harness imports `ApiServer` and calls `bootstrap()` itself, with
 *   options that point the serial Worker at compiled dist/ and inject an
 *   error callback. The `isMainModule` check at the bottom suppresses the
 *   auto-bootstrap when this file is imported, so importing doesn't spawn
 *   a "default" server in the test process.
 *
 * Production and test paths share the same class; the only differences are
 * the constructor opts (`workerScriptUrl`, `onWorkerError`) and which side
 * initiates `bootstrap()` / `shutdown()`.
 */

import Dotenv from 'dotenv';
import cookieParser from 'cookie-parser';
import path from 'path';
import passport from 'passport';
import { expressjwt as jwt } from 'express-jwt';
import cors from 'cors';
import fileUpload from 'express-fileupload';
import { tmpdir } from 'node:os';

import Express, { Router, Application, RequestHandler as ReqHandler } from 'express';
import { WebSocketServer as Server, WebSocket } from 'ws';
import { v4 as uuid_v4 } from 'uuid';
import { Strategy, type VerifyFunction } from 'passport-local';
import { Worker } from 'worker_threads';

import { pinoHttp } from 'pino-http';

import { UserRepository } from './dal/repositories/user_repository.js';
import { registerLocationRoutes } from './controllers/locations_controller.js';
import { registerAuthRoutes } from './controllers/authentication_controller.js';
import { registerScriptRoutes } from './controllers/scripts_controller.js';
import { registerAudioRoutes } from './controllers/audio_controller.js';
import { registerFileRoutes } from './controllers/file_controller.js';
import { createScriptUpload } from './models/scripts/script_upload.js';
import { ScriptRepository } from './dal/repositories/script_repository.js';

import { ScriptConverter } from './scripting/script_converter.js';
import { SCRIPT_NOT_CONVERTED_MESSAGE } from './scripting/script_upload_problem.js';
import {
  StatusResponse,
  ControllersResponse,
  TransmissionType,
  ControllerLocation,
  ScriptResponse,
  TransmissionStatus,
  ModuleSubType,
  isLocationName,
} from './models/index.js';
import { ControllerRepository } from './dal/repositories/controller_repository.js';
import { createConfigSync } from './models/config/config_sync.js';
import {
  belowMinimumControllers,
  belowMinimumVersion,
  freshFirmwareVersions,
  partitionConfigSync,
  type ReportedFirmware,
} from './serial/config_sync_gate.js';
import { createScriptRun } from './models/scripts/script_run.js';
import { logger } from './logger.js';
import { registerRemoteConfigRoutes } from './controllers/remote_config_controller.js';
import { registerSettingsRoutes } from './controllers/settings_controller.js';
import { ApiKeyValidator } from './guard/api_key_validator.js';
import { JwtOrApiKey } from './guard/jwt_or_api_key.js';
import { JobLock } from './job_lock/job_lock.js';
import { rejectIfLocked } from './guard/ws_lock_guard.js';
import { buildLockStateResponse } from './models/networking/lock_responses.js';
import { buildPanicStateResponse } from './models/networking/panic_responses.js';
import { LineResync } from './serial/line_resync.js';
import { SerialMessageType } from './serial/serial_message.js';
import {
  ConfigSyncResponse,
  ISerialWorkerResponse,
  PollNakResponse,
  PollResponse,
  RegistrationResponse,
  SerialWorkerResponseType,
} from './serial/serial_worker_response.js';
import { LocationsRepository } from './dal/repositories/locations_repository.js';
import { ServoTest } from './models/servo_test.js';
import { FirmwareConfig } from './models/firmware_config.js';
import { meetsMinimum } from './utility/semver.js';
import type { FirmwareBelowMinimumResponse } from './models/networking/firmware_gate_responses.js';

import { fileURLToPath, pathToFileURL } from 'url';

import { initializeDatabase } from './dal/database.js';
import { Kysely, NoResultError } from 'kysely';
import { Database } from './dal/types.js';
import { SystemStatus } from './system_status.js';
import { writeGuard } from './guard/write_guard.js';
import { registerSystemStatusRoutes } from './controllers/system_status_controller.js';
import { WorkerSerialBus } from './firmware/serial_bus.js';
import { FlashJobOrchestrator } from './firmware/flash_orchestrator.js';
import { registerFirmwareFlashRoutes } from './controllers/firmware_flash_controller.js';
import { registerFirmwareReleasesRoutes } from './controllers/firmware_releases_controller.js';
import { registerFirmwareLockStateRoutes } from './controllers/firmware_lock_state_controller.js';
import {
  FIRMWARE_UPLOAD_SIZE_LIMIT_BYTES,
  endChainIfAnswered,
  ensureFirmwareStagingDir,
  firmwareStagingWriteErrorHandler,
  firmwareUploadLimitHandler,
  registerFirmwareUploadRoutes,
} from './controllers/firmware_upload_controller.js';
import { FirmwareCache } from './firmware/firmware_cache.js';
import { FirmwareUploadStore } from './firmware/firmware_upload_store.js';
import { GitHubReleaseService } from './firmware/github_release_service.js';
import { decidePostDeployHeartbeat } from './firmware/post_deploy_heartbeat.js';
import { decideLateJoinSnapshot } from './firmware/late_join_snapshot.js';
import {
  ControllerWatchdog,
  buildDownStatus,
  STATUS_STALE_TIMEOUT_MS,
  STATUS_SWEEP_INTERVAL_MS,
} from 'src/serial/controller_watchdog.js';

const __filename = fileURLToPath(import.meta.url);

const __dirname = path.dirname(__filename);

import { SerialPort } from 'serialport';
import { DelimiterParser } from '@serialport/parser-delimiter';
import { registerPlaylistRoutes } from './controllers/playlist_controller.js';
import { AnimationQueue } from './serial/animation_queue/animation_queue.js';
import {
  convertPlaylistToQueueItem,
  convertScriptToQueueItem,
} from './serial/animation_queue/playlist_converter.js';
import { PlaylistRepository } from './dal/repositories/playlist_repository.js';
// Must use `src/*` alias (not relative path) — esbuild-based runtimes
// (tsx/vitest) treat the two import paths as separate modules and break
// `instanceof` checks across the boundary.
import { PlaylistCycleError } from 'src/models/playlists/playlist_cycle_error.js';

interface IWebSocketMessage {
  msgType: string;
  data: any;
}

interface IServoTestData {
  controllerAddress: string;
  controllerName: string;
  moduleSubType: ModuleSubType;
  moduleIdx: number;
  channelNumber: number;
  value: number;
}

// Test-harness hooks. `workerScriptUrl` points the Worker at compiled dist/
// because tsx loader hooks don't propagate to Worker threads. `onWorkerError`
// surfaces Worker boot failures to the test runner (logger.error is silent
// to vitest). `configOverrides` avoids mutating process.env so concurrent
// harness boots don't clobber each other.
export interface ApiServerOptions {
  workerScriptUrl?: URL;
  onWorkerError?: (err: Error) => void;
  firmwareReleaseFetcher?: typeof fetch;
  flashOrchestratorConfig?: {
    rebootTimeoutMs?: number;
    throttleWindowMs?: number;
    deployStallTimeoutMs?: number;
  };
  configOverrides?: ConfigOverrides;
}

export interface ConfigOverrides {
  readonly serialPort?: string;
  readonly baudRate?: number;
  readonly apiPort?: number;
  readonly websocketPort?: number;
  readonly jwtKey?: string;
  // Full path to the SQLite file (not its directory).
  readonly databasePath?: string;
  readonly firmwareCachePath?: string;
  // Explicit override for the implicit `NODE_ENV=test` skip. The harness sets
  // this `false` so vitest's default NODE_ENV doesn't suppress the serial path
  // it's trying to exercise. An incompatible database skips serial setup
  // even when this is `false`.
  readonly skipSerialSetup?: boolean;
}

// passport-local's verify `done`.
type LoginDone = Parameters<VerifyFunction>[2];

// See file header for the two-mode (production / test-harness) contract.
export class ApiServer {
  private apiPort = 0;
  private websocketPort = 0;
  private clients: Map<string, WebSocket>;

  private app: Application;
  private router: Router;
  private websocket?: Server;

  private serialWorker!: Worker;
  private serialPort: any;
  private serialParser: any;
  private readonly lineResync = new LineResync();

  private readonly workerScriptUrl: URL;
  private readonly onWorkerError?: (err: Error) => void;
  private readonly firmwareReleaseFetcher?: typeof fetch;
  private readonly flashOrchestratorConfig?: {
    rebootTimeoutMs?: number;
    throttleWindowMs?: number;
    deployStallTimeoutMs?: number;
  };
  private readonly configOverrides?: ConfigOverrides;

  private httpServer?: import('http').Server;

  private animationQueue!: AnimationQueue;

  private authHandler!: any;
  private apiKeyValidator!: ReqHandler;
  private jwtOrApiKey!: ReqHandler;

  private db!: Kysely<Database>;
  private systemStatus = new SystemStatus();
  private readonly jobLock = new JobLock();

  // Firmware-OTA wiring. The orchestrator + WorkerSerialBus depend on the
  // serial worker, so they're built in setupSerialPort() and stay undefined
  // when serial setup is skipped — flash routes aren't registered then, so
  // /api/firmware/flash 404s rather than null-derefing.
  private firmwareCache!: FirmwareCache;
  private firmwareUploadStore!: FirmwareUploadStore;
  private githubReleaseService!: GitHubReleaseService;
  private workerSerialBus?: WorkerSerialBus;
  private flashOrchestrator?: FlashJobOrchestrator;
  // POLL_ACK-fed variant cache keyed by controller MAC. Entries never expire;
  // operator recovers stale state via syncControllers (re-poll).
  private readonly controllerVariantCache = new Map<string, string>();
  // MAC → firmware version from that controller's last POLL_ACK, and when it
  // arrived (the master reports the sentinel MAC). Both firmware gates trust
  // only versions received within the watchdog timeout, and treat a missing
  // or stale one in opposite ways: config sync (T-014) refuses the
  // controller, the run and command gate (T-040) lets it through. An entry
  // goes at once on a POLL_ACK without a version (older firmware). A POLL_NAK
  // or a serial port error or close forgets it too, unless it is below the
  // minimum (forgetFirmwareUnlessBelowMinimum).
  private readonly controllerFirmwareCache = new Map<string, ReportedFirmware>();

  private readonly controllerWatchdog = new ControllerWatchdog();

  // Once-per-condition log dedup for handlePollNak's non-broadcast exits.
  // POLL_NAK repeats every ~4s master poll cycle for as long as a padawan is
  // unreachable, so per-frame logging floods the file — the original T-001
  // symptom. Keys: `addr:<mac>` (unknown controller, debug once) and
  // `loc:<controllerId>` (registered but no location — a server-side config
  // gap worth one warn; cleared when handlePollResponse sees the location).
  // Bounded: the NAK parser treats the address as an opaque string, so a
  // corrupt or noisy peer can mint unlimited novel `addr:` keys on a server
  // that runs for months. Capped with FIFO eviction (Sets iterate in
  // insertion order); an evicted condition costs one repeat log line.
  private static readonly POLL_NAK_NOTICED_MAX = 256;
  private readonly pollNakNoticed = new Set<string>();

  // Returns true when the caller should log: key is newly seen (or was
  // evicted). Evicts the oldest entry once the set is at capacity.
  private notePollNakOnce(key: string): boolean {
    if (this.pollNakNoticed.has(key)) return false;
    if (this.pollNakNoticed.size >= ApiServer.POLL_NAK_NOTICED_MAX) {
      const oldest = this.pollNakNoticed.values().next().value;
      if (oldest !== undefined) this.pollNakNoticed.delete(oldest);
    }
    this.pollNakNoticed.add(key);
    return true;
  }
  private statusSweepTimer: NodeJS.Timeout | null = null;

  // Connections already warned about while the database is incompatible.
  // Weak, so closed sockets drop out without a cleanup listener.
  private readonly wsDropNoticed = new WeakSet<WebSocket>();

  // Test-only: lets the harness poll-wait for a POLL_ACK to populate the cache
  // instead of sleeping an arbitrary duration before flashing.
  public getVariantForControllerForTest(mac: string): string | undefined {
    return this.controllerVariantCache.get(mac);
  }

  upload!: any;

  private isSerialWorkerAvailable(): boolean {
    return this.serialWorker !== undefined;
  }

  private sendSerialUnavailable(res?: any): boolean {
    if (this.isSerialWorkerAvailable()) {
      return false;
    }

    logger.warn('Serial services unavailable; serial port setup was skipped or failed');

    if (res) {
      res.status(503);
      res.json({
        message: 'Serial services unavailable',
      });
    }

    return true;
  }

  // Wraps a route: 503 when serial worker is down, 500 on thrown errors.
  // Handler still owns its success / 404 response.
  private withSerialGuard(
    handler: (req: any, res: any, next: any) => Promise<void> | void,
  ): (req: any, res: any, next: any) => Promise<void> {
    return async (req, res, next) => {
      if (this.sendSerialUnavailable(res)) return;
      try {
        await handler(req, res, next);
      } catch (error) {
        logger.error(error);
        res.status(500);
        res.json({
          message: 'Internal server error',
        });
      }
    };
  }

  constructor(opts?: ApiServerOptions) {
    Dotenv.config({ path: __dirname + '/.env' });

    this.configOverrides = opts?.configOverrides;
    this.apiPort = this.configOverrides?.apiPort ?? Number.parseInt(process.env.API_PORT || '3000');
    this.websocketPort =
      this.configOverrides?.websocketPort ?? Number.parseInt(process.env.WEBSOCKET_PORT || '5000');

    this.clients = new Map<string, WebSocket>();
    this.app = Express();
    this.router = Express.Router();

    // Worker threads don't inherit the tsx loader, so the default URL only
    // works against compiled dist/. Tests override to point at dist/ explicitly.
    this.workerScriptUrl =
      opts?.workerScriptUrl ?? new URL('./background_tasks/serial_worker.js', import.meta.url);
    this.onWorkerError = opts?.onWorkerError;
    this.firmwareReleaseFetcher = opts?.firmwareReleaseFetcher;
    this.flashOrchestratorConfig = opts?.flashOrchestratorConfig;

    this.jobLock.subscribe((state) => {
      this.updateClients(buildLockStateResponse(state));
    });
  }

  public async Init() {
    logger.info('Initializing database');
    this.db = await initializeDatabase(this.systemStatus, {
      dbPath: this.configOverrides?.databasePath,
    });

    logger.info('Setting up authentication strategy');
    this.setAuthStrategy();

    logger.info('Setting up API server');
    await this.configApi();

    logger.info('Setting up animation queue');
    this.animationQueue = new AnimationQueue((scriptId, locations) => {
      this.dispatchScriptFromQueue(scriptId, locations);
    });

    // Broadcast panic-state transitions to all WS clients (mirrors the
    // jobLock.subscribe wiring). The on-connect snapshot + GET /panicState
    // cover cold-load; this keeps live clients in sync.
    this.animationQueue.subscribe((state) => {
      this.updateClients(buildPanicStateResponse(state));
    });

    logger.info('Setting up routes');
    this.setRoutes();

    // configOverrides.skipSerialSetup wins over NODE_ENV — vitest defaults
    // NODE_ENV=test, which would otherwise hide the serial path from the
    // integration harness that is specifically exercising it. An incompatible
    // database (DB_NEWER_THAN_SERVER) wins over both.
    const skipSerialSetup =
      this.configOverrides?.skipSerialSetup ?? process.env.NODE_ENV?.toLocaleLowerCase() === 'test';
    if (this.systemStatus.isDbIncompatible()) {
      logger.warn(
        'Skipping serial port setup: database version is newer than this server supports',
      );
    } else if (skipSerialSetup) {
      logger.warn(
        `Skipping serial port setup (configOverrides.skipSerialSetup=${String(this.configOverrides?.skipSerialSetup)}, NODE_ENV=${process.env.NODE_ENV ?? '<unset>'})`,
      );
    } else {
      logger.info('Starting up serial port services');
      this.setupSerialPort();
    }

    logger.info('Starting web services');
    await this.runWebServices();
  }

  // Construct + Init. On boot failure, logs and rethrows wrapped with `cause`.
  public static async bootstrap(opts?: ApiServerOptions): Promise<ApiServer> {
    const server = new ApiServer(opts);
    try {
      await server.Init();
    } catch (error) {
      logger.error(error);
      // Assign `cause` as a property — the ES2022 constructor option isn't
      // available with tsconfig.target=ES6. Node 20 still surfaces it.
      const wrapped = new Error('Failed to initialize server');
      (wrapped as Error & { cause?: unknown }).cause = error;
      throw wrapped;
    }

    return server;
  }

  private setAuthStrategy(): void {
    passport.use(
      new Strategy(
        {
          usernameField: 'username',
        },
        (username: unknown, password: unknown, done) => this.verifyLogin(username, password, done),
      ),
    );
  }

  // The passport-local verify callback. Passport doesn't await it, so a
  // rejection here would be unhandled and exit the process (T-039).
  // checkLogin answers every outcome itself; this catch is for a throw out of
  // its own catch, e.g. the login handler failing after it has answered.
  private verifyLogin(username: unknown, password: unknown, done: LoginDone): void {
    this.checkLogin(username, password, done).catch((err) => {
      logger.error({ err }, 'Login failed after answering the request');
    });
  }

  private async checkLogin(username: unknown, password: unknown, done: LoginDone): Promise<void> {
    // done() stays inside the try: done(null, user) synchronously runs the
    // login handler, which signs the token, and a throw there must become a
    // 500 too.
    try {
      // A non-string username (JSON `true`, which better-sqlite3 can't bind,
      // or a number) is a bad credential: 401, not the 500 below.
      if (typeof username !== 'string') {
        return done(null, false, { message: 'User not found' });
      }
      const user = await new UserRepository(this.db).getByUsername(username);
      // A non-string password (JSON `123`) would make pbkdf2Sync throw.
      if (typeof password !== 'string' || !user.validatePassword(password)) {
        return done(null, false, { message: 'Password is wrong' });
      }
      return done(null, user);
    } catch (err) {
      // getByUsername throws NoResultError for a missing row.
      if (err instanceof NoResultError) {
        return done(null, false, { message: 'User not found' });
      }
      logger.error({ err }, 'Login failed with an error');
      // The login handler answers 500 with res.json(error). A fixed error
      // keeps internals (a SqliteError's code) out of the body, and can't
      // fail to serialise.
      return done(new Error('Login failed'));
    }
  }

  private async configApi(): Promise<void> {
    const loggerMiddleware = pinoHttp({
      logger: logger,
      autoLogging: true,
      serializers: {
        req(req) {
          return { method: req.method, url: req.url };
        },
        res(res) {
          return { statusCode: res.statusCode };
        },
      },
      customSuccessMessage(req, res) {
        return `${req.method} ${req.url} ${res.statusCode}`;
      },
      customErrorMessage(req, res, error) {
        return `${req.method} ${req.url} ${res.statusCode} - ${error.message}`;
      },
      customLogLevel(req, res, error) {
        if (res.statusCode >= 400 && res.statusCode < 500) {
          return 'warn';
        } else if (res.statusCode >= 500 || error) {
          return 'error';
        }
        return 'info';
      },
    });

    this.app.use(loggerMiddleware);

    const allowedOrigins = process.env.CORS_ORIGIN
      ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim())
      : ['http://localhost:5173', 'http://localhost:8080'];

    this.app.use(
      cors({
        origin: allowedOrigins,
        credentials: true,
      }),
    );
    // Built before the fileUpload mounts: the firmware route stages into
    // its stagingDir. No Worker dependency, so it's constructed even when
    // serial setup is skipped.
    this.firmwareUploadStore = new FirmwareUploadStore({
      rootDir: this.configOverrides?.firmwareCachePath,
    });
    // This server isn't listening yet, so none of its uploads can be in
    // flight: clear what earlier runs left in staging/ (an upload a crashed
    // or killed process left, temp files of refused requests; see
    // sweepStagingAtBoot). Assumes one API process per data folder: a second
    // process started on the same folder sweeps the live one's in-flight
    // files before it fails to bind its port (EADDRINUSE). Never rejects (a
    // failure is a warning, not a blocked boot).
    await this.firmwareUploadStore.sweepStagingAtBoot();

    // Path-scoped `fileUpload` mounts so the firmware-route limits and
    // the firmware-themed `limitHandler` only apply to `/api/firmware/upload`.
    // A single global `app.use(fileUpload(...))` would also catch
    // `/api/audio/savefile`, where the 413 body shape (typed JSON) and copy
    // ("Firmware upload exceeds…") don't match the audio UI's contract.
    //
    // Where each route stages: the firmware route writes its temp files to
    // the store's stagingDir, on the store's filesystem, because store()
    // promotes the staged file with a rename, which fails with EXDEV across
    // filesystems (in the container tmpdir() is the overlay and the store
    // the bind mount). The audio route keeps tmpdir(): its `.mv()` falls
    // back to copy-and-delete across filesystems.
    //
    // Both routes need `useTempFiles` so a 50 MB body streams to disk, not
    // into RAM; `.mv()` then moves the temp file (a rename, or
    // copy-and-delete across filesystems). Both impose a 50 MB ceiling — the audio
    // route uses express-fileupload's default `responseOnLimit` (plain
    // text "File size limit has been reached") rather than the
    // firmware-typed JSON handler.
    //
    // 50 MB ceiling rationale: AstrOs.ESP binaries are ~1.2 MB; this
    // leaves an order of magnitude of headroom while preventing an
    // authenticated operator from buffering a multi-GB POST. Audio
    // assets historically fit comfortably under the same ceiling.
    // `abortOnLimit` rejects a file over the limit with 413. Once
    // `limitHandler` has sent the body, its `closeConnection` skips only
    // its own 413 write: it still unpipes and drains the request. Its
    // cleanup removes only the oversized file's temp file. The limit is
    // per file, and these mounts run before auth.
    //
    // Around the firmware fileUpload mount:
    //   - ensureFirmwareStagingDir goes before it: the lib's own mkdir of a
    //     missing tempFileDir is synchronous and unguarded, and a throw
    //     there exits the process.
    //   - firmwareStagingWriteErrorHandler goes directly after it: a failed
    //     temp write into staging/ answers upload_io_failed (the errno, no
    //     path) instead of the generic handler's message with the path.
    //   - endChainIfAnswered follows: after next(err) the lib calls next()
    //     again, which must not reach the route handler.
    this.app.use('/api/firmware/upload', ensureFirmwareStagingDir(this.firmwareUploadStore));
    this.app.use(
      '/api/firmware/upload',
      fileUpload({
        useTempFiles: true,
        tempFileDir: this.firmwareUploadStore.stagingDir,
        limits: { fileSize: FIRMWARE_UPLOAD_SIZE_LIMIT_BYTES },
        abortOnLimit: true,
        limitHandler: firmwareUploadLimitHandler,
      }),
    );
    this.app.use(
      '/api/firmware/upload',
      firmwareStagingWriteErrorHandler(this.firmwareUploadStore),
    );
    this.app.use('/api/firmware/upload', endChainIfAnswered);
    this.app.use(
      '/api/audio/savefile',
      fileUpload({
        useTempFiles: true,
        tempFileDir: tmpdir(),
        limits: { fileSize: FIRMWARE_UPLOAD_SIZE_LIMIT_BYTES },
        abortOnLimit: true,
      }),
    );
    this.app.use(Express.json());
    this.app.use(Express.urlencoded({ extended: false }));
    this.app.use(cookieParser());
    this.app.use(Express.static(path.join(__dirname, 'public')));
    this.app.use(passport.initialize());
    this.app.use('/api', writeGuard(this.systemStatus, this.jobLock));
    this.app.use('/api', this.router);

    this.app.get('/index.html', (req, res) => {
      res.send('Hello World!');
    });

    this.app.use((req: any, res: any, next: any) => {
      res.status(404).json({
        message: 'Endpoint not found',
      });
    });

    this.app.use((err: any, req: any, res: any, next: any) => {
      res.locals.message = err.message;
      res.locals.error = req.app.get('env') === 'development' ? err : {};
      res.status(err.status || 500).json({
        message: err.message || 'Internal server error',
      });
    });

    const jwtKey = this.configOverrides?.jwtKey ?? process.env.JWT_KEY;
    if (!jwtKey) {
      // Throw, don't process.exit — the harness imports this class and a
      // library-level exit defeats any caller's misconfiguration handling.
      // The auto-bootstrap block at file-bottom owns process.exit.
      throw new Error(
        'JWT_KEY is required (set process.env.JWT_KEY or pass configOverrides.jwtKey)',
      );
    }

    this.authHandler = jwt({
      secret: jwtKey,
      algorithms: ['HS256'],
    });

    this.apiKeyValidator = ApiKeyValidator(this.db);
    this.jwtOrApiKey = JwtOrApiKey(this.authHandler, this.apiKeyValidator);

    // Firmware infrastructure has no Worker dependency — safe to construct
    // unconditionally even when serial setup is skipped. (The upload store
    // is built above, before the fileUpload mounts.)
    this.firmwareCache = new FirmwareCache({ rootDir: this.configOverrides?.firmwareCachePath });
    this.githubReleaseService = new GitHubReleaseService(
      process.env.FIRMWARE_REPO ?? 'battlesloth/AstrOs.ESP',
      this.firmwareReleaseFetcher ?? fetch,
    );
  }

  private setRoutes(): void {
    registerAuthRoutes(this.router, this.authHandler, this.db);
    registerSystemStatusRoutes(this.router, this.systemStatus);
    // Firmware routes whose dependencies are available before setupSerialPort()
    // belong here so they stay registered when serial is skipped (test envs,
    // future no-hardware boot modes). The flash route still lives in
    // setupSerialPort() because flashOrchestrator needs the serial Worker.
    //   - lock-state: depends on this.jobLock (a field initializer)
    //   - releases:   depends on this.githubReleaseService (built in configApi)
    registerFirmwareLockStateRoutes(this.router, this.jobLock);
    registerFirmwareReleasesRoutes(this.router, this.authHandler, this.githubReleaseService);
    registerFirmwareUploadRoutes(this.router, this.authHandler, this.firmwareUploadStore);
    registerLocationRoutes(this.router, this.authHandler, this.db);
    registerScriptRoutes(this.router, this.authHandler, this.db);
    registerPlaylistRoutes(this.router, this.authHandler, this.db);
    registerRemoteConfigRoutes(this.router, this.authHandler, this.apiKeyValidator, this.db);
    registerSettingsRoutes(this.router, this.authHandler, this.db);
    registerAudioRoutes(this.router, this.authHandler, this.db);
    registerFileRoutes(this.router, this.authHandler, this.db);

    this.router.get('/check-session', this.authHandler, (req: any, res: any, next: any) => {
      res.status(200);
      res.json({ isAuthenticated: true });
    });

    this.router.get(
      '/locations/syncconfig',
      this.authHandler,
      this.withSerialGuard((req, res, next) => this.syncControllerConfig(req, res, next)),
    );

    this.router.get(
      '/locations/synccontrollers',
      this.authHandler,
      this.withSerialGuard((req, res, next) => this.syncControllers(req, res, next)),
    );

    this.router.get(
      '/scripts/upload',
      this.authHandler,
      this.withSerialGuard((req, res, next) => this.uploadScript(req, res, next)),
    );

    this.router.get(
      '/scripts/run',
      this.authHandler,
      this.withSerialGuard((req, res, next) => this.runScript(req, res, next)),
    );

    this.router.get(
      '/playlists/run',
      this.authHandler,
      this.withSerialGuard((req, res, next) => this.runPlaylist(req, res, next)),
    );

    this.router.post(
      '/settings/formatSD',
      this.authHandler,
      this.withSerialGuard((req, res, next) => this.formatSD(req, res, next)),
    );

    this.router.post(
      '/directcommand',
      this.authHandler,
      this.withSerialGuard((req, res, next) => this.directCommand(req, res, next)),
    );

    // Both panic routes take a JWT or the API key: AstrOs.Screen can't hold a
    // JWT (T-031).
    this.router.post(
      '/panicStop',
      this.jwtOrApiKey,
      this.withSerialGuard((req, res, next) => this.panicStop(req, res, next)),
    );

    this.router.post('/panicClear', this.jwtOrApiKey, (req: any, res: any, next: any) => {
      this.animationQueue.clearPanicStop();
      res.status(200);
      res.json({ message: 'success' });
    });

    // Hydrate endpoint so a client learns the current panic state on
    // load/refresh before the WS on-connect snapshot arrives. Unauthenticated,
    // mirroring the sibling state-read GETs (/system/status, /firmware/lock-state)
    // — a non-sensitive boolean, and the on-mount fetch may run pre-login.
    this.router.get('/panicState', (req: any, res: any) => {
      res.status(200).json(this.animationQueue.getPanicState());
    });

    // API key secured routes
    this.router.get(
      '/remotecontrol',
      this.apiKeyValidator,
      this.withSerialGuard((req, res, next) => this.remoteControl(req, res, next)),
    );
  }

  private setupSerialPort(): void {
    this.serialWorker = new Worker(this.workerScriptUrl);

    this.serialWorker.on('exit', (exit) => {
      logger.info(exit);
    });
    this.serialWorker.on('error', (err) => {
      logger.error(err);
      this.onWorkerError?.(err);
    });

    this.serialWorker.on('message', (msg) => {
      this.handleSerialWorkerMessage(msg);
    });

    // Built here (not in configApi) because WorkerSerialBus needs the
    // serialWorker reference. Flash routes register alongside so they 404
    // when serial setup is skipped instead of hitting an undefined orchestrator.
    this.workerSerialBus = new WorkerSerialBus({ worker: this.serialWorker });
    this.flashOrchestrator = new FlashJobOrchestrator({
      bus: this.workerSerialBus,
      jobLock: this.jobLock,
      cache: this.firmwareCache,
      upload: this.firmwareUploadStore,
      releaseService: this.githubReleaseService,
      controllersStore: {
        // Snapshot per call so validateControllers doesn't race a concurrent
        // POLL_ACK update of the underlying Map. Filter to the operator's
        // requested MAC set so the flash scopes to what the UI selected
        // (rather than every controller the server has ever heard from).
        // The orchestrator detects requested-but-missing MACs and throws
        // `controllers_unknown` with detail; this side just returns the
        // intersection.
        listFlashTargets: async (requestedIds) => {
          const wanted = new Set(requestedIds);
          return Array.from(this.controllerVariantCache.entries())
            .filter(([id]) => wanted.has(id))
            .map(([id, variant]) => ({ id, variant }));
        },
      },
      emitWs: (msg) => this.updateClients(msg),
      config: this.flashOrchestratorConfig,
    });
    registerFirmwareFlashRoutes(this.router, this.authHandler, this.flashOrchestrator);

    try {
      this.serialPort = new SerialPort({
        path: this.configOverrides?.serialPort ?? process.env.SERIAL_PORT ?? '/dev/ttyS0',
        baudRate:
          this.configOverrides?.baudRate ?? Number.parseInt(process.env.BAUD_RATE || '9600'),
      });

      this.serialPort.on('error', (err: any) => {
        logger.error(`Serial port error: ${err}`);
        try {
          this.handleSerialLinkLost();
        } catch (e) {
          logger.error({ err: e }, 'markAllDown broadcast (serial error) failed');
        }
      });

      this.serialPort.on('close', () => {
        logger.warn('Serial port closed');
        try {
          this.handleSerialLinkLost();
        } catch (e) {
          logger.error({ err: e }, 'markAllDown broadcast (serial close) failed');
        }
      });

      this.serialParser = this.serialPort
        .pipe(new DelimiterParser({ delimiter: '\n' }))
        .on('data', (data: any) => {
          this.serialWorker.postMessage({
            type: SerialMessageType.SERIAL_MSG_RECEIVED,
            data: data.toString(),
          });
        });

      // Staleness watchdog: a controller silent past the timeout flips to DOWN.
      // Suppressed during an OTA flash — the master reboots and polls pause past
      // the timeout, and the firmware-stages board owns status then.
      this.statusSweepTimer = setInterval(() => {
        try {
          if (this.flashOrchestrator?.getCurrentJob()) {
            return;
          }
          for (const id of this.controllerWatchdog.sweep(Date.now())) {
            this.updateClients(buildDownStatus(id));
          }
        } catch (err) {
          logger.error({ err }, 'status sweep failed');
        }
      }, STATUS_SWEEP_INTERVAL_MS);
      this.statusSweepTimer?.unref();
    } catch (err) {
      logger.error(`Failed to open serial port: ${err}`);
    }
  }

  private async runWebServices(): Promise<void> {
    // Await both binds so bootstrap() rejects cleanly on EADDRINUSE and
    // getBoundApiPort/getBoundWebsocketPort have something to read.
    // API_PORT/WEBSOCKET_PORT='0' requests ephemeral ports — the harness
    // uses this to avoid TOCTOU on "find free port, bind later".
    await new Promise<void>((resolve, reject) => {
      const httpServer = this.app.listen(this.apiPort, () => {
        logger.info(`The application is listening on port ${this.getBoundApiPort()}`);
        resolve();
      });
      this.httpServer = httpServer;
      httpServer.once('error', reject);
    });

    // If WS bind fails the HTTP server above is already listening; the
    // catch below rolls it back to avoid leaking a live socket and
    // double-emitting systemStatus frames from an orphaned subscriber.
    let unsubscribeSystemStatus: (() => void) | undefined;
    try {
      const ws = (this.websocket = new Server({ port: this.websocketPort }));

      unsubscribeSystemStatus = this.systemStatus.subscribe((state) => {
        this.updateClients({ type: TransmissionType.systemStatus, data: state });
      });

      // Attach the connection handler before awaiting 'listening' to close
      // the window where a racing client connects without a listener.
      ws.on('connection', (conn) => {
        const id = uuid_v4();
        this.clients.set(id, conn);

        try {
          conn.send(
            JSON.stringify({
              type: TransmissionType.systemStatus,
              data: this.systemStatus.getState(),
            }),
          );
        } catch (err) {
          logger.error(`websocket initial systemStatus send error: ${err}`);
        }

        // Late-join lock snapshot: a client connecting while the lock is held
        // would otherwise wait until the next acquire/release to learn state.
        try {
          conn.send(JSON.stringify(buildLockStateResponse(this.jobLock.getState())));
        } catch (err) {
          logger.error(`websocket initial lockState send error: ${err}`);
        }

        // Late-join panic snapshot: a client connecting while the queue is
        // panicked learns it immediately rather than at the next transition.
        try {
          conn.send(JSON.stringify(buildPanicStateResponse(this.animationQueue.getPanicState())));
        } catch (err) {
          logger.error(`websocket initial panicState send error: ${err}`);
        }

        // Late-join flash-job snapshot — only emitted when a job is in flight.
        // No history persistence in v1, so completed jobs are not retained.
        if (this.flashOrchestrator !== undefined) {
          try {
            const snapshot = decideLateJoinSnapshot(this.flashOrchestrator.getCurrentJob());
            if (snapshot.kind === 'flashJobStarted') {
              conn.send(
                JSON.stringify({
                  type: TransmissionType.flashJobStarted,
                  data: snapshot.data,
                }),
              );
            }
          } catch (err) {
            logger.error(`websocket initial flashJobStarted send error: ${err}`);
          }
        }

        conn.on('message', (msg) => {
          this.handleWebsocketMessage(msg.toString(), conn);
        });

        conn.on('close', () => {
          this.clients.delete(id);
          logger.info(`websocket disconnected: id=${id}`);
        });

        conn.on('error', (err) => {
          logger.error(`websocket client error: id=${id}, ${err}`);
          this.clients.delete(id);
        });

        logger.info(`websocket connected: id=${id}`);
      });

      await new Promise<void>((resolve, reject) => {
        ws.once('listening', () => resolve());
        ws.once('error', reject);
      });
      logger.info(`websocket server listening on port ${this.getBoundWebsocketPort()}`);
    } catch (wsErr) {
      // Roll back: detach the systemStatus subscriber, close the HTTP
      // server, and close any partial WS instance (ws schedules its bind
      // on next tick, so the Server may exist even when listen errored).
      if (unsubscribeSystemStatus !== undefined) {
        unsubscribeSystemStatus();
      }
      const httpServer = this.httpServer;
      this.httpServer = undefined;
      if (httpServer !== undefined) {
        // Log close errors instead of rethrowing — wsErr is the primary
        // fault the caller asked about; an ENOTLISTENING here would still
        // signal a real leak the operator needs to see.
        await new Promise<void>((resolve) =>
          httpServer.close((closeErr) => {
            if (closeErr) {
              logger.warn(`runWebServices rollback: httpServer.close failed: ${closeErr.message}`);
            }
            resolve();
          }),
        );
      }
      const partialWs = this.websocket;
      this.websocket = undefined;
      if (partialWs !== undefined) {
        // ws.Server.close() can hang forever on an instance that errored
        // before 'listening' — race a 1s timeout so rollback always completes.
        try {
          await Promise.race([
            new Promise<void>((resolve) => partialWs.close(() => resolve())),
            new Promise<void>((resolve) => setTimeout(resolve, 1000)),
          ]);
        } catch (closeErr) {
          // Don't mask wsErr.
          const msg = closeErr instanceof Error ? closeErr.message : String(closeErr);
          logger.warn(`runWebServices rollback: partialWs.close threw: ${msg}`);
        }
      }
      throw wsErr;
    }
  }

  // Resolves the kernel-assigned port when API_PORT=0. Throws if called
  // before runWebServices completes.
  public getBoundApiPort(): number {
    if (this.httpServer === undefined) {
      throw new Error('ApiServer.getBoundApiPort: httpServer not yet running');
    }
    const addr = this.httpServer.address();
    if (typeof addr !== 'object' || addr === null) {
      throw new Error(
        `ApiServer.getBoundApiPort: httpServer.address() returned ${typeof addr}, expected object`,
      );
    }
    return addr.port;
  }

  // See getBoundApiPort. Also throws on a unix-socket WS bind, which the
  // ws types permit but this codebase never uses.
  public getBoundWebsocketPort(): number {
    if (this.websocket === undefined) {
      throw new Error('ApiServer.getBoundWebsocketPort: websocket not yet running');
    }
    const addr = this.websocket.address();
    if (typeof addr === 'string') {
      throw new Error(
        'ApiServer.getBoundWebsocketPort: websocket bound to unix socket, no port available',
      );
    }
    if (addr === null) {
      throw new Error('ApiServer.getBoundWebsocketPort: websocket.address() returned null');
    }
    return addr.port;
  }

  handleWebsocketMessage(msg: string, conn: WebSocket): void {
    if (this.systemStatus.isDbIncompatible()) {
      // Once per connection: a slider client would otherwise flood the log.
      if (!this.wsDropNoticed.has(conn)) {
        this.wsDropNoticed.add(conn);
        logger.warn(
          'Dropping websocket messages: database version is newer than this server supports',
        );
      }
      return;
    }

    try {
      const parsed = JSON.parse(msg) as IWebSocketMessage;

      // Per-connection lock guard for write-class messages during a flash.
      // HTTP requests are gated separately by writeGuard on /api.
      if (rejectIfLocked(parsed.msgType, conn, this.jobLock)) return;

      switch (parsed.msgType) {
        case 'SERVO_TEST':
          this.servoMoveCommand(parsed.data as IServoTestData);
          break;
        default:
          logger.error(`Unknown websocket message type: ${parsed.msgType}`);
          break;
      }
    } catch (error) {
      logger.error(`Error parsing websocket message: ${error}`);
    }
  }

  handleSerialWorkerMessage(msg: ISerialWorkerResponse): void {
    switch (msg.type) {
      case SerialWorkerResponseType.UNKNOWN:
        logger.error(`Invalid message received: ${JSON.stringify(msg)}`);
        break;
      case SerialWorkerResponseType.SEND_SERIAL_MESSAGE:
        this.serialPort.write(this.lineResync.frame(msg.data, performance.now()), (err: any) => {
          if (err) {
            logger.error(`Error sending serial message: ${err}`);
          }
        });
        break;
      case SerialWorkerResponseType.UPDATE_CLIENTS:
        this.updateClients(msg);
        break;
      case SerialWorkerResponseType.REGISTRATION_SYNC:
        this.handleResgistraionResponse(msg);
        break;
      case SerialWorkerResponseType.POLL:
        this.handlePollResponse(msg);
        break;
      case SerialWorkerResponseType.POLL_NAK:
        this.handlePollNak(msg as PollNakResponse);
        break;
      case SerialWorkerResponseType.NO_OP:
        // Valid frame the worker parsed but the server takes no action on
        // (e.g. FORMAT_SD_ACK). Already debug-logged worker-side.
        break;
      case SerialWorkerResponseType.CONFIG_SYNC:
        this.handleConfigSync(msg);
        break;
      case SerialWorkerResponseType.SCRIPT_DEPLOY:
        this.handleScriptDeployResponse(msg);
        break;
    }
  }
  //#region FROM SERIAL

  async handleResgistraionResponse(msg: ISerialWorkerResponse) {
    try {
      logger.info(`Handling registration response: ${JSON.stringify(msg)}`);

      const val = msg as RegistrationResponse;

      const controllerRepo = new ControllerRepository(this.db);

      await controllerRepo.insertControllers(val.registrations);

      const controllers = await controllerRepo.getControllers();

      logger.info(`Controllers after registration sync: ${JSON.stringify(controllers)}`);

      const update: ControllersResponse = {
        type: TransmissionType.controllers,
        success: val.success,
        message: '',
        controllers,
      };
      this.updateClients(update);
    } catch (error) {
      logger.error(`Error handling registration response: ${error}`);
      this.updateClients({
        type: TransmissionType.controllers,
        success: false,
        message: '',
        controllers: [],
      } as ControllersResponse);
    }
  }

  async handlePollResponse(msg: ISerialWorkerResponse) {
    try {
      const val = msg as PollResponse;

      // Update the variant cache before the DB lookups below — those can
      // fail for first-poll controllers, but the cache should still populate.
      // Skip empty variants (pre-c.6c.1 firmware) so a regression doesn't
      // poison the cache.
      const variant = val.controller.variant;
      if (typeof variant === 'string' && variant.length > 0) {
        this.controllerVariantCache.set(val.controller.address, variant);
      }
      // Unlike the variant cache above: firmware 1.2.0+ always reports a
      // version, so a POLL_ACK without one means older firmware on that
      // controller (or a pre-1.2.0 master relaying it): both gates must stop
      // trusting a version an earlier poll reported, even one below the
      // minimum.
      const reportedVersion = val.controller.firmwareVersion;
      if (typeof reportedVersion === 'string' && reportedVersion.length > 0) {
        this.controllerFirmwareCache.set(val.controller.address, {
          version: reportedVersion,
          receivedAt: Date.now(),
        });
      } else {
        this.controllerFirmwareCache.delete(val.controller.address);
      }

      // Only the master's post-deploy POLL_ACK (sentinel MAC, version
      // matches target) releases the flash lock — padawans polling during
      // a flash would otherwise race the master.
      const currentJob = this.flashOrchestrator?.getCurrentJob() ?? null;
      const decision = decidePostDeployHeartbeat(
        val.controller.address,
        val.controller.firmwareVersion,
        currentJob,
      );
      switch (decision.kind) {
        case 'fire':
          this.flashOrchestrator?.notifyMasterHeartbeat(decision.version);
          break;
        case 'empty_version_during_flash':
          logger.info(
            `flash heartbeat: master POLL_ACK from ${decision.from} carried no firmwareVersion during active flash ${decision.jobId}; relying on reboot-timer fallback`,
          );
          break;
        case 'version_mismatch':
          logger.info(
            `flash heartbeat: master POLL_ACK firmwareVersion=${decision.reported} does not match expected ${decision.expected} for job ${decision.jobId}; ignoring`,
          );
          break;
        case 'no_active_job':
        case 'not_master':
          break;
      }

      const controlerRepo = new ControllerRepository(this.db);
      const locationRepo = new LocationsRepository(this.db);

      const controller = await controlerRepo.getControllerByAddress(val.controller.address);

      if (controller === null) {
        logger.error(`Controller not found for address: ${val.controller.address}`);
        return;
      }

      const location = await locationRepo.getLocationByController(controller.id);

      if (location === null) {
        logger.error(`Location not found for controller: ${val.controller.name}`);
        return;
      }
      // Location resolved — re-arm handlePollNak's one-shot no-location warn.
      this.pollNakNoticed.delete(`loc:${controller.id}`);

      const firmwareVersion = val.controller.firmwareVersion;
      const firmwareCompatible = meetsMinimum(
        firmwareVersion,
        FirmwareConfig.MINIMUM_FIRMWARE_VERSION,
      );

      const update: StatusResponse = {
        type: TransmissionType.status,
        success: true,
        message: '',
        controllerId: controller.id,
        controllerAddress: val.controller.address,
        controllerLocation: location.locationName,
        up: true,
        synced: val.controller.fingerprint === location.configFingerprint,
        firmwareVersion,
        firmwareCompatible,
      };

      if (isLocationName(location.locationName)) {
        this.controllerWatchdog.recordAck(
          {
            controllerId: controller.id,
            controllerAddress: val.controller.address,
            controllerLocation: location.locationName,
          },
          Date.now(),
        );
      } else {
        logger.error(
          `handlePollResponse: unexpected location name '${location.locationName}' for controller ${controller.id}; skipping watchdog tracking`,
        );
      }

      this.updateClients(update);
    } catch (error) {
      logger.error(error, 'Error handling poll response');
    }
  }

  // The serial link to the master is gone: every controller is DOWN, and no
  // cached firmware version can be trusted until polls resume (T-014), except
  // one below the minimum (forgetFirmwareUnlessBelowMinimum).
  private handleSerialLinkLost() {
    for (const address of [...this.controllerFirmwareCache.keys()]) {
      this.forgetFirmwareUnlessBelowMinimum(address);
    }
    for (const id of this.controllerWatchdog.markAllDown()) {
      this.updateClients(buildDownStatus(id));
    }
  }

  // Master reported a padawan unreachable (POLL_NAK). Broadcast DOWN once per
  // outage: recordNak is edge-triggered, and a later POLL_ACK re-arms it. The
  // 10s watchdog stale sweep stays as the backstop for a silent master.
  async handlePollNak(msg: PollNakResponse) {
    try {
      // First, before the flash-lock return (a padawan being re-flashed must
      // not keep a compliant version it reported before the flash) and before
      // the controller/location lookups, which an unregistered or unassigned
      // controller never passes. Sync would stop trusting the version after
      // the watchdog timeout anyway; this forgets it at once (T-014). A
      // version below the minimum stays until it ages out or the board
      // reports another (forgetFirmwareUnlessBelowMinimum), so a board
      // re-flashed up from 1.2.x is refused until then.
      this.forgetFirmwareUnlessBelowMinimum(msg.controller.address);

      // Suppressed during an OTA flash for the same reason as the stale
      // sweep: controllers reboot mid-flash and the firmware-stages board
      // owns status then. Dropping the edge is safe — after the lock
      // releases, the first un-suppressed sweep (≤2s) or the next NAK (the
      // master re-NAKs unreachable padawans every ~4s poll cycle once its
      // polling resumes post-OTA) re-asserts the DOWN.
      if (this.flashOrchestrator?.getCurrentJob()) {
        return;
      }

      const controllerRepo = new ControllerRepository(this.db);
      const locationRepo = new LocationsRepository(this.db);

      // find* variants, not get*ByAddress/get*ByController: the OrThrow
      // originals treat a miss as an exception (with repo-level error logs),
      // but for a repeating NAK both misses are ordinary handled states.
      const controller = await controllerRepo.findControllerByAddress(msg.controller.address);
      if (controller === null) {
        // Not an error: the master can NAK a padawan this server never
        // registered. Logged once per address (bounded dedup — see pollNakNoticed).
        if (this.notePollNakOnce(`addr:${msg.controller.address}`)) {
          logger.debug(
            `handlePollNak: no controller for address ${msg.controller.address} (master calls it '${msg.controller.name}')`,
          );
        }
        return;
      }

      const location = await locationRepo.findLocationByController(controller.id);
      if (location === null || !isLocationName(location.locationName)) {
        // Registered controller with no (valid) location is a server-side
        // config gap: while the board is offline only NAKs arrive, so the
        // ACK path's error logs never fire and the UI can never show DOWN.
        // One warn per outage-ish window; handlePollResponse clears the key
        // once the location resolves.
        if (this.notePollNakOnce(`loc:${controller.id}`)) {
          logger.warn(
            `handlePollNak: controller ${controller.name} (${controller.id}) has no valid location — cannot broadcast DOWN for ${msg.controller.address}`,
          );
        }
        return;
      }
      this.pollNakNoticed.delete(`loc:${controller.id}`);

      // Re-check after the awaits: a flash job registered mid-lookup would
      // otherwise consume the edge trigger and broadcast during the flash.
      if (this.flashOrchestrator?.getCurrentJob()) {
        return;
      }

      const identity = {
        controllerId: controller.id,
        controllerAddress: msg.controller.address,
        controllerLocation: location.locationName,
      };

      if (this.controllerWatchdog.recordNak(identity)) {
        this.updateClients(buildDownStatus(identity));
      }
    } catch (error) {
      logger.error(error, `Error handling poll nak for ${msg.controller.address}`);
    }
  }

  async handleConfigSync(msg: ISerialWorkerResponse) {
    try {
      const val = msg as ConfigSyncResponse;

      const locationRepo = new LocationsRepository(this.db);

      const locationId = await locationRepo.getLocationIdByControllerByMac(val.controller.address);

      if (!locationId) {
        logger.error(`Location not found for controller: ${val.controller.name}`);
        return;
      }

      await locationRepo.updateLocationFingerprint(locationId, val.controller.fingerprint ?? '');
    } catch (error) {
      logger.error(`Error handling config sync response: ${error}`);
    }
  }

  private async handleScriptDeployResponse(msg: ISerialWorkerResponse) {
    try {
      const val = msg as ConfigSyncResponse;

      const locationRepo = new LocationsRepository(this.db);
      const scriptRepo = new ScriptRepository(this.db);

      // script_deployments.location_id is a FK to locations.id (a UUID), so the
      // DB write/read below must use the location id. The WS
      // ScriptResponse.locationId, by contrast, is the Location enum value
      // ('body'|'core'|'dome') the frontend keys deploymentStatus by — i.e. the
      // location *name*. Resolve both; using the name for the FK column throws
      // "FOREIGN KEY constraint failed".
      const locationId = await locationRepo.getLocationIdByControllerByMac(val.controller.address);
      const locationName = await locationRepo.getLocationNameByMac(val.controller.address);

      if (val.success) {
        const now = new Date();

        await scriptRepo.updateScriptControllerUploaded(val.scriptId, locationId, now);

        const update: ScriptResponse = {
          type: TransmissionType.script,
          success: true,
          message: '',
          scriptId: val.scriptId,
          locationId: locationName,
          status: TransmissionStatus.success,
          date: now,
        };

        this.updateClients(update);
      } else {
        const deployDate = await scriptRepo.getLastScriptUploadedDate(val.scriptId, locationId);
        const update: ScriptResponse = {
          type: TransmissionType.script,
          success: true,
          message: '',
          scriptId: val.scriptId,
          locationId: locationName,
          status: TransmissionStatus.failed,
          date: deployDate,
        };

        this.updateClients(update);
      }
    } catch (error) {
      logger.error(`Error handling script deploy response: ${error}`);
    }
  }

  //#region

  // MAC → version for the controllers that reported within the watchdog
  // timeout: the freshness both firmware gates use.
  private currentFirmwareVersions(): Map<string, string> {
    return freshFirmwareVersions(this.controllerFirmwareCache, Date.now(), STATUS_STALE_TIMEOUT_MS);
  }

  // Forget a controller's version when it stops answering (a POLL_NAK, or the
  // serial link lost). A version below the minimum is kept: a missed poll
  // doesn't mean the board is offline, and one command reaching a 1.2.x board
  // can pin its Maestro channels. A newer POLL_ACK replaces it, or it ages
  // out after the watchdog timeout (Jeff, 2026-12-14, T-040 pre-push review).
  private forgetFirmwareUnlessBelowMinimum(address: string): void {
    const cached = this.controllerFirmwareCache.get(address);
    if (
      cached !== undefined &&
      belowMinimumVersion(cached.version, FirmwareConfig.MINIMUM_FIRMWARE_VERSION) === undefined
    ) {
      this.controllerFirmwareCache.delete(address);
    }
  }

  /**
   * The run and command gate (T-040). Firmware 1.2.x (below today's 1.3.0
   * minimum) can't read the 8-field Maestro config it was synced while on
   * 1.3.0, and drives every Maestro channel a command reaches to 500 µs. If
   * any of `locations` has a controller whose fresh version is below the
   * minimum, answers 409 with the refused controllers and returns true; the
   * caller then sends nothing.
   */
  private refuseBelowMinimum(res: any, locations: ControllerLocation[], what: string): boolean {
    const minimum = FirmwareConfig.MINIMUM_FIRMWARE_VERSION;
    const refused = belowMinimumControllers(locations, this.currentFirmwareVersions(), minimum);
    if (refused.length === 0) {
      return false;
    }
    for (const r of refused) {
      logger.info(
        `firmware gate: refusing ${what} for ${r.location} (${r.controllerName}): ` +
          `firmware ${r.firmwareVersion}, minimum ${minimum}`,
      );
    }
    const names = refused
      .map((r) => `${r.location} (${r.controllerName}, ${r.firmwareVersion})`)
      .join(', ');
    const body: FirmwareBelowMinimumResponse = {
      error: 'firmware_below_minimum',
      message: `Controller firmware is below the minimum ${minimum}: ${names}`,
      refused,
    };
    res.status(409);
    res.json(body);
    return true;
  }

  //#region TO SERIAL WORKER

  private async syncControllers(req: any, res: any, next: any) {
    logger.info('syncing controllers');
    this.serialWorker.postMessage({
      type: SerialMessageType.REGISTRATION_SYNC,
      data: null,
    });
    res.status(200);
    res.json({ message: 'success' });
  }

  private async syncControllerConfig(req: any, res: any, next: any) {
    logger.info('syncing controller config');

    const repo = new LocationsRepository(this.db);

    const locations = await repo.loadLocations();

    const toSync = new Array<ControllerLocation>();

    for (let i = 0; i < locations.length; i++) {
      if (!locations[i].controller.address) {
        continue;
      }

      const ctl = await repo.loadLocationConfiguration(locations[i]);

      if (ctl) {
        toSync.push(ctl);
      }
    }

    // Controllers below the minimum, or with no version reported within the
    // watchdog timeout, get nothing: firmware 1.2.x overwrites its SD Maestro
    // config with the 8-field entries and then drops every one on parse (T-014).
    const minimum = FirmwareConfig.MINIMUM_FIRMWARE_VERSION;
    const gated = partitionConfigSync(toSync, this.currentFirmwareVersions(), minimum);
    for (const skip of gated.skipped) {
      logger.info(
        `config sync: skipping ${skip.location} (${skip.controllerName}): ${skip.reason}, ` +
          `firmware ${skip.firmwareVersion ?? 'unknown'}, minimum ${minimum}`,
      );
    }

    if (gated.toSync.length > 0) {
      this.serialWorker.postMessage({
        type: SerialMessageType.DEPLOY_CONFIG,
        data: createConfigSync(gated.toSync),
      });
    }

    res.status(200);
    res.json({ message: 'success', skipped: gated.skipped });
  }

  private async uploadScript(req: any, res: any, next: any) {
    logger.info('uploading script');

    const id = req.query.id;

    const scriptRepo = new ScriptRepository(this.db);
    const locationsRepo = new LocationsRepository(this.db);

    const locations = await locationsRepo.loadLocations();
    if (this.refuseBelowMinimum(res, locations, `upload of script ${id}`)) {
      return;
    }

    const cvtr = new ScriptConverter(scriptRepo);

    const messages = await cvtr.convertScript(id);

    // A script plays whole or not at all (T-026): refuse before anything is
    // posted, so the controllers keep their stored copy. The converter logged
    // each problem's detail.
    const problems = cvtr.uploadProblems();
    if (problems.length > 0) {
      res.status(422);
      res.json({ message: SCRIPT_NOT_CONVERTED_MESSAGE, problems });
      return;
    }

    if (messages.size < 1) {
      logger.warn(`No locations script values returned for ${id}`);
    }

    logger.debug(`scripts: ${JSON.stringify(messages)}`);

    const msg = createScriptUpload(id, messages, locations);

    logger.debug(`msg: ${JSON.stringify(msg)}`);

    this.serialWorker.postMessage({
      type: SerialMessageType.DEPLOY_SCRIPT,
      data: msg,
    });

    // Spans sent as buffers (T-010): the upload still goes out, and Vue warns.
    res.status(200);
    res.json({ message: 'success', skipped: cvtr.skippedSpans() });
  }

  private async runPlaylist(req: any, res: any, next: any) {
    const id = req.query.id;
    logger.info(`running playlist ${id}`);

    const playlistRepo = new PlaylistRepository(this.db);
    const locationsRepo = new LocationsRepository(this.db);
    const scriptRepo = new ScriptRepository(this.db);

    try {
      // Not getPlaylist: see getStoredPlaylist's JSDoc. Play and the remote
      // triggers both come through here.
      const playlist = await playlistRepo.getStoredPlaylist(id);

      if (!playlist) {
        res.status(404);
        res.json({ message: 'Playlist not found' });
        return;
      }

      const locations = await locationsRepo.loadLocations();
      if (this.refuseBelowMinimum(res, locations, `run of playlist ${id}`)) {
        return;
      }
      // Script tracks store duration_ds = 0 (no editor control), so feed the
      // converter the scripts' recorded durations — otherwise the queue treats
      // each script as instantaneous and a following Wait runs concurrently.
      const scriptDurations = await scriptRepo.getScriptDurationsDS();
      const queueItem = await convertPlaylistToQueueItem(
        playlist,
        playlistRepo,
        scriptDurations,
        locations,
      );
      this.animationQueue.addToQueue(queueItem);

      res.status(200);
      res.json({ message: 'success' });
    } catch (error) {
      if (error instanceof PlaylistCycleError) {
        logger.warn(
          `Refusing to run cyclic playlist ${error.playlistId} via track ${error.offendingTrack.id}`,
        );
        res.status(409);
        res.json({
          error: 'playlist_cycle',
          message: error.message,
          offendingTrack: error.offendingTrack,
        });
        return;
      }
      logger.error(`Failed to run playlist ${id}`, error);
      res.status(500);
      res.json({ error: 'Internal Server Error' });
    }
  }

  private async runScript(req: any, res: any, next: any) {
    const id = req.query.id;
    logger.info(`running script ${id}`);

    const scriptRepo = new ScriptRepository(this.db);
    const locationsRepo = new LocationsRepository(this.db);

    const locations = await locationsRepo.loadLocations();
    if (this.refuseBelowMinimum(res, locations, `run of script ${id}`)) {
      return;
    }

    const script = await scriptRepo.getScript(id);

    this.animationQueue.addToQueue(convertScriptToQueueItem(script, locations));

    res.status(200);
    res.json({ message: 'success' });
  }

  private async panicStop(req: any, res: any, next: any) {
    logger.info('panic stop');

    this.animationQueue.panicStop();

    const ctlRepo = new LocationsRepository(this.db);
    const locations = await ctlRepo.loadLocations();
    const msg = createScriptRun('panic', locations);
    msg.type = TransmissionType.panic;

    this.serialWorker.postMessage({
      type: SerialMessageType.PANIC_STOP,
      data: msg,
    });

    res.status(200);
    res.json({ message: 'success' });
  }

  private async remoteControl(req: any, res: any, next: any) {
    const id = req.query.id;

    if (!id) {
      res.status(400);
      res.json({ message: 'Missing id parameter' });
      return;
    }

    if (id.startsWith('p')) {
      await this.runPlaylist(req, res, next);
    } else {
      await this.runScript(req, res, next);
    }
  }

  private dispatchScriptFromQueue(scriptId: string, locations: Array<ControllerLocation>) {
    try {
      if (this.sendSerialUnavailable()) {
        return;
      }

      logger.info(`dispatching script ${scriptId} from animation queue`);

      const msg = createScriptRun(scriptId, locations);

      this.serialWorker.postMessage({
        type: SerialMessageType.RUN_SCRIPT,
        data: msg,
      });
    } catch (error) {
      logger.error(`Error dispatching script from animation queue: ${error}`);
    }
  }

  private async directCommand(req: any, res: any, next: any) {
    logger.info('sending direct command');

    // A direct command reaches one controller: only that one is checked.
    const target = (await new LocationsRepository(this.db).getLocations()).filter(
      (location) => location.id === req.body.locationId,
    );
    if (this.refuseBelowMinimum(res, target, 'direct command')) {
      return;
    }

    const repo = new ControllerRepository(this.db);
    const controller = await repo.getControllerByLocationId(req.body.locationId);

    logger.debug(`controller: ${JSON.stringify(controller)}`);
    logger.debug(`req: ${JSON.stringify(req.body)}`);

    const converter = new ScriptConverter(new ScriptRepository(this.db));
    const cmd = await converter.convertCommand(req.body);

    this.serialWorker.postMessage({
      type: SerialMessageType.RUN_COMMAND,
      data: { controller: controller, command: cmd },
    });

    res.status(200);
    res.json({ message: 'success' });
  }

  private async servoMoveCommand(data: IServoTestData) {
    try {
      if (this.sendSerialUnavailable()) {
        return;
      }

      // Dropped, not answered: T-041 disables servo test in the UI while
      // the controller shows red. The UI allows moves this drops in two
      // windows: a few seconds after a missed poll, while the version is
      // kept, and after a page load until the first status arrives.
      const minimum = FirmwareConfig.MINIMUM_FIRMWARE_VERSION;
      const version = belowMinimumVersion(
        this.currentFirmwareVersions().get(data.controllerAddress),
        minimum,
      );
      if (version !== undefined) {
        logger.debug(
          `firmware gate: dropping servo test for ${data.controllerName}: ` +
            `firmware ${version}, minimum ${minimum}`,
        );
        return;
      }

      // this will hammer logs
      //logger.debug(`sending servo command: ${data.controllerId}:${data.servoId}:${data.value}`);

      const cmd: ServoTest = {
        controllerAddress: data.controllerAddress,
        controllerName: data.controllerName,
        moduleSubType: data.moduleSubType,
        moduleIdx: data.moduleIdx,
        channelNumber: data.channelNumber,
        msValue: data.value,
      };

      this.serialWorker.postMessage({
        type: SerialMessageType.SERVO_TEST,
        data: cmd,
      });
    } catch (error) {
      logger.error(`Error sending servo command: ${error}`);
    }
  }

  private async formatSD(req: any, res: any, next: any) {
    logger.info('formatting SD card');

    const controllers = req.body.controllers;

    this.serialWorker.postMessage({
      type: SerialMessageType.FORMAT_SD,
      data: controllers,
    });

    res.status(200);
    res.json({ message: 'success' });
  }

  //#endregion

  //#region WEBSOCKET

  private updateClients(msg: any): void {
    const str = JSON.stringify(msg);
    for (const [id, client] of this.clients.entries()) {
      try {
        client.send(str);
      } catch (err) {
        logger.error(`websocket send error: ${err}`);
        this.clients.delete(id);
      }
    }
  }

  //#endregion

  // Awaitable shutdown. Closes resources in dependency order — hardware,
  // network, DB. Caller decides whether to process.exit().
  public async shutdown(): Promise<void> {
    logger.info('Shutting down...');

    // Each step gets its own try/catch so a failure in one resource doesn't
    // skip the rest and leave sockets / DB handles dangling.
    const safeClose = async (label: string, fn: () => void | Promise<void>): Promise<void> => {
      try {
        await fn();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(`shutdown ${label} failed: ${msg}`);
      }
    };

    await safeClose('statusSweepTimer.clear', () => {
      if (this.statusSweepTimer) {
        clearInterval(this.statusSweepTimer);
        this.statusSweepTimer = null;
      }
    });

    await safeClose('animationQueue.panicStop', () => this.animationQueue?.panicStop());

    await safeClose('serialPort.close', async () => {
      if (this.serialPort?.isOpen) {
        await new Promise<void>((resolve) => this.serialPort.close(() => resolve()));
      }
    });

    await safeClose('serialWorker.terminate', async () => {
      if (this.serialWorker !== undefined) {
        await this.serialWorker.terminate();
      }
    });

    await safeClose('websocket.close', async () => {
      if (this.websocket !== undefined) {
        const websocket = this.websocket;
        // ws.Server.close() waits for clients to disconnect on their own; an
        // idle client would hang shutdown forever. terminate() each one first.
        for (const client of websocket.clients) {
          client.terminate();
        }
        await new Promise<void>((resolve) => websocket.close(() => resolve()));
        this.websocket = undefined;
      }
    });

    await safeClose('httpServer.close', async () => {
      if (this.httpServer !== undefined) {
        const httpServer = this.httpServer;
        // http.Server.close() blocks on keep-alive sockets draining naturally;
        // closeAllConnections() (Node 18.2+) destroys them so close() resolves
        // promptly. Our WS server is a separate WebSocketServer with its own
        // http.Server, so no upgraded sockets live on this one. The typeof
        // guard is defense in depth — Node is pinned to 20+ in Dockerfile/CI,
        // but a downstream fork on older Node should still gracefully degrade.
        await new Promise<void>((resolve, reject) => {
          httpServer.close((err) => (err ? reject(err) : resolve()));
          if (typeof httpServer.closeAllConnections === 'function') {
            httpServer.closeAllConnections();
          }
        });
        this.httpServer = undefined;
      }
    });

    await safeClose('db.destroy', async () => {
      if (this.db !== undefined) {
        await this.db.destroy();
      }
    });
  }
}

// Auto-bootstrap only when this file is the entry point. When imported (e.g.
// by the test harness), this block must skip so it doesn't collide with the
// caller's own bootstrap() on the same env-var ports.
// `pathToFileURL(path.resolve(...))` handles argv[1] being relative (e.g.
// `./dist/api_server.js`) — `new URL('file://./...')` would parse the `.`
// as a host and never match `import.meta.url`.
const isMainModule = (() => {
  try {
    const argv1 = process.argv[1];
    if (argv1 === undefined) return false;
    return import.meta.url === pathToFileURL(path.resolve(argv1)).href;
  } catch {
    return false;
  }
})();

if (isMainModule) {
  ApiServer.bootstrap()
    .then((server) => {
      const handleSignal = async (signal: NodeJS.Signals): Promise<void> => {
        logger.info(`Received ${signal}; shutting down...`);
        try {
          await server.shutdown();
        } catch (err) {
          logger.error(`Shutdown error: ${(err as Error).message}`);
        }
        process.exit(0);
      };
      process.on('SIGTERM', () => void handleSignal('SIGTERM'));
      process.on('SIGINT', () => void handleSignal('SIGINT'));
    })
    .catch((err) => {
      console.error(err.stack);
      process.exit(1);
    });
}
