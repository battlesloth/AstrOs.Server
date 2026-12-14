import { Kysely } from 'kysely';
import { Database } from 'src/dal/types.js';
import { ScriptRepository } from 'src/dal/repositories/script_repository.js';
import { logger } from 'src/logger.js';
import { ScriptValidationError } from 'src/models/index.js';
import { Router } from 'express';

const getRoute = '/scripts/';
const putRoute = '/scripts/';
const deleteRoute = '/scripts/';
const copyRoute = '/scripts/copy';
const getAllRoute = '/scripts/all';
const getAllScriptNamesRoute = '/scripts/all-names';

export function registerScriptRoutes(router: Router, authHandler: any, db: Kysely<Database>) {
  router.get(getRoute, authHandler, (req: any, res: any, next: any) =>
    getScript(db, req, res, next),
  );
  router.get(getAllRoute, authHandler, (req: any, res: any, next: any) =>
    getAllScripts(db, req, res, next),
  );
  router.get(getAllScriptNamesRoute, authHandler, (req: any, res: any, next: any) =>
    getAllScriptNames(db, req, res, next),
  );
  router.put(putRoute, authHandler, (req: any, res: any, next: any) =>
    saveScript(db, req, res, next),
  );
  router.delete(deleteRoute, authHandler, (req: any, res: any, next: any) =>
    deleteScript(db, req, res, next),
  );
  router.post(copyRoute, authHandler, (req: any, res: any, next: any) =>
    copyScript(db, req, res, next),
  );
}

async function getAllScripts(db: Kysely<Database>, req: any, res: any, next: any) {
  try {
    const repo = new ScriptRepository(db);

    const scripts = await repo.getScripts();

    res.status(200);
    res.json(scripts);
  } catch (error) {
    logger.error(error);

    res.status(500);
    res.json({
      message: 'Internal server error',
    });
  }
}

async function getAllScriptNames(db: Kysely<Database>, req: any, res: any, next: any) {
  try {
    const repo = new ScriptRepository(db);

    const scripts = await repo.getScripts();
    // needsRepair: the playlist editor marks a Script track whose script needs repair
    const scriptNames = scripts.map((s) => ({
      id: s.id,
      scriptName: s.scriptName,
      description: s.description,
      needsRepair: s.needsRepair,
    }));

    res.status(200);
    res.json(scriptNames);
  } catch (error) {
    logger.error(error);

    res.status(500);
    res.json({
      message: 'Internal server error',
    });
  }
}

async function getScript(db: Kysely<Database>, req: any, res: any, next: any) {
  try {
    const repo = new ScriptRepository(db);

    // Only the scripter calls this route: a channel whose module was deleted
    // comes back as missing, so the repair wizard can open the script.
    const scripts = await repo.getScriptAllowingMissing(req.query.id);

    res.status(200);
    res.json(scripts);
  } catch (error) {
    logger.error(error);

    res.status(500);
    res.json({
      message: 'Internal server error',
    });
  }
}

export async function saveScript(db: Kysely<Database>, req: any, res: any, next: any) {
  try {
    const repo = new ScriptRepository(db);

    if (await repo.upsertScript(req.body)) {
      res.status(200);
      res.json({ message: 'success' });
    } else {
      res.status(500);
      res.json({
        message: 'failed',
      });
    }
  } catch (error) {
    // Only this route maps a refusal to 400; /scripts/copy answers 500 for any
    // failure.
    if (error instanceof ScriptValidationError) {
      // The id as a field, not in the text: converting it can throw, and a
      // throw here rejects the handler, which Express 4 leaves unhandled.
      logger.warn({ scriptId: req.body?.id }, `saveScript: refused script: ${error.message}`);

      res.status(400);
      res.json({ message: error.message });
      return;
    }

    logger.error({ err: error, scriptId: req.body?.id }, 'saveScript: save failed');

    res.status(500);
    res.json({
      message: 'Internal server error',
    });
  }
}

export async function deleteScript(db: Kysely<Database>, req: any, res: any, next: any) {
  try {
    const scriptRepo = new ScriptRepository(db);

    await scriptRepo.deleteScript(req.query.id);

    res.status(200);
    res.json({ message: 'success' });
  } catch (error) {
    logger.error(error);

    res.status(500);
    res.json({
      message: 'Internal server error',
    });
  }
}

export async function copyScript(db: Kysely<Database>, req: any, res: any, next: any) {
  try {
    const repo = new ScriptRepository(db);

    const copy = await repo.copyScript(req.body.id);

    res.status(200);
    res.json(copy);
  } catch (error) {
    // The id travels in the body, so no access-log line carries it. As in
    // saveScript, it is a field, not text: converting it can throw.
    logger.error({ err: error, scriptId: req.body?.id }, 'copyScript: copy failed');

    res.status(500);
    res.json({
      message: 'Internal server error',
    });
  }
}
