import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import { consumeDbRateLimit } from '@/db/repositories/locks.repo';
import { getServerEnv } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { extractSafeDbErrorMeta, logEvent } from '@/lib/logger';

interface MemoryBucket {
  count: number;
  expiresAtMs: number;
}

export type HenrikQuotaCategory = 'profile' | 'detail' | 'history';

export interface HenrikQuotaContext {
  clientIp?: string;
  category?: HenrikQuotaCategory;
}

const memoryBuckets = new Map<string, MemoryBucket>();
const memoryGlobalQuotaBuckets = new Map<string, MemoryBucket>();
const henrikQuotaContextStorage = new AsyncLocalStorage<HenrikQuotaContext>();

/**
 * HenrikDev Basic API keys allow 30 req/min (docs.henrikdev.xyz).
 * Because buckets use a 60s fixed window, two consecutive windows can burst up
 * to 2x the limit across a minute boundary (e.g. :59 + :00). Capping each fixed
 * window at 14 guarantees at most 28 req/min across any boundary (<= 30).
 */
export const HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE = 14;
/**
 * Secondary routes (match detail & history backfill) stop at 8 req/min so at
 * least 6 calls/min remain reserved for profile reads and syncs.
 */
export const HENRIK_GLOBAL_NON_PROFILE_LIMIT_PER_MINUTE = 8;
/**
 * Per-IP cap on outbound HenrikDev calls so a single IP cannot exhaust the
 * shared global quota for other users.
 */
export const HENRIK_PER_IP_RATE_LIMIT_PER_MINUTE = 8;
export const HENRIK_GLOBAL_RATE_LIMIT_WINDOW_SECONDS = 60;

export function runWithHenrikQuotaContext<T>(
  ctx: HenrikQuotaContext,
  fn: () => T,
): T {
  return henrikQuotaContextStorage.run(ctx, fn);
}

export function getHenrikQuotaContext(): HenrikQuotaContext | undefined {
  return henrikQuotaContextStorage.getStore();
}

// Vercel overwrites x-vercel-forwarded-for / x-real-ip. The left side of x-forwarded-for
// is client-controlled, so only the last hop (appended by our proxy) is used.
export function extractClientIp(headers: Headers): string {
  return (
    headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() ||
    headers.get('x-real-ip')?.trim() ||
    headers.get('x-forwarded-for')?.split(',').pop()?.trim() ||
    '127.0.0.1'
  );
}

export function hashIp(ip: string): string {
  const { RATE_LIMIT_SALT } = getServerEnv();
  return crypto
    .createHash('sha256')
    .update(`${RATE_LIMIT_SALT}:${ip}`)
    .digest('hex')
    .slice(0, 32);
}

export async function enforceRateLimit(input: {
  scope:
    | 'player-get'
    | 'player-sync'
    | 'player-cold-miss'
    | 'history-backfill'
    | 'match-detail'
    | 'mcp';
  ip: string;
  maxRequests: number;
  windowSeconds?: number;
}): Promise<void> {
  const windowSec = input.windowSeconds ?? 60;
  const nowMs = Date.now();
  const windowEpoch = Math.floor(nowMs / (windowSec * 1000));
  const windowStart = new Date(windowEpoch * windowSec * 1000);
  const expiresAt = new Date((windowEpoch + 1) * windowSec * 1000);
  const retryAfterSec = Math.max(1, Math.ceil((expiresAt.getTime() - nowMs) / 1000));

  const ipHash = hashIp(input.ip);
  const bucketKey = `rl:${input.scope}:${ipHash}:${windowEpoch}`;

  let currentCount: number | null = null;
  try {
    currentCount = await consumeDbRateLimit(bucketKey, windowStart, expiresAt);
  } catch {
    currentCount = null;
  }

  if (currentCount === null) {
    // Fallback to in-memory limiter when DB is not configured
    const existing = memoryBuckets.get(bucketKey);
    if (!existing || existing.expiresAtMs <= nowMs) {
      memoryBuckets.set(bucketKey, { count: 1, expiresAtMs: expiresAt.getTime() });
      currentCount = 1;
    } else {
      existing.count += 1;
      currentCount = existing.count;
    }

    if (memoryBuckets.size > 500) {
      for (const [key, val] of memoryBuckets.entries()) {
        if (val.expiresAtMs <= nowMs) memoryBuckets.delete(key);
      }
    }
  }

  if (currentCount > input.maxRequests) {
    throw new AppError(
      'RATE_LIMITED',
      `Muitas requisições em sequência. Aguarde ${retryAfterSec}s e tente novamente.`,
      429,
      { retryAfterSec },
    );
  }
}

async function incrementQuotaBucket(
  bucketKey: string,
  windowStart: Date,
  expiresAt: Date,
  nowMs: number,
): Promise<{ ok: true; count: number } | { ok: false }> {
  let currentCount: number | null = null;
  try {
    currentCount = await consumeDbRateLimit(bucketKey, windowStart, expiresAt);
  } catch (err) {
    // Fail-open on DB counter failure: log and continue without blocking.
    logEvent('warn', 'henrikdev_global_quota_db_error', {
      bucketKeyPrefix: bucketKey.split(':').slice(0, 3).join(':'),
      ...extractSafeDbErrorMeta(err),
    });
    return { ok: false };
  }

  if (currentCount === null) {
    // Fallback to in-memory counter when DB is not configured.
    const existing = memoryGlobalQuotaBuckets.get(bucketKey);
    if (!existing || existing.expiresAtMs <= nowMs) {
      memoryGlobalQuotaBuckets.set(bucketKey, { count: 1, expiresAtMs: expiresAt.getTime() });
      currentCount = 1;
    } else {
      existing.count += 1;
      currentCount = existing.count;
    }

    if (memoryGlobalQuotaBuckets.size > 200) {
      for (const [key, val] of memoryGlobalQuotaBuckets.entries()) {
        if (val.expiresAtMs <= nowMs) memoryGlobalQuotaBuckets.delete(key);
      }
    }
  }

  return { ok: true, count: currentCount };
}

export async function consumeHenrikGlobalQuota(options?: {
  maxRequests?: number;
  perIpMaxRequests?: number;
  windowSeconds?: number;
  nowMs?: number;
  clientIp?: string;
  category?: HenrikQuotaCategory;
}): Promise<{ allowed: true } | { allowed: false; retryAfterSec: number; scope: 'ip' | 'global' }> {
  const ctx = henrikQuotaContextStorage.getStore();
  const category = options?.category ?? ctx?.category ?? 'profile';
  const clientIp = options?.clientIp ?? ctx?.clientIp;

  const defaultGlobalLimit =
    category === 'profile'
      ? HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE
      : HENRIK_GLOBAL_NON_PROFILE_LIMIT_PER_MINUTE;
  const maxRequests = options?.maxRequests ?? defaultGlobalLimit;
  const perIpMaxRequests = options?.perIpMaxRequests ?? HENRIK_PER_IP_RATE_LIMIT_PER_MINUTE;
  const windowSec = options?.windowSeconds ?? HENRIK_GLOBAL_RATE_LIMIT_WINDOW_SECONDS;
  const nowMs = options?.nowMs ?? Date.now();
  const windowEpoch = Math.floor(nowMs / (windowSec * 1000));
  const windowStart = new Date(windowEpoch * windowSec * 1000);
  const expiresAt = new Date((windowEpoch + 1) * windowSec * 1000);
  const retryAfterSec = Math.max(1, Math.ceil((expiresAt.getTime() - nowMs) / 1000));

  // 1. Check per-IP outbound quota first so an abusive IP never consumes the shared global bucket.
  if (clientIp) {
    const ipHash = hashIp(clientIp);
    const ipBucketKey = `rl:henrikdev:ip:${ipHash}:${windowEpoch}`;
    const ipRes = await incrementQuotaBucket(ipBucketKey, windowStart, expiresAt, nowMs);
    if (ipRes.ok && ipRes.count > perIpMaxRequests) {
      return { allowed: false, retryAfterSec, scope: 'ip' };
    }
  }

  // 2. Check shared global quota (with reservation for profile/sync over detail/history).
  const globalBucketKey = `rl:henrikdev:global:${windowEpoch}`;
  const globalRes = await incrementQuotaBucket(globalBucketKey, windowStart, expiresAt, nowMs);
  if (!globalRes.ok) {
    return { allowed: true };
  }

  if (globalRes.count > maxRequests) {
    return { allowed: false, retryAfterSec, scope: 'global' };
  }

  return { allowed: true };
}

export function resetHenrikGlobalQuotaForTests(): void {
  memoryGlobalQuotaBuckets.clear();
}

export function resetRateLimitBucketsForTests(): void {
  memoryBuckets.clear();
  memoryGlobalQuotaBuckets.clear();
}
