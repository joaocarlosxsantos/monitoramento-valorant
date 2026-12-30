import type { PlayerDashboardResponse, SyncStatus } from '@/domain/types';

export const MANUAL_SYNC_POLL_INTERVAL_MS = 2500;
export const MANUAL_SYNC_POLL_MAX_ATTEMPTS = 6;
export const MANUAL_SYNC_POLL_DELAYS_MS: readonly number[] = Array.from(
  { length: MANUAL_SYNC_POLL_MAX_ATTEMPTS },
  () => MANUAL_SYNC_POLL_INTERVAL_MS,
);

// Delays between checks so probes run at ~3s, ~7s and ~12s after entry=1 returns stale.
export const ENTRY_REVALIDATE_DELAYS_MS: readonly number[] = [3000, 4000, 5000];
export const SYNC_CONFIRM_DELAY_MS = 2000;

export const SYNC_IN_PROGRESS_MESSAGE = 'Sincronização em andamento... aguardando conclusão.';
export const SYNC_SUCCESS_MESSAGE = 'Dados atualizados com sucesso.';
export const SYNC_STILL_RUNNING_MESSAGE =
  'A sincronização ainda está em andamento no servidor. Tente novamente em alguns segundos.';

export function buildPlayerPollUrl(input: {
  region: string;
  name: string;
  tag: string;
  tz: string;
  limit: number;
}): string {
  // Never include entry=1 so polling only reads DB/cache and triggers zero extra HenrikDev calls.
  const params = new URLSearchParams({
    tz: input.tz,
    limit: String(input.limit),
  });
  return `/api/player/${encodeURIComponent(input.region)}/${encodeURIComponent(input.name)}/${encodeURIComponent(input.tag)}?${params.toString()}`;
}

export function hasSyncCompleted(
  previousLastSyncedAt: string | null,
  nextDto: Pick<PlayerDashboardResponse, 'meta'>,
  previousSyncStatus: SyncStatus | null = 'stale',
): boolean {
  const nextSyncedAt = nextDto.meta.lastSyncedAt;

  if (nextSyncedAt !== null && nextSyncedAt !== previousLastSyncedAt) {
    if (previousLastSyncedAt === null) {
      return true;
    }
    const prevMs = Date.parse(previousLastSyncedAt);
    const nextMs = Date.parse(nextSyncedAt);
    if (Number.isFinite(prevMs) && Number.isFinite(nextMs)) {
      if (nextMs > prevMs) return true;
    } else {
      return true;
    }
  }

  if (previousSyncStatus !== 'fresh' && nextDto.meta.syncStatus === 'fresh') {
    return true;
  }

  return false;
}

export type DashboardUpdateSource =
  | 'initial'
  | 'manual-sync'
  | 'poll'
  | 'load-more'
  | 'backfill';

export function shouldApplyDashboardUpdate(input: {
  current: Pick<PlayerDashboardResponse, 'account' | 'meta'> | null;
  incoming: Pick<PlayerDashboardResponse, 'account' | 'meta' | 'matchesPagination'>;
  currentLimit: number;
  source: DashboardUpdateSource;
}): boolean {
  const { current, incoming, currentLimit, source } = input;

  if (source === 'initial' || !current || current.account.puuid !== incoming.account.puuid) {
    return true;
  }

  // Never let a stale polling response shrink the loaded matches window.
  if (source === 'poll' && incoming.matchesPagination.limit < currentLimit) {
    return false;
  }

  // Never let an older snapshot overwrite a newer lastSyncedAt for the same account.
  const currentSyncedAt = current.meta.lastSyncedAt;
  const incomingSyncedAt = incoming.meta.lastSyncedAt;
  if (currentSyncedAt !== null) {
    if (incomingSyncedAt === null) {
      return false;
    }
    const currentMs = Date.parse(currentSyncedAt);
    const incomingMs = Date.parse(incomingSyncedAt);
    if (Number.isFinite(currentMs) && Number.isFinite(incomingMs) && incomingMs < currentMs) {
      return false;
    }
  }

  return true;
}

export async function runSyncConfirmationRead(options: {
  delayMs?: number;
  signal: AbortSignal;
  fetchSnapshot: (signal: AbortSignal) => Promise<PlayerDashboardResponse | null>;
  sleep?: (ms: number, signal: AbortSignal) => Promise<boolean>;
}): Promise<PlayerDashboardResponse | null> {
  const delayMs = options.delayMs ?? SYNC_CONFIRM_DELAY_MS;
  const sleepFn = options.sleep ?? abortableSleep;

  if (options.signal.aborted) {
    return null;
  }

  const waited = await sleepFn(delayMs, options.signal);
  if (!waited || options.signal.aborted) {
    return null;
  }

  try {
    const dto = await options.fetchSnapshot(options.signal);
    if (options.signal.aborted) {
      return null;
    }
    return dto;
  } catch {
    return null;
  }
}

export function abortableSleep(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) {
    return Promise.resolve(false);
  }
  return new Promise<boolean>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export type PollSyncResult =
  | { status: 'updated'; dto: PlayerDashboardResponse; attempts: number }
  | { status: 'timeout'; lastDto: PlayerDashboardResponse | null; attempts: number }
  | { status: 'aborted'; attempts: number };

export async function pollForSyncedDashboard(options: {
  previousLastSyncedAt: string | null;
  previousSyncStatus?: SyncStatus | null;
  delaysMs: readonly number[];
  signal: AbortSignal;
  fetchSnapshot: (signal: AbortSignal) => Promise<PlayerDashboardResponse | null>;
  sleep?: (ms: number, signal: AbortSignal) => Promise<boolean>;
}): Promise<PollSyncResult> {
  const sleepFn = options.sleep ?? abortableSleep;
  const previousSyncStatus = options.previousSyncStatus ?? 'stale';
  let attempts = 0;
  let lastDto: PlayerDashboardResponse | null = null;

  for (const delayMs of options.delaysMs) {
    if (options.signal.aborted) {
      return { status: 'aborted', attempts };
    }

    const waited = await sleepFn(delayMs, options.signal);
    if (!waited || options.signal.aborted) {
      return { status: 'aborted', attempts };
    }

    attempts += 1;
    let dto: PlayerDashboardResponse | null = null;
    try {
      dto = await options.fetchSnapshot(options.signal);
    } catch (err) {
      if (options.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return { status: 'aborted', attempts };
      }
      // Transient poll failure: keep trying remaining attempts.
      continue;
    }

    if (options.signal.aborted) {
      return { status: 'aborted', attempts };
    }

    if (dto) {
      lastDto = dto;
      if (hasSyncCompleted(options.previousLastSyncedAt, dto, previousSyncStatus)) {
        return { status: 'updated', dto, attempts };
      }
    }
  }

  return { status: 'timeout', lastDto, attempts };
}
