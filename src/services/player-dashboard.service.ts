import 'server-only';
import { findAccountByLookup } from '@/db/repositories/accounts.repo';
import {
  getCompetitiveMatchesWithPartyData,
  getRecentMatchPlayerStats,
} from '@/db/repositories/matches.repo';
import { getMmrEventsSince, getRecentMmrEvents } from '@/db/repositories/mmr.repo';
import type { AccountRow } from '@/db/schema';
import {
  aggregateByAgent,
  aggregateByMap,
  buildMatchHistoryItems,
  buildRrTimeline,
} from '@/domain/aggregations';
import { computeCombatMetrics, computeStreak, isRemakeMatch } from '@/domain/metrics';
import { aggregatePartyStats } from '@/domain/party-stats';
import { buildRankSummary } from '@/domain/ranks';
import { computeDailyRrTimeline } from '@/domain/rr-timeline';
import { computeTodaySummary } from '@/domain/today-summary';
import type {
  AccountProfile,
  DataSource,
  MatchPlayerRecord,
  MmrEvent,
  MmrSnapshot,
  Platform,
  PlayerDashboardResponse,
  QueueFilter,
  Region,
  SyncStatus,
} from '@/domain/types';
import { normalizeRiotPart } from '@/domain/validators';
import { getServerEnv } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { extractSafeDbErrorMeta, logEvent } from '@/lib/logger';
import { selectValorantProvider } from '@/providers/factory';
import {
  getManualSyncCooldownRemaining,
  getNextManualSyncIso,
  mapProviderErrorToAppError,
  syncPlayerAccount,
} from './player-sync.service';
import { enforceRateLimit } from './rate-limit.service';

const TIMELINE_CUTOFF_MS = 8 * 24 * 60 * 60 * 1000;
const PARTY_STATS_MATCH_LIMIT = 200;

interface MemoryCacheEntry {
  account: AccountProfile;
  mmr: MmrSnapshot;
  mmrEvents: MmrEvent[];
  timelineMmrEvents: MmrEvent[];
  matches: MatchPlayerRecord[];
  syncedAt: Date;
}

function mergeMmrEvents(primary: MmrEvent[], extra?: MmrEvent[]): MmrEvent[] {
  if (!extra || extra.length === 0) return primary;
  const byMatchId = new Map<string, MmrEvent>();
  for (const ev of primary) {
    byMatchId.set(ev.matchId, ev);
  }
  for (const ev of extra) {
    if (!byMatchId.has(ev.matchId)) {
      byMatchId.set(ev.matchId, ev);
    }
  }
  return Array.from(byMatchId.values());
}

const memoryDashboardCache = new Map<string, MemoryCacheEntry>();

// Cold miss = live account with no DB or memory snapshot, so it must hit HenrikDev.
async function enforceColdMissLimit(clientIp: string | undefined): Promise<void> {
  if (!clientIp) return;
  await enforceRateLimit({ scope: 'player-cold-miss', ip: clientIp, maxRequests: 10, windowSeconds: 60 });
}

// No region: Riot ID is unique globally and the requested region may differ from the account's.
function cacheKey(name: string, tag: string): string {
  return `${normalizeRiotPart(name)}:${normalizeRiotPart(tag)}`;
}

function accountRowToProfile(row: AccountRow): AccountProfile {
  return {
    puuid: row.puuid,
    region: row.region as Region,
    platform: (row.platform as Platform) || 'pc',
    gameName: row.gameName,
    tagLine: row.tagLine,
    accountLevel: row.accountLevel,
    cardSmallUrl: row.cardSmallUrl,
    cardWideUrl: row.cardWideUrl,
  };
}

function accountRowToMmr(row: AccountRow): MmrSnapshot {
  return {
    currentTierId: row.currentTierId ?? 0,
    currentTierName: row.currentTierName ?? 'Unranked',
    currentRr: row.currentRr ?? 0,
    currentElo: row.currentElo ?? 0,
    lastRrChange: row.lastRrChange ?? 0,
    peakTierId: row.peakTierId,
    peakTierName: row.peakTierName,
    peakSeasonShort: row.peakSeasonShort,
  };
}

function assembleDashboardDto(input: {
  account: AccountProfile;
  mmr: MmrSnapshot;
  mmrEvents: MmrEvent[];
  timelineMmrEvents?: MmrEvent[];
  matches: MatchPlayerRecord[];
  partyMatches?: MatchPlayerRecord[];
  timezone: string;
  limit: number;
  dataSource: DataSource;
  syncStatus: SyncStatus;
  lastSyncedAt: Date | null;
  lastManualSyncAt: Date | null;
  staleReason: string | null;
  now?: Date;
}): PlayerDashboardResponse {
  const now = input.now ?? new Date();
  const rank = buildRankSummary(input.mmr);
  const mergedMmrEvents = mergeMmrEvents(input.mmrEvents, input.timelineMmrEvents);
  const todaySummary = computeTodaySummary({
    mmrEvents: mergedMmrEvents,
    matches: input.matches,
    currentElo: input.mmr.currentElo,
    timezone: input.timezone,
    now,
  });
  const rrTimeline = computeDailyRrTimeline({
    mmrEvents: mergedMmrEvents,
    todaySummary,
    timezone: input.timezone,
    now,
  });

  // Stored remake flags predate the RR delta; reconcile so overview/agents/maps match "today".
  const rrDeltaByMatchId = new Map(mergedMmrEvents.map((ev) => [ev.matchId, ev.rrDelta]));
  const windowedMatches = input.matches
    .slice(0, input.limit)
    .map((m) => ({ ...m, isRemake: isRemakeMatch(m, rrDeltaByMatchId.get(m.matchId)) }));
  const overviewCombat = computeCombatMetrics(windowedMatches);
  const overviewStreak = computeStreak(windowedMatches);
  const rrHistory = buildRrTimeline(input.mmrEvents, input.matches, input.timezone, now);
  const agents = aggregateByAgent(windowedMatches);
  const maps = aggregateByMap(windowedMatches);
  const partyStats = aggregatePartyStats({
    matches: input.partyMatches ?? input.matches,
    mmrEvents: mergedMmrEvents,
  });
  const recentMatches = buildMatchHistoryItems(windowedMatches, mergedMmrEvents, input.timezone, now);

  return {
    meta: {
      dataSource: input.dataSource,
      syncStatus: input.syncStatus,
      lastSyncedAt: input.lastSyncedAt ? input.lastSyncedAt.toISOString() : null,
      nextManualSyncAt: getNextManualSyncIso(input.account.puuid, input.lastManualSyncAt),
      timezone: input.timezone,
      canonicalRegion: input.account.region,
      staleReason: input.staleReason,
    },
    account: input.account,
    rank,
    todaySummary,
    rrTimeline,
    overview: {
      windowSize: input.limit,
      ...overviewCombat,
      streak: overviewStreak,
    },
    rrHistory,
    agents,
    maps,
    partyStats,
    recentMatches,
  };
}

export interface DashboardResultWithRevalidate {
  dto: PlayerDashboardResponse;
  revalidate?: () => Promise<void>;
}

export async function getPlayerDashboard(input: {
  region: Region;
  name: string;
  tag: string;
  timezone: string;
  queue: QueueFilter;
  limit: number;
  clientIp?: string;
}): Promise<DashboardResultWithRevalidate> {
  const provider = selectValorantProvider();

  const { SYNC_FRESH_TTL_SECONDS } = getServerEnv();
  const platform: Platform = 'pc';

  // 1. Check DB cache first (SWR)
  const dbAccount = await findAccountByLookup({
    platform,
    name: input.name,
    tag: input.tag,
  }).catch(() => null);

  if (dbAccount) {
    const timelineSince = new Date(Date.now() - TIMELINE_CUTOFF_MS);
    const [dbEvents, dbTimelineEvents, dbMatches, dbPartyMatches] = await Promise.all([
      getRecentMmrEvents(dbAccount.puuid, 30).catch(() => []),
      getMmrEventsSince(dbAccount.puuid, timelineSince).catch(() => []),
      getRecentMatchPlayerStats({
        puuid: dbAccount.puuid,
        region: dbAccount.region as Region,
        platform,
        queue: input.queue,
        limit: Math.max(input.limit, 20),
      }).catch((err) => {
        logEvent('warn', 'db_read_recent_matches_failed', {
          source: 'dashboard',
          ...extractSafeDbErrorMeta(err),
        });
        return [];
      }),
      getCompetitiveMatchesWithPartyData({
        puuid: dbAccount.puuid,
        region: dbAccount.region as Region,
        platform,
        limit: PARTY_STATS_MATCH_LIMIT,
      }).catch((err) => {
        logEvent('warn', 'db_read_party_matches_failed', {
          source: 'dashboard',
          ...extractSafeDbErrorMeta(err),
        });
        return [];
      }),
    ]);

    const lastSyncedMs = dbAccount.lastSyncedAt ? dbAccount.lastSyncedAt.getTime() : 0;
    const isFresh = Date.now() - lastSyncedMs < SYNC_FRESH_TTL_SECONDS * 1000;
    const profile = accountRowToProfile(dbAccount);

    const dto = assembleDashboardDto({
      account: profile,
      mmr: accountRowToMmr(dbAccount),
      mmrEvents: dbEvents,
      timelineMmrEvents: dbTimelineEvents,
      matches: dbMatches,
      partyMatches: dbPartyMatches,
      timezone: input.timezone,
      limit: input.limit,
      dataSource: 'db',
      syncStatus: isFresh ? 'fresh' : 'stale',
      lastSyncedAt: dbAccount.lastSyncedAt,
      lastManualSyncAt: dbAccount.lastManualSyncAt,
      staleReason: null,
    });

    if (isFresh) {
      return { dto };
    }

    return {
      dto,
      revalidate: async () => {
        await syncPlayerAccount({
          provider,
          region: profile.region,
          platform,
          name: profile.gameName,
          tag: profile.tagLine,
          knownAccount: profile,
          timezone: input.timezone,
          isManualSync: false,
        }).catch(() => {});
      },
    };
  }

  // 2. Check in-memory cache (protects HenrikDev quota when DB is not configured)
  const memKey = cacheKey(input.name, input.tag);
  const memCached = memoryDashboardCache.get(memKey);
  if (memCached && Date.now() - memCached.syncedAt.getTime() < SYNC_FRESH_TTL_SECONDS * 1000) {
    return {
      dto: assembleDashboardDto({
        account: memCached.account,
        mmr: memCached.mmr,
        mmrEvents: memCached.mmrEvents,
        timelineMmrEvents: memCached.timelineMmrEvents,
        matches: memCached.matches,
        timezone: input.timezone,
        limit: input.limit,
        dataSource: 'db',
        syncStatus: 'fresh',
        lastSyncedAt: memCached.syncedAt,
        lastManualSyncAt: null,
        staleReason: null,
      }),
    };
  }

  // 3. Cold miss: blocking sync with fallback to stale memory cache on upstream failure
  if (!memCached) await enforceColdMissLimit(input.clientIp);

  try {
    const synced = await syncPlayerAccount({
      provider,
      region: input.region,
      platform,
      name: input.name,
      tag: input.tag,
      timezone: input.timezone,
      isManualSync: false,
    });

    if (synced.status === 'already_syncing' && memCached) {
      return {
        dto: assembleDashboardDto({
          account: memCached.account,
          mmr: memCached.mmr,
          mmrEvents: memCached.mmrEvents,
          timelineMmrEvents: memCached.timelineMmrEvents,
          matches: memCached.matches,
          timezone: input.timezone,
          limit: input.limit,
          dataSource: 'db',
          syncStatus: 'syncing',
          lastSyncedAt: memCached.syncedAt,
          lastManualSyncAt: null,
          staleReason: null,
        }),
      };
    }

    if (!synced.account || !synced.mmr) {
      throw new AppError('UPSTREAM_UNAVAILABLE', 'Sincronização em andamento. Tente novamente em 2 segundos.', 503);
    }

    const entry: MemoryCacheEntry = {
      account: synced.account,
      mmr: synced.mmr,
      mmrEvents: synced.mmrEvents ?? [],
      timelineMmrEvents: synced.timelineMmrEvents ?? synced.mmrEvents ?? [],
      matches: synced.matches ?? [],
      syncedAt: synced.syncedAt ?? new Date(),
    };
    memoryDashboardCache.set(memKey, entry);

    return {
      dto: assembleDashboardDto({
        account: entry.account,
        mmr: entry.mmr,
        mmrEvents: entry.mmrEvents,
        timelineMmrEvents: entry.timelineMmrEvents,
        matches: entry.matches,
        timezone: input.timezone,
        limit: input.limit,
        dataSource: 'synced',
        syncStatus: 'fresh',
        lastSyncedAt: entry.syncedAt,
        lastManualSyncAt: null,
        staleReason: null,
      }),
    };
  } catch (err) {
    if (memCached) {
      return {
        dto: assembleDashboardDto({
          account: memCached.account,
          mmr: memCached.mmr,
          mmrEvents: memCached.mmrEvents,
          timelineMmrEvents: memCached.timelineMmrEvents,
          matches: memCached.matches,
          timezone: input.timezone,
          limit: input.limit,
          dataSource: 'cache-fallback',
          syncStatus: 'stale',
          lastSyncedAt: memCached.syncedAt,
          lastManualSyncAt: null,
          staleReason: 'API externa temporariamente limitada. Exibindo últimos dados em cache.',
        }),
      };
    }
    throw mapProviderErrorToAppError(err);
  }
}

export async function forceSyncPlayerDashboard(input: {
  region: Region;
  name: string;
  tag: string;
  timezone: string;
  limit: number;
  clientIp?: string;
}): Promise<{ status: 'ok'; dto: PlayerDashboardResponse } | { status: 'already_syncing' }> {
  const provider = selectValorantProvider();
  const platform: Platform = 'pc';

  const dbAccount = await findAccountByLookup({
    platform,
    name: input.name,
    tag: input.tag,
  }).catch(() => null);

  const cooldownKey = dbAccount
    ? dbAccount.puuid
    : cacheKey(input.name, input.tag);

  const remainingCooldown = getManualSyncCooldownRemaining(
    cooldownKey,
    dbAccount?.lastManualSyncAt ?? null,
  );

  if (remainingCooldown > 0) {
    throw new AppError(
      'SYNC_COOLDOWN',
      `Aguarde ${remainingCooldown}s antes de atualizar esta conta novamente.`,
      429,
      { retryAfterSec: remainingCooldown },
    );
  }

  if (!dbAccount && !memoryDashboardCache.has(cacheKey(input.name, input.tag))) {
    await enforceColdMissLimit(input.clientIp);
  }

  try {
    const synced = await syncPlayerAccount({
      provider,
      region: input.region,
      platform,
      name: input.name,
      tag: input.tag,
      knownAccount: dbAccount ? accountRowToProfile(dbAccount) : null,
      timezone: input.timezone,
      isManualSync: true,
    });

    if (synced.status === 'already_syncing') {
      return { status: 'already_syncing' };
    }

    if (!synced.account || !synced.mmr) {
      throw new AppError('UPSTREAM_UNAVAILABLE', 'Não foi possível sincronizar agora.', 503);
    }

    const syncedAt = synced.syncedAt ?? new Date();
    const timelineMmrEvents = synced.timelineMmrEvents ?? synced.mmrEvents ?? [];
    const syncedMatches = synced.matches ?? [];
    const dbPartyMatches = dbAccount
      ? await getCompetitiveMatchesWithPartyData({
          puuid: synced.account.puuid,
          region: synced.account.region,
          platform,
          limit: PARTY_STATS_MATCH_LIMIT,
        }).catch((err) => {
          logEvent('warn', 'db_read_party_matches_failed', {
            source: 'force_sync',
            ...extractSafeDbErrorMeta(err),
          });
          return [];
        })
      : [];
    const partyMatches = dbPartyMatches.length > 0 ? dbPartyMatches : syncedMatches;

    memoryDashboardCache.set(cacheKey(input.name, input.tag), {
      account: synced.account,
      mmr: synced.mmr,
      mmrEvents: synced.mmrEvents ?? [],
      timelineMmrEvents,
      matches: syncedMatches,
      syncedAt,
    });

    return {
      status: 'ok',
      dto: assembleDashboardDto({
        account: synced.account,
        mmr: synced.mmr,
        mmrEvents: synced.mmrEvents ?? [],
        timelineMmrEvents,
        matches: syncedMatches,
        partyMatches,
        timezone: input.timezone,
        limit: input.limit,
        dataSource: 'synced',
        syncStatus: 'fresh',
        lastSyncedAt: syncedAt,
        lastManualSyncAt: syncedAt,
        staleReason: null,
      }),
    };
  } catch (err) {
    // Graceful fallback to DB cache if available
    if (dbAccount) {
      const timelineSince = new Date(Date.now() - TIMELINE_CUTOFF_MS);
      const [dbEvents, dbTimelineEvents, dbMatches, dbPartyMatches] = await Promise.all([
        getRecentMmrEvents(dbAccount.puuid, 30).catch(() => []),
        getMmrEventsSince(dbAccount.puuid, timelineSince).catch(() => []),
        getRecentMatchPlayerStats({
          puuid: dbAccount.puuid,
          region: dbAccount.region as Region,
          platform,
          queue: 'competitive',
          limit: Math.max(input.limit, 20),
        }).catch((err) => {
          logEvent('warn', 'db_read_recent_matches_failed', {
            source: 'force_sync_fallback',
            ...extractSafeDbErrorMeta(err),
          });
          return [];
        }),
        getCompetitiveMatchesWithPartyData({
          puuid: dbAccount.puuid,
          region: dbAccount.region as Region,
          platform,
          limit: PARTY_STATS_MATCH_LIMIT,
        }).catch((err) => {
          logEvent('warn', 'db_read_party_matches_failed', {
            source: 'force_sync_fallback',
            ...extractSafeDbErrorMeta(err),
          });
          return [];
        }),
      ]);

      return {
        status: 'ok',
        dto: assembleDashboardDto({
          account: accountRowToProfile(dbAccount),
          mmr: accountRowToMmr(dbAccount),
          mmrEvents: dbEvents,
          timelineMmrEvents: dbTimelineEvents,
          matches: dbMatches,
          partyMatches: dbPartyMatches,
          timezone: input.timezone,
          limit: input.limit,
          dataSource: 'cache-fallback',
          syncStatus: 'stale',
          lastSyncedAt: dbAccount.lastSyncedAt,
          lastManualSyncAt: dbAccount.lastManualSyncAt,
          staleReason: 'API externa temporariamente limitada. Mantendo os últimos dados salvos.',
        }),
      };
    }

    const memCached = memoryDashboardCache.get(cacheKey(input.name, input.tag));
    if (memCached) {
      return {
        status: 'ok',
        dto: assembleDashboardDto({
          account: memCached.account,
          mmr: memCached.mmr,
          mmrEvents: memCached.mmrEvents,
          timelineMmrEvents: memCached.timelineMmrEvents,
          matches: memCached.matches,
          timezone: input.timezone,
          limit: input.limit,
          dataSource: 'cache-fallback',
          syncStatus: 'stale',
          lastSyncedAt: memCached.syncedAt,
          lastManualSyncAt: null,
          staleReason: 'API externa temporariamente limitada. Mantendo os últimos dados salvos.',
        }),
      };
    }

    throw mapProviderErrorToAppError(err);
  }
}
