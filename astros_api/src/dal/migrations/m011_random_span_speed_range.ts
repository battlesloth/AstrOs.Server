import { Kysely, Migration } from 'kysely';
import { Database } from 'src/dal/types.js';
import { logger } from 'src/logger.js';

// Random Maestro spans trade a fixed `speed` for a range: `minSpeed` and
// `maxSpeed`, and lose `acceleration` (always sent as 0 from now on). Each
// saved span gets minSpeed = maxSpeed = its old speed, so it moves as before,
// except that a non-zero acceleration is dropped.
// Spec: .docs/specs/20261209-0745-random-span-speed-range-design.md.
//
// The row filter is frozen here: a Maestro random span is a span row
// (end_time set) of module_sub_type 104. A later change to the enum must not
// change which rows this migration touched.
//
// A row whose data isn't a JSON object is left as it is and named in one
// warning. It must never fail the migration: a failed migration restores the
// backup and leaves the server read-only, retried on every boot (T-016). The
// converter skips such a span at upload with a named reason.
//
// All updates run in one transaction, so a crash leaves every row in the old
// shape or every row in the new one. A row that already has minSpeed is left
// alone, so up is safe to re-run (a fresh install that died between the
// commit and Kysely's migration record runs it again on the new shape).
const MAESTRO_RANDOM_SUB_TYPE = 104;

type SpanData = Record<string, unknown>;

function parseObject(data: string): SpanData | undefined {
  try {
    const parsed: unknown = JSON.parse(data);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as SpanData)
      : undefined;
  } catch {
    return undefined;
  }
}

async function rewriteSpans(
  db: Kysely<Database>,
  rewrite: (span: SpanData) => SpanData | undefined,
): Promise<string[]> {
  const unreadable: string[] = [];
  await db.transaction().execute(async (trx) => {
    const rows = await trx
      .selectFrom('script_events')
      .select(['id', 'data'])
      .where('end_time', 'is not', null)
      .where('module_sub_type', '=', MAESTRO_RANDOM_SUB_TYPE)
      .execute();
    for (const row of rows) {
      const span = parseObject(row.data);
      if (span === undefined) {
        unreadable.push(row.id);
        continue;
      }
      const next = rewrite(span);
      if (next !== undefined) {
        await trx
          .updateTable('script_events')
          .set({ data: JSON.stringify(next) })
          .where('id', '=', row.id)
          .execute();
      }
    }
  });
  return unreadable;
}

export const migration_m011: Migration = {
  up: async (db: Kysely<Database>): Promise<void> => {
    const unreadable = await rewriteSpans(db, (span) => {
      if ('minSpeed' in span) {
        return undefined;
      }
      const fixed = span.speed ?? 0;
      const next: SpanData = { ...span, minSpeed: fixed, maxSpeed: fixed };
      delete next.speed;
      delete next.acceleration;
      return next;
    });
    if (unreadable.length > 0) {
      logger.warn(
        `m011_random_span_speed_range: left ${unreadable.length} random span row(s) unchanged because their data isn't a JSON object: ${unreadable.join(', ')}`,
      );
    }
  },
  // down restores the old shape; tests use it, and production never migrates
  // down.
  down: async (db: Kysely<Database>): Promise<void> => {
    await rewriteSpans(db, (span) => {
      if (!('minSpeed' in span)) {
        return undefined;
      }
      const next: SpanData = { ...span, speed: span.minSpeed, acceleration: 0 };
      delete next.minSpeed;
      delete next.maxSpeed;
      return next;
    });
  },
};
