import 'server-only';
import crypto from 'node:crypto';
import { consumeDbRateLimit } from '@/db/repositories/locks.repo';
import { getServerEnv } from '@/lib/env';
import { AppError } from '@/lib/errors';

interface MemoryBucket {
  count: number;
  expiresAtMs: number;
}

const memoryBuckets = new Map<string, MemoryBucket>();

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
