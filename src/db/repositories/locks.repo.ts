import 'server-only';
import { and, eq, lt, sql } from 'drizzle-orm';
import { getDb } from '../index';
import { providerHealthState, rateLimitBuckets, syncLocks, type ProviderHealthRow } from '../schema';

export async function acquireDbSyncLock(
  lockKey: string,
  ownerToken: string,
  ttlSeconds = 30,
): Promise<boolean> {
  const db = getDb();
  if (!db) return true;

  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

  const rows = await db
    .insert(syncLocks)
    .values({
      lockKey,
      ownerToken,
      acquiredAt: now,
      expiresAt,
    })
    .onConflictDoUpdate({
      target: syncLocks.lockKey,
      set: {
        ownerToken,
        acquiredAt: now,
        expiresAt,
      },
      where: lt(syncLocks.expiresAt, now),
    })
    .returning({ ownerToken: syncLocks.ownerToken });

  return rows[0]?.ownerToken === ownerToken;
}

export async function releaseDbSyncLock(lockKey: string, ownerToken: string): Promise<void> {
  const db = getDb();
  if (!db) return;

  await db
    .delete(syncLocks)
    .where(and(eq(syncLocks.lockKey, lockKey), eq(syncLocks.ownerToken, ownerToken)));
}

const HENRIK_QUOTA_ADVISORY_LOCK_KEY = 74839201;

export interface ConsumeDbHenrikQuotaInput {
  globalCurrentKey: string;
  globalActiveKeys: string[];
  globalMax: number;
  ipCurrentKey: string | null;
  ipActiveKeys: string[];
  perIpMax: number;
  windowStart: Date;
  expiresAt: Date;
  nowMs: number;
  windowSpanMs: number;
}

export type ConsumeDbHenrikQuotaResult =
  | { allowed: true }
  | { allowed: false; scope: 'ip' | 'global'; retryAfterSec: number };

export async function consumeDbRateLimit(
  bucketKey: string,
  windowStart: Date,
  expiresAt: Date,
): Promise<number | null> {
  const db = getDb();
  if (!db) return null;

  const upsertQuery = db
    .insert(rateLimitBuckets)
    .values({
      bucketKey,
      windowStart,
      requestCount: 1,
      expiresAt,
    })
    .onConflictDoUpdate({
      target: rateLimitBuckets.bucketKey,
      set: {
        requestCount: sql`${rateLimitBuckets.requestCount} + 1`,
      },
    })
    .returning({ requestCount: rateLimitBuckets.requestCount });

  // Probabilistic cleanup (2%) batched in the same HTTP round-trip
  if (Math.random() < 0.02) {
    const cutoff = new Date(Date.now() - 60 * 60 * 1000);
    const [rows] = await db.batch([
      upsertQuery,
      db.delete(rateLimitBuckets).where(lt(rateLimitBuckets.expiresAt, cutoff)),
    ]);
    return rows[0]?.requestCount ?? 1;
  }

  const rows = await upsertQuery;
  return rows[0]?.requestCount ?? 1;
}

/**
 * Atomically checks and conditionally increments sliding-window quota buckets
 * (per-IP + global) in a single Neon HTTP round-trip (`db.batch` transaction).
 * Refused calls never increment any counter.
 */
export async function consumeDbHenrikQuota(
  input: ConsumeDbHenrikQuotaInput,
): Promise<ConsumeDbHenrikQuotaResult | null> {
  const db = getDb();
  if (!db) return null;

  const windowStartIso = input.windowStart.toISOString();
  const expiresAtIso = input.expiresAt.toISOString();
  const globalKeyList = sql.join(
    input.globalActiveKeys.map((k) => sql`${k}`),
    sql`, `,
  );

  // Transaction-scoped advisory lock serializes concurrent serverless instances;
  // running it as statement 1 inside db.batch guarantees statement 2 acquires a
  // fresh READ COMMITTED snapshot after the prior transaction commits.
  const lockQuery = db.execute(
    sql`SELECT pg_advisory_xact_lock(CAST(${HENRIK_QUOTA_ADVISORY_LOCK_KEY} AS bigint))`,
  );

  const hasIp = Boolean(input.ipCurrentKey && input.ipActiveKeys.length > 0);
  const quotaQuery = hasIp
    ? (() => {
        const ipKeyList = sql.join(
          input.ipActiveKeys.map((k) => sql`${k}`),
          sql`, `,
        );
        return db.execute(sql`
          WITH
            ip_stats AS (
              SELECT
                COALESCE(SUM(request_count), 0)::int AS total,
                MIN(window_start) AS oldest_start
              FROM rate_limit_buckets
              WHERE bucket_key IN (${ipKeyList})
                AND request_count > 0
            ),
            global_stats AS (
              SELECT
                COALESCE(SUM(request_count), 0)::int AS total,
                MIN(window_start) AS oldest_start
              FROM rate_limit_buckets
              WHERE bucket_key IN (${globalKeyList})
                AND request_count > 0
            ),
            decision AS (
              SELECT
                CASE
                  WHEN (SELECT total FROM ip_stats) >= CAST(${input.perIpMax} AS integer) THEN 'ip'
                  WHEN (SELECT total FROM global_stats) >= CAST(${input.globalMax} AS integer) THEN 'global'
                  ELSE 'ok'
                END AS scope,
                (SELECT oldest_start FROM ip_stats) AS ip_oldest_start,
                (SELECT oldest_start FROM global_stats) AS global_oldest_start
            ),
            upsert_buckets AS (
              INSERT INTO rate_limit_buckets (bucket_key, window_start, request_count, expires_at)
              SELECT
                v.bucket_key,
                CAST(${windowStartIso} AS timestamptz),
                1,
                CAST(${expiresAtIso} AS timestamptz)
              FROM (VALUES (CAST(${input.ipCurrentKey!} AS text)), (CAST(${input.globalCurrentKey} AS text))) AS v(bucket_key)
              WHERE (SELECT scope FROM decision) = 'ok'
              ON CONFLICT (bucket_key)
              DO UPDATE SET request_count = rate_limit_buckets.request_count + 1
              RETURNING bucket_key
            )
          SELECT
            decision.scope AS scope,
            (SELECT COUNT(*)::int FROM upsert_buckets) AS updated_count,
            CASE
              WHEN decision.scope = 'ip' THEN decision.ip_oldest_start
              WHEN decision.scope = 'global' THEN decision.global_oldest_start
              ELSE NULL
            END AS oldest_start
          FROM decision
        `);
      })()
    : db.execute(sql`
        WITH
          global_stats AS (
            SELECT
              COALESCE(SUM(request_count), 0)::int AS total,
              MIN(window_start) AS oldest_start
            FROM rate_limit_buckets
            WHERE bucket_key IN (${globalKeyList})
              AND request_count > 0
          ),
          decision AS (
            SELECT
              CASE
                WHEN (SELECT total FROM global_stats) >= CAST(${input.globalMax} AS integer) THEN 'global'
                ELSE 'ok'
              END AS scope,
              (SELECT oldest_start FROM global_stats) AS global_oldest_start
          ),
          upsert_buckets AS (
            INSERT INTO rate_limit_buckets (bucket_key, window_start, request_count, expires_at)
            SELECT
              v.bucket_key,
              CAST(${windowStartIso} AS timestamptz),
              1,
              CAST(${expiresAtIso} AS timestamptz)
            FROM (VALUES (CAST(${input.globalCurrentKey} AS text))) AS v(bucket_key)
            WHERE (SELECT scope FROM decision) = 'ok'
            ON CONFLICT (bucket_key)
            DO UPDATE SET request_count = rate_limit_buckets.request_count + 1
            RETURNING bucket_key
          )
        SELECT
          decision.scope AS scope,
          (SELECT COUNT(*)::int FROM upsert_buckets) AS updated_count,
          CASE
            WHEN decision.scope = 'global' THEN decision.global_oldest_start
            ELSE NULL
          END AS oldest_start
        FROM decision
      `);

  const batchResult =
    Math.random() < 0.02
      ? await db.batch([
          lockQuery,
          quotaQuery,
          db
            .delete(rateLimitBuckets)
            .where(lt(rateLimitBuckets.expiresAt, new Date(input.nowMs - 60 * 60 * 1000))),
        ])
      : await db.batch([lockQuery, quotaQuery]);

  const rawRows = (
    batchResult[1] as { rows?: Array<{ scope?: string; oldest_start?: string | Date | null }> }
  )?.rows;
  const row = rawRows?.[0];
  if (!row || (row.scope !== 'ok' && row.scope !== 'ip' && row.scope !== 'global')) {
    throw new Error('Unexpected empty result from consumeDbHenrikQuota');
  }

  if (row.scope === 'ok') {
    return { allowed: true };
  }

  const parsedOldestMs =
    row.oldest_start instanceof Date
      ? row.oldest_start.getTime()
      : typeof row.oldest_start === 'string'
        ? Date.parse(row.oldest_start)
        : Number.NaN;
  const oldestStartMs = Number.isFinite(parsedOldestMs)
    ? parsedOldestMs
    : input.windowStart.getTime();
  const retryAfterSec = Math.max(
    1,
    Math.ceil((oldestStartMs + input.windowSpanMs - input.nowMs) / 1000),
  );

  return {
    allowed: false,
    scope: row.scope,
    retryAfterSec,
  };
}

export async function getDbProviderHealth(providerName: string): Promise<ProviderHealthRow | null> {
  const db = getDb();
  if (!db) return null;

  const rows = await db
    .select()
    .from(providerHealthState)
    .where(eq(providerHealthState.providerName, providerName))
    .limit(1);

  return rows[0] ?? null;
}

export async function upsertDbProviderHealth(input: {
  providerName: string;
  consecutiveFailures: number;
  openUntil: Date | null;
  lastStatusCode: number | null;
}): Promise<void> {
  const db = getDb();
  if (!db) return;

  const now = new Date();
  await db
    .insert(providerHealthState)
    .values({
      providerName: input.providerName,
      consecutiveFailures: input.consecutiveFailures,
      openUntil: input.openUntil,
      lastStatusCode: input.lastStatusCode,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: providerHealthState.providerName,
      set: {
        consecutiveFailures: input.consecutiveFailures,
        openUntil: input.openUntil,
        lastStatusCode: input.lastStatusCode,
        updatedAt: now,
      },
    });
}
