import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import { isIP } from 'node:net';
import {
  consumeDbHenrikQuota,
  consumeDbRateLimit,
} from '@/db/repositories/locks.repo';
import { getServerEnv } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { extractSafeDbErrorMeta, logEvent } from '@/lib/logger';

interface MemoryBucket {
  count: number;
  expiresAtMs: number;
}

interface MemorySubBucket {
  count: number;
  windowStartMs: number;
  expiresAtMs: number;
}

export type HenrikQuotaCategory = 'profile' | 'detail' | 'history';

export interface HenrikQuotaContext {
  clientIp?: string;
  category?: HenrikQuotaCategory;
}

const memoryBuckets = new Map<string, MemoryBucket>();
const memoryGlobalQuotaBuckets = new Map<string, MemorySubBucket>();
const henrikQuotaContextStorage = new AsyncLocalStorage<HenrikQuotaContext>();

/**
 * HenrikDev Basic API keys allow 30 req/min (docs.henrikdev.xyz).
 * We enforce a sliding 60s window using 10s sub-windows and sum N + 1 = 7
 * active sub-windows (covering 60-70s, a strict superset of any 60s interval).
 * Capping the sum at 26 guarantees at most 26 real calls in ANY 60s interval
 * (<= 30 with a 4-call safety margin for clock drift).
 */
export const HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE = 26;
/**
 * Secondary routes (match detail & history backfill) stop at 16 req/min globally,
 * reserving 10 calls/min exclusively for profile reads and syncs.
 */
export const HENRIK_GLOBAL_NON_PROFILE_LIMIT_PER_MINUTE = 16;
/**
 * Per-IP cap for profile/sync outbound HenrikDev calls:
 * - Allows 2 cold misses in 1 min (12 calls) and MCP weekly report with gap (9 calls).
 * - Leaves 11 global slots for other IPs even when 1 IP saturates its cap.
 */
export const HENRIK_PER_IP_RATE_LIMIT_PER_MINUTE = 15;
/**
 * Per-IP cap for detail/history outbound calls:
 * - Allows 1 cold miss (6 calls) or stale sync (5 calls) + 4 match details (4 calls) = 9-10 calls.
 * - Reserves 5 calls/min of the IP's own budget for a profile sync even after detail spam.
 */
export const HENRIK_PER_IP_NON_PROFILE_LIMIT_PER_MINUTE = 10;
export const HENRIK_GLOBAL_RATE_LIMIT_WINDOW_SECONDS = 60;
export const HENRIK_QUOTA_SUB_WINDOW_SECONDS = 10;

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

function parseIpv6ToGroups(raw: string): number[] | null {
  let normalized = raw;
  const lastColon = normalized.lastIndexOf(':');
  if (lastColon !== -1 && normalized.slice(lastColon + 1).includes('.')) {
    const ipv4Part = normalized.slice(lastColon + 1);
    if (isIP(ipv4Part) !== 4) return null;
    const octets = ipv4Part.split('.').map((part) => Number.parseInt(part, 10));
    if (octets.length !== 4 || octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return null;
    }
    const hi = ((octets[0]! << 8) | octets[1]!).toString(16);
    const lo = ((octets[2]! << 8) | octets[3]!).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = normalized.split('::');
  if (halves.length > 2) return null;

  const parsePart = (part: string): number[] | null => {
    if (part === '') return [];
    const segments = part.split(':');
    const out: number[] = [];
    for (const seg of segments) {
      if (!/^[0-9a-f]{1,4}$/i.test(seg)) return null;
      out.push(Number.parseInt(seg, 16));
    }
    return out;
  };

  const left = parsePart(halves[0] ?? '');
  if (!left) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parsePart(halves[1] ?? '');
  if (!right) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...Array<number>(missing).fill(0), ...right];
}

/**
 * Normalizes client IPs for rate limiting:
 * - IPv6 addresses are grouped by /64 prefix to prevent prefix rotation bypass.
 * - IPv4-mapped IPv6 addresses (::ffff:a.b.c.d) map to their canonical IPv4.
 */
export function normalizeIpForRateLimit(rawIp: string): string {
  let ip = rawIp.trim();
  if (!ip) return '127.0.0.1';

  if (ip.startsWith('[')) {
    const closeIdx = ip.indexOf(']');
    if (closeIdx > 1) {
      ip = ip.slice(1, closeIdx);
    }
  } else {
    const ipv4PortMatch = /^(\d{1,3}(?:\.\d{1,3}){3}):\d{1,5}$/.exec(ip);
    if (ipv4PortMatch?.[1]) {
      ip = ipv4PortMatch[1];
    }
  }

  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) {
    ip = ip.slice(0, zoneIdx);
  }

  const version = isIP(ip);
  if (version === 4) {
    return ip;
  }

  if (version === 6) {
    const groups = parseIpv6ToGroups(ip.toLowerCase());
    if (!groups) return ip.toLowerCase();

    const isIpv4Mapped =
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0xffff;
    if (isIpv4Mapped) {
      const a = (groups[6]! >> 8) & 0xff;
      const b = groups[6]! & 0xff;
      const c = (groups[7]! >> 8) & 0xff;
      const d = groups[7]! & 0xff;
      return `${a}.${b}.${c}.${d}`;
    }

    const prefix64 = groups
      .slice(0, 4)
      .map((g) => g.toString(16).padStart(4, '0'))
      .join(':');
    return `${prefix64}::/64`;
  }

  return ip.toLowerCase();
}

export function hashIp(ip: string): string {
  const { RATE_LIMIT_SALT } = getServerEnv();
  const normalizedIp = normalizeIpForRateLimit(ip);
  return crypto
    .createHash('sha256')
    .update(`${RATE_LIMIT_SALT}:${normalizedIp}`)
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

function sumMemorySubBuckets(
  keys: string[],
  nowMs: number,
): { total: number; oldestStartMs: number | null } {
  let total = 0;
  let oldestStartMs: number | null = null;
  for (const key of keys) {
    const entry = memoryGlobalQuotaBuckets.get(key);
    if (!entry || entry.expiresAtMs <= nowMs || entry.count <= 0) continue;
    total += entry.count;
    if (oldestStartMs === null || entry.windowStartMs < oldestStartMs) {
      oldestStartMs = entry.windowStartMs;
    }
  }
  return { total, oldestStartMs };
}

function incrementMemorySubBucket(
  key: string,
  windowStartMs: number,
  expiresAtMs: number,
  nowMs: number,
): void {
  const existing = memoryGlobalQuotaBuckets.get(key);
  if (!existing || existing.expiresAtMs <= nowMs) {
    memoryGlobalQuotaBuckets.set(key, { count: 1, windowStartMs, expiresAtMs });
  } else {
    existing.count += 1;
  }

  if (memoryGlobalQuotaBuckets.size > 400) {
    for (const [k, val] of memoryGlobalQuotaBuckets.entries()) {
      if (val.expiresAtMs <= nowMs) memoryGlobalQuotaBuckets.delete(k);
    }
  }
}

function consumeMemoryHenrikQuota(input: {
  globalCurrentKey: string;
  globalActiveKeys: string[];
  globalMax: number;
  ipCurrentKey: string | null;
  ipActiveKeys: string[];
  perIpMax: number;
  windowStartMs: number;
  expiresAtMs: number;
  nowMs: number;
  windowSpanMs: number;
}): { allowed: true } | { allowed: false; retryAfterSec: number; scope: 'ip' | 'global' } {
  if (input.ipCurrentKey) {
    const ipStats = sumMemorySubBuckets(input.ipActiveKeys, input.nowMs);
    if (ipStats.total >= input.perIpMax) {
      const oldestStartMs = ipStats.oldestStartMs ?? input.windowStartMs;
      const retryAfterSec = Math.max(
        1,
        Math.ceil((oldestStartMs + input.windowSpanMs - input.nowMs) / 1000),
      );
      return { allowed: false, retryAfterSec, scope: 'ip' };
    }
  }

  const globalStats = sumMemorySubBuckets(input.globalActiveKeys, input.nowMs);
  if (globalStats.total >= input.globalMax) {
    const oldestStartMs = globalStats.oldestStartMs ?? input.windowStartMs;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldestStartMs + input.windowSpanMs - input.nowMs) / 1000),
    );
    return { allowed: false, retryAfterSec, scope: 'global' };
  }

  // Only increment counters once both per-IP and global checks pass.
  if (input.ipCurrentKey) {
    incrementMemorySubBucket(
      input.ipCurrentKey,
      input.windowStartMs,
      input.expiresAtMs,
      input.nowMs,
    );
  }
  incrementMemorySubBucket(
    input.globalCurrentKey,
    input.windowStartMs,
    input.expiresAtMs,
    input.nowMs,
  );

  return { allowed: true };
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
  const defaultPerIpLimit =
    category === 'profile'
      ? HENRIK_PER_IP_RATE_LIMIT_PER_MINUTE
      : HENRIK_PER_IP_NON_PROFILE_LIMIT_PER_MINUTE;
  const maxRequests = options?.maxRequests ?? defaultGlobalLimit;
  const perIpMaxRequests = options?.perIpMaxRequests ?? defaultPerIpLimit;
  const windowSec = options?.windowSeconds ?? HENRIK_GLOBAL_RATE_LIMIT_WINDOW_SECONDS;
  const subWindowSec =
    windowSec >= HENRIK_QUOTA_SUB_WINDOW_SECONDS &&
    windowSec % HENRIK_QUOTA_SUB_WINDOW_SECONDS === 0
      ? HENRIK_QUOTA_SUB_WINDOW_SECONDS
      : Math.max(1, Math.min(windowSec, HENRIK_QUOTA_SUB_WINDOW_SECONDS));
  const subWindowMs = subWindowSec * 1000;
  // Summing N + 1 sub-windows guarantees a strict superset of any rolling `windowSec` interval.
  const activeSubWindowCount = Math.ceil(windowSec / subWindowSec) + 1;
  const windowSpanMs = activeSubWindowCount * subWindowMs;

  const nowMs = options?.nowMs ?? Date.now();
  const currentSubEpoch = Math.floor(nowMs / subWindowMs);
  const windowStartMs = currentSubEpoch * subWindowMs;
  const expiresAtMs = windowStartMs + windowSpanMs;
  const windowStart = new Date(windowStartMs);
  const expiresAt = new Date(expiresAtMs);

  const globalActiveKeys: string[] = [];
  for (let i = activeSubWindowCount - 1; i >= 0; i--) {
    globalActiveKeys.push(`rl:henrikdev:global:sw:${currentSubEpoch - i}`);
  }
  const globalCurrentKey = globalActiveKeys[globalActiveKeys.length - 1]!;

  let ipCurrentKey: string | null = null;
  const ipActiveKeys: string[] = [];
  if (clientIp) {
    const ipHash = hashIp(clientIp);
    for (let i = activeSubWindowCount - 1; i >= 0; i--) {
      ipActiveKeys.push(`rl:henrikdev:ip:${ipHash}:sw:${currentSubEpoch - i}`);
    }
    ipCurrentKey = ipActiveKeys[ipActiveKeys.length - 1]!;
  }

  try {
    const dbRes = await consumeDbHenrikQuota({
      globalCurrentKey,
      globalActiveKeys,
      globalMax: maxRequests,
      ipCurrentKey,
      ipActiveKeys,
      perIpMax: perIpMaxRequests,
      windowStart,
      expiresAt,
      nowMs,
      windowSpanMs,
    });
    if (dbRes !== null) {
      if (dbRes.allowed) {
        // Mirror accepted calls into local memory so a mid-minute DB outage still enforces caps.
        if (ipCurrentKey) {
          incrementMemorySubBucket(ipCurrentKey, windowStartMs, expiresAtMs, nowMs);
        }
        incrementMemorySubBucket(globalCurrentKey, windowStartMs, expiresAtMs, nowMs);
      }
      return dbRes;
    }
  } catch (err) {
    logEvent('warn', 'henrikdev_global_quota_db_error', {
      bucketKeyPrefix: ipCurrentKey ? 'rl:henrikdev:ip+global' : 'rl:henrikdev:global',
      ...extractSafeDbErrorMeta(err),
    });
  }

  // Fallback to in-memory sliding window when DB is unconfigured or fails.
  return consumeMemoryHenrikQuota({
    globalCurrentKey,
    globalActiveKeys,
    globalMax: maxRequests,
    ipCurrentKey,
    ipActiveKeys,
    perIpMax: perIpMaxRequests,
    windowStartMs,
    expiresAtMs,
    nowMs,
    windowSpanMs,
  });
}

export function resetHenrikGlobalQuotaForTests(): void {
  memoryGlobalQuotaBuckets.clear();
}

export function resetRateLimitBucketsForTests(): void {
  memoryBuckets.clear();
  memoryGlobalQuotaBuckets.clear();
}
