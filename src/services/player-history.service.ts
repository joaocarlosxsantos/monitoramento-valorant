import 'server-only';
import crypto from 'node:crypto';
import { findAccountByLookup } from '@/db/repositories/accounts.repo';
import { acquireDbSyncLock, releaseDbSyncLock } from '@/db/repositories/locks.repo';
import { upsertMatchesAndStats } from '@/db/repositories/matches.repo';
import type {
  HistoryBackfillMeta,
  Platform,
  PlayerDashboardResponse,
  Region,
} from '@/domain/types';
import { BACKFILL_PAGE_SIZE, MAX_MATCHES_LIMIT } from '@/domain/validators';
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
    const fetched = await provider.getRecentMatches({
      region: dbAccount.region as Region,
      platform: (dbAccount.platform as Platform) || 'pc',
      puuid: dbAccount.puuid,
      mode: 'competitive',
      size: BACKFILL_PAGE_SIZE,
      start: input.start,
    });

    await recordProviderSuccess(provider.name);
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
      fetched.length < BACKFILL_PAGE_SIZE || nextStart >= MAX_MATCHES_LIMIT;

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
