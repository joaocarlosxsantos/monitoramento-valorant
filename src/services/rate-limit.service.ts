import 'server-only';
import crypto from 'node:crypto';
import { consumeDbRateLimit } from '@/db/repositories/locks.repo';
import { getServerEnv } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { extractSafeDbErrorMeta, logEvent } from '@/lib/logger';

interface MemoryBucket {
  count: number;
  expiresAtMs: number;
}

const memoryBuckets = new Map<string, MemoryBucket>();
const memoryGlobalQuotaBuckets = new Map<string, MemoryBucket>();

/**
 * HenrikDev Basic API keys allow 30 req/min (docs.henrikdev.xyz).
 * Keep a 20% safety margin (24 req/min) to absorb fixed-window boundary overlap
 * and concurrent in-flight sync calls without triggering upstream 429s.
 */
export const HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE = 24;
export const HENRIK_GLOBAL_RATE_LIMIT_WINDOW_SECONDS = 60;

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

export async function consumeHenrikGlobalQuota(options?: {
  maxRequests?: number;
  windowSeconds?: number;
  nowMs?: number;
}): Promise<{ allowed: true } | { allowed: false; retryAfterSec: number }> {
  const maxRequests = options?.maxRequests ?? HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE;
  const windowSec = options?.windowSeconds ?? HENRIK_GLOBAL_RATE_LIMIT_WINDOW_SECONDS;
  const nowMs = options?.nowMs ?? Date.now();
  const windowEpoch = Math.floor(nowMs / (windowSec * 1000));
  const windowStart = new Date(windowEpoch * windowSec * 1000);
  const expiresAt = new Date((windowEpoch + 1) * windowSec * 1000);
  const retryAfterSec = Math.max(1, Math.ceil((expiresAt.getTime() - nowMs) / 1000));
  const bucketKey = `rl:henrikdev:global:${windowEpoch}`;

  let currentCount: number | null = null;
  try {
    currentCount = await consumeDbRateLimit(bucketKey, windowStart, expiresAt);
  } catch (err) {
    // Fail-open on DB counter failure: log and continue without blocking.
    logEvent('warn', 'henrikdev_global_quota_db_error', {
      ...extractSafeDbErrorMeta(err),
    });
    return { allowed: true };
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

    if (memoryGlobalQuotaBuckets.size > 100) {
      for (const [key, val] of memoryGlobalQuotaBuckets.entries()) {
        if (val.expiresAtMs <= nowMs) memoryGlobalQuotaBuckets.delete(key);
      }
    }
  }

  if (currentCount > maxRequests) {
    return { allowed: false, retryAfterSec };
  }

  return { allowed: true };
}

export function resetHenrikGlobalQuotaForTests(): void {
  memoryGlobalQuotaBuckets.clear();
}
