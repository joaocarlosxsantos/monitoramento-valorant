import 'server-only';
import crypto from 'node:crypto';
import { upsertAccount } from '@/db/repositories/accounts.repo';
import { acquireDbSyncLock, releaseDbSyncLock } from '@/db/repositories/locks.repo';
import { upsertMatchesAndStats } from '@/db/repositories/matches.repo';
import {
  getMmrEventsSince,
  upsertMmrEvents,
} from '@/db/repositories/mmr.repo';
import { upsertDailySnapshot } from '@/db/repositories/snapshots.repo';
import { computeTodaySummary } from '@/domain/today-summary';
import type {
  AccountProfile,
  MatchPlayerRecord,
  MmrEvent,
  MmrSnapshot,
  Platform,
  Region,
} from '@/domain/types';
import { normalizeRiotPart } from '@/domain/validators';
import { getServerEnv } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { extractSafeDbErrorMeta, logEvent } from '@/lib/logger';
import { ProviderError, type ValorantDataProvider } from '@/providers/types';
import {
  getCircuitStatus,
  recordProviderFailure,
  recordProviderSuccess,
} from './circuit-breaker.service';

const activeMemoryLocks = new Set<string>();
const manualSyncTimestamps = new Map<string, number>();

export interface SyncExecutionResult {
  status: 'synced' | 'already_syncing';
  account?: AccountProfile;
  mmr?: MmrSnapshot;
  mmrEvents?: MmrEvent[];
  timelineMmrEvents?: MmrEvent[];
  matches?: MatchPlayerRecord[];
  syncedAt?: Date;
  isPartial?: boolean;
}

export function recordManualSyncTimestamp(
  keys: string | string[],
  at: Date = new Date(),
): void {
  const ts = at.getTime();
  const list = Array.isArray(keys) ? keys : [keys];
  for (const key of list) {
    if (key) manualSyncTimestamps.set(key, ts);
  }
}

export function getManualSyncCooldownRemaining(
  puuidOrKeys: string | string[],
  lastManualSyncAtDb: Date | null,
): number {
  const { SYNC_MANUAL_COOLDOWN_SECONDS } = getServerEnv();
  const nowMs = Date.now();
  const keys = Array.isArray(puuidOrKeys) ? puuidOrKeys : [puuidOrKeys];
  let memTs = 0;
  for (const key of keys) {
    const ts = manualSyncTimestamps.get(key) ?? 0;
    if (ts > memTs) memTs = ts;
  }
  const dbTs = lastManualSyncAtDb ? lastManualSyncAtDb.getTime() : 0;
  const lastTs = Math.max(memTs, dbTs);

  if (lastTs === 0) return 0;
  const elapsedSec = (nowMs - lastTs) / 1000;
  if (elapsedSec >= SYNC_MANUAL_COOLDOWN_SECONDS) return 0;
  return Math.ceil(SYNC_MANUAL_COOLDOWN_SECONDS - elapsedSec);
}

export function getNextManualSyncIso(
  puuidOrKeys: string | string[],
  lastManualSyncAtDb: Date | null,
): string | null {
  const remaining = getManualSyncCooldownRemaining(puuidOrKeys, lastManualSyncAtDb);
  if (remaining <= 0) return null;
  return new Date(Date.now() + remaining * 1000).toISOString();
}

export function resetSyncStateForTests(): void {
  activeMemoryLocks.clear();
  manualSyncTimestamps.clear();
}

function isTransientProviderError(err: unknown): err is ProviderError {
  return (
    err instanceof ProviderError &&
    (err.code === 'RATE_LIMITED' || err.code === 'UPSTREAM_UNAVAILABLE' || err.code === 'TIMEOUT')
  );
}

export async function syncPlayerAccount(input: {
  provider: ValorantDataProvider;
  region: Region;
  platform: Platform;
  name: string;
  tag: string;
  knownAccount?: AccountProfile | null;
  timezone: string;
  isManualSync?: boolean;
}): Promise<SyncExecutionResult> {
  const lockKey = input.knownAccount
    ? `sync:puuid:${input.knownAccount.puuid}`
    : `sync:lookup:${normalizeRiotPart(input.name)}:${normalizeRiotPart(input.tag)}`;

  const circuit = await getCircuitStatus(input.provider.name);
  if (circuit.isOpen) {
    throw new ProviderError(
      'RATE_LIMITED',
      'Circuit breaker ativo para HenrikDev API.',
      { statusCode: 429, retryAfterSec: circuit.retryAfterSec },
    );
  }

  if (activeMemoryLocks.has(lockKey)) {
    return { status: 'already_syncing' };
  }

  const ownerToken = crypto.randomUUID();
  const acquiredDb = await acquireDbSyncLock(lockKey, ownerToken, 30).catch(() => true);

  if (!acquiredDb) {
    return { status: 'already_syncing' };
  }

  activeMemoryLocks.add(lockKey);

  try {
    // 1. Resolve account (skip /v1/account if we already know the PUUID)
    let account: AccountProfile;
    if (input.knownAccount) {
      account = input.knownAccount;
    } else {
      account = await input.provider.getAccountByRiotId({
        name: input.name,
        tag: input.tag,
        region: input.region,
      });
    }

    // 2. Fetch MMR, MMR History, and Matches concurrently
    let matchesPartialError: unknown = null;
    const [mmrRes, historyRes, matchesRes] = await Promise.allSettled([
      input.provider.getCurrentMmr({
        region: account.region,
        platform: account.platform,
        puuid: account.puuid,
      }),
      input.provider.getMmrHistory({
        region: account.region,
        platform: account.platform,
        puuid: account.puuid,
        size: 30,
      }),
      input.provider.getRecentMatches({
        region: account.region,
        platform: account.platform,
        puuid: account.puuid,
        mode: 'competitive',
        size: 20,
        onPartialPageError: (err) => {
          matchesPartialError = err;
        },
      }),
    ]);

    const rejected = [mmrRes, historyRes, matchesRes].filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );

    if (rejected.length === 3) {
      const firstErr = rejected[0]?.reason;
      throw firstErr instanceof Error ? firstErr : new Error('All upstream requests failed');
    }

    // MMR is critical: never replace a real rank with Unranked/0 RR because the call failed.
    // Only NOT_FOUND means "no competitive data for this account".
    if (
      mmrRes.status === 'rejected' &&
      !(mmrRes.reason instanceof ProviderError && mmrRes.reason.code === 'NOT_FOUND')
    ) {
      throw mmrRes.reason;
    }

    // Never persist or serve a brand-new account with 0 matches caused by quota/rate-limit refusal.
    if (
      !input.knownAccount &&
      matchesRes.status === 'rejected' &&
      matchesRes.reason instanceof ProviderError &&
      (matchesRes.reason.code === 'LOCAL_QUOTA_EXCEEDED' ||
        matchesRes.reason.code === 'RATE_LIMITED')
    ) {
      throw matchesRes.reason;
    }

    const mmr: MmrSnapshot =
      mmrRes.status === 'fulfilled'
        ? mmrRes.value
        : {
            currentTierId: 0,
            currentTierName: 'Unranked',
            currentRr: 0,
            currentElo: 0,
            lastRrChange: 0,
            peakTierId: null,
            peakTierName: null,
            peakSeasonShort: null,
          };

    const mmrEvents = historyRes.status === 'fulfilled' ? historyRes.value : [];
    const matches = matchesRes.status === 'fulfilled' ? matchesRes.value : [];
    const syncedAt = new Date();
    const isPartial = rejected.length > 0 || matchesPartialError !== null;

    // A transient failure in history/matches (including a partial 2nd page) must still count
    // against the circuit breaker, while local quota refusals keep the circuit closed.
    const failureReasons = [
      ...rejected.map((r) => r.reason),
      ...(matchesPartialError !== null ? [matchesPartialError] : []),
    ];
    const hadLocalQuotaRefusal = failureReasons.some(
      (reason) => reason instanceof ProviderError && reason.code === 'LOCAL_QUOTA_EXCEEDED',
    );
    const transient = failureReasons.find(isTransientProviderError);
    if (transient) {
      await recordProviderFailure(
        input.provider.name,
        transient.statusCode ?? 503,
        transient.retryAfterSec,
      );
    } else if (!isPartial) {
      await recordProviderSuccess(input.provider.name);
    }

    await upsertAccount({
      account,
      mmr: mmrRes.status === 'fulfilled' ? mmr : null,
      syncedAt,
      isManualSync: input.isManualSync,
      status: isPartial ? 'partial' : 'ok',
      errorCode: null,
    }).catch((err) => {
      logEvent('warn', 'db_upsert_account_failed', { ...extractSafeDbErrorMeta(err) });
    });

    await Promise.all([
      upsertMmrEvents(account.puuid, mmrEvents, input.provider.name).catch(() => {}),
      upsertMatchesAndStats(matches).catch((err) => {
        logEvent('warn', 'db_upsert_matches_failed', {
          count: matches.length,
          ...extractSafeDbErrorMeta(err),
        });
      }),
    ]);

    // Backfill older days from Stored MMR History v2 exactly once per sync (best-effort),
    // always after persisting the current endpoint rows so current data takes precedence.
    const timelineSince = new Date(syncedAt.getTime() - 8 * 24 * 60 * 60 * 1000);
    const dbWindowEvents = await getMmrEventsSince(account.puuid, timelineSince).catch(() => []);
    const mergedTimelineMap = new Map<string, MmrEvent>();
    for (const ev of mmrEvents) {
      mergedTimelineMap.set(ev.matchId, ev);
    }
    for (const ev of dbWindowEvents) {
      if (!mergedTimelineMap.has(ev.matchId)) {
        mergedTimelineMap.set(ev.matchId, ev);
      }
    }

    // Skip best-effort stored-mmr-history when a local quota refusal already happened
    // in this sync to avoid pointless quota checks and DB round-trips.
    if (input.provider.getStoredMmrHistory && !hadLocalQuotaRefusal) {
      try {
        const storedEvents = await input.provider.getStoredMmrHistory({
          region: account.region,
          platform: account.platform,
          puuid: account.puuid,
          size: 100,
          page: 1,
        });
        if (storedEvents.length > 0) {
          await upsertMmrEvents(account.puuid, storedEvents, input.provider.name).catch(() => {});
          for (const ev of storedEvents) {
            if (!mergedTimelineMap.has(ev.matchId)) {
              mergedTimelineMap.set(ev.matchId, ev);
            }
          }
        }
      } catch (err) {
        // Best-effort backfill: never fail the sync or record against the circuit breaker.
        logEvent('warn', 'stored_mmr_history_backfill_failed', {
          code: err instanceof ProviderError ? err.code : 'UNKNOWN',
          statusCode: err instanceof ProviderError ? (err.statusCode ?? null) : null,
        });
      }
    }

    const timelineMmrEvents = Array.from(mergedTimelineMap.values()).sort(
      (a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime(),
    );

    const todaySummary = computeTodaySummary({
      mmrEvents: timelineMmrEvents,
      matches,
      currentElo: mmr.currentElo,
      timezone: input.timezone,
      now: syncedAt,
    });

    const todayMatchIds = new Set(todaySummary.matches.map((m) => m.matchId));
    const todayMatches = matches.filter((m) => todayMatchIds.has(m.matchId));

    // Partial data would overwrite a complete snapshot with lower totals.
    if (!isPartial) {
      await upsertDailySnapshot({
        puuid: account.puuid,
        summary: todaySummary,
        todayMatches,
        tierEndId: mmr.currentTierId,
        rrEnd: mmr.currentRr,
      }).catch(() => {});
    }

    if (input.isManualSync) {
      recordManualSyncTimestamp(
        [
          account.puuid,
          `${normalizeRiotPart(account.gameName)}:${normalizeRiotPart(account.tagLine)}`,
        ],
        syncedAt,
      );
    }

    return {
      status: 'synced',
      account,
      mmr,
      mmrEvents,
      timelineMmrEvents,
      matches,
      syncedAt,
      isPartial,
    };
  } catch (err) {
    if (isTransientProviderError(err)) {
      await recordProviderFailure(input.provider.name, err.statusCode ?? 503, err.retryAfterSec);
    }
    throw err;
  } finally {
    activeMemoryLocks.delete(lockKey);
    await releaseDbSyncLock(lockKey, ownerToken).catch(() => {});
  }
}

export function mapProviderErrorToAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;

  if (err instanceof ProviderError) {
    switch (err.code) {
      case 'NOT_FOUND':
        return new AppError(
          'PLAYER_NOT_FOUND',
          'Conta não encontrada. Verifique o Nome#TAG e a região selecionada.',
          404,
        );
      case 'RATE_LIMITED':
      case 'LOCAL_QUOTA_EXCEEDED':
        return new AppError(
          'RATE_LIMITED',
          'A API do Valorant atingiu o limite temporário de consultas. Tente novamente em instantes.',
          429,
          { retryAfterSec: err.retryAfterSec ?? 60 },
        );
      case 'UNAUTHORIZED':
        return new AppError(
          'UPSTREAM_UNAVAILABLE',
          'Integração externa indisponível no momento (credencial inválida).',
          503,
        );
      case 'TIMEOUT':
      case 'UPSTREAM_UNAVAILABLE':
      case 'INVALID_RESPONSE':
      default:
        return new AppError(
          'UPSTREAM_UNAVAILABLE',
          'A API de dados do Valorant está temporariamente indisponível. Tente novamente em instantes.',
          503,
        );
    }
  }

  return new AppError(
    'INTERNAL_ERROR',
    'Erro interno ao buscar os dados da conta.',
    500,
  );
}
