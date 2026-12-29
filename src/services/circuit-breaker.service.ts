import 'server-only';
import { getDbProviderHealth, upsertDbProviderHealth } from '@/db/repositories/locks.repo';

interface CircuitMemoryState {
  consecutiveFailures: number;
  openUntilMs: number | null;
  lastStatusCode: number | null;
}

const memoryState = new Map<string, CircuitMemoryState>();
const FAILURE_THRESHOLD = 3;

export async function getCircuitStatus(providerName: string): Promise<{
  isOpen: boolean;
  retryAfterSec: number;
}> {
  const nowMs = Date.now();

  const mem = memoryState.get(providerName);
  if (mem?.openUntilMs && mem.openUntilMs > nowMs) {
    return {
      isOpen: true,
      retryAfterSec: Math.max(1, Math.ceil((mem.openUntilMs - nowMs) / 1000)),
    };
  }

  try {
    const dbRow = await getDbProviderHealth(providerName);
    if (dbRow?.openUntil && dbRow.openUntil.getTime() > nowMs) {
      const openUntilMs = dbRow.openUntil.getTime();
      memoryState.set(providerName, {
        consecutiveFailures: dbRow.consecutiveFailures,
        openUntilMs,
        lastStatusCode: dbRow.lastStatusCode,
      });
      return {
        isOpen: true,
        retryAfterSec: Math.max(1, Math.ceil((openUntilMs - nowMs) / 1000)),
      };
    }
  } catch {
    // Ignore DB failure in circuit read
  }

  return { isOpen: false, retryAfterSec: 0 };
}

export async function recordProviderSuccess(providerName: string): Promise<void> {
  memoryState.set(providerName, {
    consecutiveFailures: 0,
    openUntilMs: null,
    lastStatusCode: 200,
  });

  await upsertDbProviderHealth({
    providerName,
    consecutiveFailures: 0,
    openUntil: null,
    lastStatusCode: 200,
  }).catch(() => {});
}

export async function recordProviderFailure(
  providerName: string,
  statusCode: number | null,
  retryAfterSec?: number,
): Promise<void> {
  const prev = memoryState.get(providerName) ?? {
    consecutiveFailures: 0,
    openUntilMs: null,
    lastStatusCode: null,
  };

  const consecutiveFailures = prev.consecutiveFailures + 1;
  const shouldOpen = statusCode === 429 || consecutiveFailures >= FAILURE_THRESHOLD;
  const openDurationSec = retryAfterSec && retryAfterSec > 0 ? Math.min(retryAfterSec, 300) : 60;
  const openUntil = shouldOpen ? new Date(Date.now() + openDurationSec * 1000) : null;

  memoryState.set(providerName, {
    consecutiveFailures,
    openUntilMs: openUntil ? openUntil.getTime() : null,
    lastStatusCode: statusCode,
  });

  await upsertDbProviderHealth({
    providerName,
    consecutiveFailures,
    openUntil,
    lastStatusCode: statusCode,
  }).catch(() => {});
}

export function resetCircuitBreakerForTests(): void {
  memoryState.clear();
}
