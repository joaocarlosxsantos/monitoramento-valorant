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

export async function consumeDbRateLimit(
  bucketKey: string,
  windowStart: Date,
  expiresAt: Date,
): Promise<number | null> {
  const db = getDb();
  if (!db) return null;

  const rows = await db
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

  // Probabilistic cleanup (2%) of expired buckets
  if (Math.random() < 0.02) {
    const cutoff = new Date(Date.now() - 60 * 60 * 1000);
    await db.delete(rateLimitBuckets).where(lt(rateLimitBuckets.expiresAt, cutoff)).catch(() => {});
  }

  return rows[0]?.requestCount ?? 1;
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
