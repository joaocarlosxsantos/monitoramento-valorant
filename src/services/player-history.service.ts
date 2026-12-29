import 'server-only';
import crypto from 'node:crypto';
import { findAccountByLookup } from '@/db/repositories/accounts.repo';
import { acquireDbSyncLock, releaseDbSyncLock } from '@/db/repositories/locks.repo';
import { upsertMatchesAndStats } from '@/db/repositories/matches.repo';
import type {
  AccountProfile,
  HistoryBackfillMeta,
  MatchPlayerRecord,
  Platform,
  PlayerDashboardResponse,
  Region,
} from '@/domain/types';
import { toLocalDateKey } from '@/domain/timezone';
import {
  BACKFILL_PAGE_SIZE,
  MAX_BACKFILL_START,
  MAX_MATCHES_LIMIT,
} from '@/domain/validators';
import { AppError } from '@/lib/errors';
import { extractSafeDbErrorMeta, logEvent } from '@/lib/logger';
import { selectValorantProvider } from '@/providers/factory';
import { ProviderError, type ValorantDataProvider } from '@/providers/types';
import {
  getCircuitStatus,
  recordProviderFailure,
  recordProviderSuccess,
} from './circuit-breaker.service';
import { getPlayerDashboard } from './player-dashboard.service';
import { mapProviderErrorToAppError } from './player-sync.service';

export const BACKFILL_COOLDOWN_SECONDS = 30;
const BACKFILL_LOCK_TTL_SECONDS = 30;

const activeBackfillLocks = new Set<string>();
const backfillCooldownTimestamps = new Map<string, number>();

export interface BackfillPlayerHistoryInput {
  provider?: ValorantDataProvider;
  region: Region;
  name: string;
  tag: string;
  timezone: string;
  start: number;
  limit: number;
}

export type BackfillPlayerHistoryResult =
  | {
      status: 'ok';
      dashboard: PlayerDashboardResponse;
      backfill: HistoryBackfillMeta;
    }
  | {
      status: 'already_running';
    };

function isTransientProviderError(err: unknown): err is ProviderError {
  return (
    err instanceof ProviderError &&
    (err.code === 'RATE_LIMITED' || err.code === 'UPSTREAM_UNAVAILABLE' || err.code === 'TIMEOUT')
  );
}

export function getBackfillCooldownRemaining(puuid: string): number {
  const lastTs = backfillCooldownTimestamps.get(puuid) ?? 0;
  if (lastTs === 0) return 0;
  const elapsedSec = (Date.now() - lastTs) / 1000;
  if (elapsedSec >= BACKFILL_COOLDOWN_SECONDS) return 0;
  return Math.ceil(BACKFILL_COOLDOWN_SECONDS - elapsedSec);
}

export function resetBackfillStateForTests(): void {
  activeBackfillLocks.clear();
  backfillCooldownTimestamps.clear();
}

export async function backfillPlayerHistory(
  input: BackfillPlayerHistoryInput,
): Promise<BackfillPlayerHistoryResult> {
  const provider = input.provider ?? selectValorantProvider();
  const platform: Platform = 'pc';

  const dbAccount = await findAccountByLookup({
    platform,
    name: input.name,
    tag: input.tag,
  }).catch(() => null);

  if (!dbAccount) {
    throw new AppError(
      'PLAYER_NOT_FOUND',
      'Conta não encontrada no banco de dados. Carregue o perfil antes de buscar partidas mais antigas.',
      404,
    );
  }

  const circuit = await getCircuitStatus(provider.name);
  if (circuit.isOpen) {
    throw mapProviderErrorToAppError(
      new ProviderError('RATE_LIMITED', 'Circuit breaker ativo para HenrikDev API.', {
        statusCode: 429,
        retryAfterSec: circuit.retryAfterSec,
      }),
    );
  }

  const remainingCooldown = getBackfillCooldownRemaining(dbAccount.puuid);
  if (remainingCooldown > 0) {
    throw new AppError(
      'RATE_LIMITED',
      `Aguarde ${remainingCooldown}s antes de buscar mais partidas antigas.`,
      429,
      { retryAfterSec: remainingCooldown },
    );
  }

  const lockKey = `backfill:puuid:${dbAccount.puuid}`;
  if (activeBackfillLocks.has(lockKey)) {
    return { status: 'already_running' };
  }

  const ownerToken = crypto.randomUUID();
  const acquiredDb = await acquireDbSyncLock(
    lockKey,
    ownerToken,
    BACKFILL_LOCK_TTL_SECONDS,
  ).catch(() => true);

  if (!acquiredDb) {
    return { status: 'already_running' };
  }

  activeBackfillLocks.add(lockKey);

  try {
    let partialPageError: unknown = null;
    const fetched = await provider.getRecentMatches({
      region: dbAccount.region as Region,
      platform: (dbAccount.platform as Platform) || 'pc',
      puuid: dbAccount.puuid,
      mode: 'competitive',
      size: BACKFILL_PAGE_SIZE,
      start: input.start,
      onPartialPageError: (err) => {
        partialPageError = err;
      },
    });

    if (partialPageError !== null) {
      if (isTransientProviderError(partialPageError)) {
        await recordProviderFailure(
          provider.name,
          partialPageError.statusCode ?? 503,
          partialPageError.retryAfterSec,
        );
      }
    } else {
      await recordProviderSuccess(provider.name);
    }
    backfillCooldownTimestamps.set(dbAccount.puuid, Date.now());

    await upsertMatchesAndStats(fetched).catch((dbErr) => {
      logEvent('warn', 'db_upsert_backfill_matches_failed', {
        count: fetched.length,
        ...extractSafeDbErrorMeta(dbErr),
      });
    });

    const effectiveLimit = Math.min(
      Math.max(input.limit, input.start + fetched.length),
      MAX_MATCHES_LIMIT,
    );

    const { dto } = await getPlayerDashboard({
      region: dbAccount.region as Region,
      name: dbAccount.gameName,
      tag: dbAccount.tagLine,
      timezone: input.timezone,
      queue: 'competitive',
      limit: effectiveLimit,
      allowRevalidate: false,
    });

    const nextStart = input.start + fetched.length;
    const reachedEnd =
      nextStart >= MAX_MATCHES_LIMIT ||
      (partialPageError === null && fetched.length < BACKFILL_PAGE_SIZE);

    return {
      status: 'ok',
      dashboard: dto,
      backfill: {
        fetchedCount: fetched.length,
        start: input.start,
        nextStart,
        reachedEnd,
      },
    };
  } catch (err) {
    backfillCooldownTimestamps.set(dbAccount.puuid, Date.now());
    if (isTransientProviderError(err)) {
      await recordProviderFailure(
        provider.name,
        err.statusCode ?? 503,
        err.retryAfterSec,
      );
    }
    throw mapProviderErrorToAppError(err);
  } finally {
    activeBackfillLocks.delete(lockKey);
    await releaseDbSyncLock(lockKey, ownerToken).catch(() => {});
  }
}

export type BackfillGapIncompleteReason =
  | 'cooldown'
  | 'already_running'
  | 'circuit_open'
  | 'budget_exceeded'
  | 'limit_reached'
  | 'provider_error';

export interface BackfillPlayerHistoryGapInput {
  provider?: ValorantDataProvider;
  account: AccountProfile;
  start: number;
  anchorMatchId: string;
  anchorPlayedAt: Date;
  stopBeforeLocalDate?: string;
  timezone: string;
  maxPages?: number;
  deadlineMs?: number;
}

export type BackfillPlayerHistoryGapResult =
  | {
      status: 'closed';
      matches: MatchPlayerRecord[];
      pagesFetched: number;
    }
  | {
      status: 'incomplete';
      matches: MatchPlayerRecord[];
      pagesFetched: number;
      reason: BackfillGapIncompleteReason;
    };

function batchClosesGap(
  batch: MatchPlayerRecord[],
  input: Pick<
    BackfillPlayerHistoryGapInput,
    'anchorMatchId' | 'anchorPlayedAt' | 'stopBeforeLocalDate' | 'timezone'
  >,
): boolean {
  const anchorMs = input.anchorPlayedAt.getTime();
  for (const m of batch) {
    if (m.matchId === input.anchorMatchId) return true;
    const startedMs = new Date(m.startedAt).getTime();
    if (Number.isFinite(startedMs) && startedMs <= anchorMs) return true;
    if (
      input.stopBeforeLocalDate &&
      toLocalDateKey(m.startedAt, input.timezone) < input.stopBeforeLocalDate
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Completa lacunas entre um lote sincronizado e a última partida já salva,
 * reutilizando o mesmo lock, cooldown, circuit breaker e limites de paginação
 * de `backfillPlayerHistory`, respeitando um orçamento de tempo (`deadlineMs`).
 */
export async function backfillPlayerHistoryGap(
  input: BackfillPlayerHistoryGapInput,
): Promise<BackfillPlayerHistoryGapResult> {
  const provider = input.provider ?? selectValorantProvider();
  const maxPages = Math.max(1, Math.min(input.maxPages ?? 2, 4));

  if (input.deadlineMs !== undefined && Date.now() >= input.deadlineMs) {
    return { status: 'incomplete', matches: [], pagesFetched: 0, reason: 'budget_exceeded' };
  }

  const circuit = await getCircuitStatus(provider.name);
  if (circuit.isOpen) {
    return { status: 'incomplete', matches: [], pagesFetched: 0, reason: 'circuit_open' };
  }

  const remainingCooldown = getBackfillCooldownRemaining(input.account.puuid);
  if (remainingCooldown > 0) {
    return { status: 'incomplete', matches: [], pagesFetched: 0, reason: 'cooldown' };
  }

  const lockKey = `backfill:puuid:${input.account.puuid}`;
  if (activeBackfillLocks.has(lockKey)) {
    return { status: 'incomplete', matches: [], pagesFetched: 0, reason: 'already_running' };
  }

  const ownerToken = crypto.randomUUID();
  const acquiredDb = await acquireDbSyncLock(
    lockKey,
    ownerToken,
    BACKFILL_LOCK_TTL_SECONDS,
  ).catch(() => true);

  if (!acquiredDb) {
    return { status: 'incomplete', matches: [], pagesFetched: 0, reason: 'already_running' };
  }

  activeBackfillLocks.add(lockKey);
  const allFetched: MatchPlayerRecord[] = [];
  let pagesFetched = 0;
  let currentStart = Math.max(0, Math.trunc(input.start));
  let attemptedUpstream = false;

  try {
    for (let page = 0; page < maxPages; page++) {
      if (input.deadlineMs !== undefined && Date.now() >= input.deadlineMs) {
        return {
          status: 'incomplete',
          matches: allFetched,
          pagesFetched,
          reason: 'budget_exceeded',
        };
      }

      if (currentStart > MAX_BACKFILL_START || currentStart >= MAX_MATCHES_LIMIT) {
        return {
          status: 'incomplete',
          matches: allFetched,
          pagesFetched,
          reason: 'limit_reached',
        };
      }

      const loopCircuit = await getCircuitStatus(provider.name);
      if (loopCircuit.isOpen) {
        return {
          status: 'incomplete',
          matches: allFetched,
          pagesFetched,
          reason: 'circuit_open',
        };
      }

      const pageSize = Math.min(BACKFILL_PAGE_SIZE, MAX_MATCHES_LIMIT - currentStart);
      attemptedUpstream = true;
      let partialPageError: unknown = null;
      const fetched = await provider.getRecentMatches({
        region: input.account.region,
        platform: input.account.platform,
        puuid: input.account.puuid,
        mode: 'competitive',
        size: pageSize,
        start: currentStart,
        onPartialPageError: (err) => {
          partialPageError = err;
        },
      });

      pagesFetched += 1;
      if (partialPageError !== null) {
        if (isTransientProviderError(partialPageError)) {
          await recordProviderFailure(
            provider.name,
            partialPageError.statusCode ?? 503,
            partialPageError.retryAfterSec,
          );
        }
      } else {
        await recordProviderSuccess(provider.name);
      }

      if (fetched.length > 0) {
        allFetched.push(...fetched);
        await upsertMatchesAndStats(fetched).catch((dbErr) => {
          logEvent('warn', 'db_upsert_backfill_matches_failed', {
            count: fetched.length,
            source: 'mcp_gap_backfill',
            ...extractSafeDbErrorMeta(dbErr),
          });
        });
      }

      if (batchClosesGap(fetched, input)) {
        return {
          status: 'closed',
          matches: allFetched,
          pagesFetched,
        };
      }

      if (partialPageError !== null) {
        return {
          status: 'incomplete',
          matches: allFetched,
          pagesFetched,
          reason: 'provider_error',
        };
      }

      if (fetched.length < pageSize) {
        return {
          status: 'incomplete',
          matches: allFetched,
          pagesFetched,
          reason: 'limit_reached',
        };
      }

      currentStart += fetched.length;
    }

    return {
      status: 'incomplete',
      matches: allFetched,
      pagesFetched,
      reason: 'limit_reached',
    };
  } catch (err) {
    if (isTransientProviderError(err)) {
      await recordProviderFailure(
        provider.name,
        err.statusCode ?? 503,
        err.retryAfterSec,
      );
    }
    logEvent('warn', 'mcp_gap_backfill_failed', {
      pagesFetched,
      code: err instanceof ProviderError ? err.code : 'UNKNOWN',
    });
    return {
      status: 'incomplete',
      matches: allFetched,
      pagesFetched,
      reason: 'provider_error',
    };
  } finally {
    if (attemptedUpstream) {
      backfillCooldownTimestamps.set(input.account.puuid, Date.now());
    }
    activeBackfillLocks.delete(lockKey);
    await releaseDbSyncLock(lockKey, ownerToken).catch(() => {});
  }
}
