import 'server-only';
import { findAccountByLookup } from '@/db/repositories/accounts.repo';
import { findMatchById } from '@/db/repositories/matches.repo';
import {
  buildMcpMatchDetailView,
  type McpMatchDetailOutput,
} from '@/domain/match-detail-view';
import type { MatchDetail, Region } from '@/domain/types';
import { AppError } from '@/lib/errors';
import { extractSafeDbErrorMeta, logEvent } from '@/lib/logger';
import { selectValorantProvider } from '@/providers/factory';
import { ProviderError } from '@/providers/types';
import { getCircuitStatus } from './circuit-breaker.service';
import { mapProviderErrorToAppError } from './player-sync.service';

const MAX_CACHE_ENTRIES = 500;
export const SHORT_CACHE_TTL_MS = 5 * 60 * 1000;

interface CachedMatchDetail {
  detail: MatchDetail;
  expiresAtMs: number | null; // null = permanent (complete match does not change)
}

const matchDetailCache = new Map<string, CachedMatchDetail>();
const inFlightRequests = new Map<string, Promise<MatchDetail>>();

export function isCompleteMatchDetail(detail: MatchDetail): boolean {
  return (
    detail.available &&
    !detail.isIncomplete &&
    detail.players.length > 0 &&
    detail.rounds.length > 0
  );
}

function getCachedMatchDetail(matchId: string): MatchDetail | null {
  const entry = matchDetailCache.get(matchId);
  if (!entry) return null;
  if (entry.expiresAtMs !== null && entry.expiresAtMs <= Date.now()) {
    matchDetailCache.delete(matchId);
    return null;
  }
  return entry.detail;
}

function setCachedMatchDetail(matchId: string, detail: MatchDetail): void {
  if (matchDetailCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = matchDetailCache.keys().next().value;
    if (oldestKey) {
      matchDetailCache.delete(oldestKey);
    }
  }
  matchDetailCache.set(matchId, {
    detail,
    expiresAtMs: isCompleteMatchDetail(detail) ? null : Date.now() + SHORT_CACHE_TTL_MS,
  });
}

function buildUnavailableDetail(matchId: string, region: Region, mapName: string): MatchDetail {
  return {
    matchId,
    region,
    available: false,
    isIncomplete: true,
    mapName,
    roundsPlayed: 0,
    teams: [],
    players: [],
    rounds: [],
  };
}

export async function getMatchDetail(input: {
  region: Region;
  matchId: string;
}): Promise<MatchDetail> {
  const matchId = input.matchId.trim().toLowerCase();

  let knownMatch: { matchId: string; region: Region; mapName: string } | null = null;
  try {
    knownMatch = await findMatchById(matchId);
  } catch (err) {
    logEvent('error', 'match_detail_db_lookup_failed', {
      matchId,
      ...extractSafeDbErrorMeta(err),
    });
    throw new AppError(
      'INTERNAL_ERROR',
      'Não foi possível validar a partida no momento. Tente novamente em instantes.',
      500,
    );
  }

  if (!knownMatch) {
    throw new AppError('MATCH_NOT_FOUND', 'Partida não encontrada.', 404);
  }

  const cached = getCachedMatchDetail(matchId);
  if (cached) {
    return cached;
  }

  const existingInFlight = inFlightRequests.get(matchId);
  if (existingInFlight) {
    return existingInFlight;
  }

  const provider = selectValorantProvider();
  if (!provider.getMatchDetail) {
    throw new AppError(
      'UPSTREAM_UNAVAILABLE',
      'Detalhe de partida não suportado pelo provedor atual.',
      503,
    );
  }

  const fetchPromise = (async () => {
    const circuit = await getCircuitStatus(provider.name);
    if (circuit.isOpen) {
      throw new AppError(
        'RATE_LIMITED',
        'A API do Valorant atingiu o limite temporário de consultas. Tente novamente em instantes.',
        429,
        { retryAfterSec: circuit.retryAfterSec },
      );
    }

    try {
      const detail = await provider.getMatchDetail!({
        region: knownMatch.region ?? input.region,
        matchId: knownMatch.matchId,
      });
      setCachedMatchDetail(matchId, detail);
      return detail;
    } catch (err) {
      if (err instanceof ProviderError && err.code === 'NOT_FOUND') {
        const unavailable = buildUnavailableDetail(
          knownMatch.matchId,
          knownMatch.region ?? input.region,
          knownMatch.mapName,
        );
        setCachedMatchDetail(matchId, unavailable);
        return unavailable;
      }

      // Match-detail failures must NOT open the shared circuit breaker used by profile sync.
      throw mapProviderErrorToAppError(err);
    }
  })();

  inFlightRequests.set(matchId, fetchPromise);
  try {
    return await fetchPromise;
  } finally {
    inFlightRequests.delete(matchId);
  }
}

export async function getMatchDetailForMcp(input: {
  region: Region;
  matchId: string;
  name?: string;
  tag?: string;
  puuid?: string;
  includeRounds?: boolean;
}): Promise<McpMatchDetailOutput> {
  const detail = await getMatchDetail({
    region: input.region,
    matchId: input.matchId,
  });

  let resolvedPuuid = input.puuid?.trim() || undefined;
  const trimmedName = input.name?.trim();
  const trimmedTag = input.tag?.trim();

  if (!resolvedPuuid && trimmedName && trimmedTag) {
    const nameLower = trimmedName.toLowerCase();
    const tagLower = trimmedTag.toLowerCase();
    const matchedDirectly = detail.players.some(
      (p) => p.name.trim().toLowerCase() === nameLower && p.tag.trim().toLowerCase() === tagLower,
    );

    if (!matchedDirectly) {
      // Fallback leve somente no DB local (0 chamadas HenrikDev) para casos de troca de nick.
      const dbAccount = await findAccountByLookup({
        platform: 'pc',
        name: trimmedName,
        tag: trimmedTag,
      }).catch(() => null);
      if (dbAccount?.puuid) {
        resolvedPuuid = dbAccount.puuid;
      }
    }
  }

  const hasTarget = Boolean(resolvedPuuid || (trimmedName && trimmedTag));
  return buildMcpMatchDetailView({
    detail,
    target: hasTarget
      ? {
          puuid: resolvedPuuid,
          name: trimmedName,
          tag: trimmedTag,
          queryLabel:
            trimmedName && trimmedTag ? `${trimmedName}#${trimmedTag}` : resolvedPuuid,
        }
      : null,
    includeRounds: input.includeRounds,
  });
}

export function clearMatchDetailCacheForTests(): void {
  matchDetailCache.clear();
  inFlightRequests.clear();
}
