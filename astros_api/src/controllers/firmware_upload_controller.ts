import { Router, type NextFunction, type RequestHandler, type Response } from 'express';
import { UploadedFile } from 'express-fileupload';
import { promises as fsp } from 'node:fs';
import { join } from 'node:path';
import { v4 as uuid_v4 } from 'uuid';
import { logger } from '../logger.js';
import {
  FirmwareUploadValidationError,
  type FirmwareUploadStore,
} from '../firmware/firmware_upload_store.js';
import type {
  FirmwareUploadErrorResponse,
  FirmwareUploadResponse,
} from '../models/firmware/upload.js';

const route = '/firmware/upload';

export const FIRMWARE_UPLOAD_SIZE_LIMIT_BYTES = 50 * 1024 * 1024;

// express-fileupload's default `responseOnLimit` returns text/plain, which
// the Vue mapper (`mapHttpErrorToFlashEnvelope`) treats as unparseable and
// collapses to `internal_server_error`. Wire this as `limitHandler` so the
// 413 body is structured JSON the mapper recognizes as `payload_too_large`,
// giving the operator the actual reason instead of "check server logs."
//
// Typed as Express's `RequestHandler` so the `res.status().json()` chain
// is type-checked against Express's Response shape; the express-fileupload
// option declares `limitHandler: RequestHandler` and matching here means a
// future signature change on either side surfaces at compile time.
export const firmwareUploadLimitHandler: RequestHandler = (req, res, _next) => {
  // Idempotency guard: express-fileupload invokes `limitHandler` once
  // per oversize file in a multipart payload. The firmware UI only ever
  // posts a single file so this is a hostile-input concern rather than
  // a real operator path, but without the guard a second call hits
  // `res.status(413).json(body)` on an already-sent response and
  // throws "Cannot set headers after they are sent" — surfacing as a
  // 500 on top of the 413 the client already received. The warn log
  // still fires for the first call (admin breadcrumb); subsequent
  // calls return silently.
  if (res.headersSent) return;
  // Log the rejection so an admin chasing "my upload keeps failing"
  // has a server-side breadcrumb. The operator sees the 413 + JSON
  // body on the client; without this log the only evidence on the
  // server is a missing controller invocation, which is harder to
  // grep for than a tagged warn line. Include `content-length` (when
  // the client supplied it) so an admin can confirm the limit is the
  // actual cause rather than misattributed.
  const contentLength = req.headers['content-length'] ?? 'unknown';
  logger.warn(
    `firmware upload rejected as payload_too_large: ip=${req.ip ?? 'unknown'} content-length=${contentLength} limit=${FIRMWARE_UPLOAD_SIZE_LIMIT_BYTES}`,
  );
  const body: FirmwareUploadErrorResponse = {
    error: 'payload_too_large',
    detail: `Firmware upload exceeds the ${Math.round(FIRMWARE_UPLOAD_SIZE_LIMIT_BYTES / (1024 * 1024))} MB limit.`,
  };
  res.status(413).json(body);
};

// Mounted on the firmware upload path BEFORE its fileUpload middleware.
// express-fileupload creates a missing tempFileDir with a synchronous
// mkdirSync inside busboy's 'file' event, where a throw (ENOTDIR, EACCES,
// EROFS, ENOSPC) goes unhandled and exits the process. The mounts run
// before auth, so any multipart POST could do that. Creating the store's
// stagingDir here first means the lib only ever finds it existing; when it
// can't be created, the upload answers the controller's typed
// upload_io_failed instead.
export function ensureFirmwareStagingDir(
  uploadStore: FirmwareUploadStore,
): (req: unknown, res: Response, next: NextFunction) => Promise<void> {
  return async (_req, res, next) => {
    try {
      await fsp.mkdir(uploadStore.stagingDir, { recursive: true });
    } catch (err) {
      logger.error(
        { err, stagingDir: uploadStore.stagingDir },
        'firmware upload: cannot create the staging dir',
      );
      const detail = err instanceof Error ? err.message : String(err);
      const body: FirmwareUploadErrorResponse = { error: 'upload_io_failed', detail };
      res.status(500).json(body);
      return;
    }
    next();
  };
}

// `FirmwareUploadStore.store()`'s public contract:
//   - tempPath is unconditionally consumed (renamed on success, unlinked on
//     any failure including validation throws).
//   - Throws on bad esp_app_desc header, project-name mismatch, unparseable
//     version, hash/persist failures.
//   - Concurrent calls serialize via the store's internal in-flight chain.
//
// This controller is a thin adapter: move the multipart payload to a path
// in the store's `stagingDir`, hand it off, surface the result. The store
// owns cleanup, locking, and atomic-promote semantics — do NOT layer
// additional bookkeeping here.

export function registerFirmwareUploadRoutes(
  router: Router,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  authHandler: any,
  uploadStore: FirmwareUploadStore,
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  router.post(route, authHandler, (req: any, res: any) =>
    handleFirmwareUpload(uploadStore, req, res),
  );
}

export async function handleFirmwareUpload(
  uploadStore: FirmwareUploadStore,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  req: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  res: any,
): Promise<void> {
  if (!req.files || !req.files.file) {
    const body: FirmwareUploadErrorResponse = {
      error: 'invalid_body',
      detail: 'multipart `file` field is required',
    };
    res.status(400).json(body);
    return;
  }

  const file = req.files.file as UploadedFile;
  // Staged in the store's stagingDir, not os.tmpdir(): store() renames the
  // file into the upload slot, and a rename can't cross filesystems (in the
  // container /tmp is the overlay, the store the bind mount: EXDEV).
  // Random suffix in the filename so two concurrent uploads from
  // different operators don't collide on the same staged path. The store's
  // serialization prevents racing the destination slot, but two .mv()s
  // to the same path would clobber each other before store() ever
  // sees them.
  const tempPath = join(uploadStore.stagingDir, `astros-firmware-upload-${uuid_v4()}.bin`);

  try {
    await new Promise<void>((resolve, reject) => {
      file.mv(tempPath, (err) => (err ? reject(err) : resolve()));
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    logger.error(err, 'firmware upload: failed to stage temp file');
    const body: FirmwareUploadErrorResponse = { error: 'upload_io_failed', detail };
    res.status(500).json(body);
    return;
  }

  try {
    const stored = await uploadStore.store(tempPath, file.name);
    // Operator-facing response strips `path` (server-internal location)
    // and keeps only the fields the UI needs to surface "server accepted
    // this binary, here's what it parsed."
    const body: FirmwareUploadResponse = {
      sha256: stored.sha256,
      sizeBytes: stored.sizeBytes,
      meta: stored.meta,
    };
    res.status(200).json(body);
  } catch (err) {
    // Operator-fixable validation → 400; server-side IO → 500. The store
    // has already unlinked tempPath. Routing on `instanceof` (not
    // message text) so a renamed error string can't flip the status.
    const detail = err instanceof Error ? err.message : String(err);
    if (err instanceof FirmwareUploadValidationError) {
      logger.warn(`firmware upload rejected (${err.code}): ${detail}`);
      const body: FirmwareUploadErrorResponse = { error: 'invalid_firmware', detail };
      res.status(400).json(body);
      return;
    }
    logger.error(err, 'firmware upload: store() failed');
    const body: FirmwareUploadErrorResponse = { error: 'upload_persist_failed', detail };
    res.status(500).json(body);
  }
}
