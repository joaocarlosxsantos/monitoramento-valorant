import 'server-only';
import { findAccountByLookup } from '@/db/repositories/accounts.repo';
import { getRecentMatchPlayerStats } from '@/db/repositories/matches.repo';
import { getRecentMmrEvents } from '@/db/repositories/mmr.repo';
import type { AccountRow } from '@/db/schema';
import {
  aggregateByAgent,
  aggregateByMap,
  buildMatchHistoryItems,
  buildRrTimeline,
} from '@/domain/aggregations';
import { computeCombatMetrics, computeStreak, isRemakeMatch } from '@/domain/metrics';
import { buildRankSummary } from '@/domain/ranks';
import { computeTodaySummary } from '@/domain/today-summary';
import type {
  AccountProfile,
  DashboardMeta,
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
import { selectValorantProvider } from '@/providers/factory';
import {
  getManualSyncCooldownRemaining,
  getNextManualSyncIso,
  mapProviderErrorToAppError,
  syncPlayerAccount,
} from './player-sync.service';
import { enforceRateLimit } from './rate-limit.service';

interface MemoryCacheEntry {
  account: AccountProfile;
  mmr: MmrSnapshot;
  mmrEvents: MmrEvent[];
  matches: MatchPlayerRecord[];
  syncedAt: Date;
}

const memoryDashboardCache = new Map<string, MemoryCacheEntry>();

// Cold miss = live account with no DB or memory snapshot, so it must hit HenrikDev.
async function enforceColdMissLimit(clientIp: string | undefined): Promise<void> {
  if (!clientIp) return;
  await enforceRateLimit({ scope: 'player-cold-miss', ip: clientIp, maxRequests: 10, windowSeconds: 60 });
}

function cacheKey(region: Region, name: string, tag: string): string {
  return `${region}:${normalizeRiotPart(name)}:${normalizeRiotPart(tag)}`;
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
  matches: MatchPlayerRecord[];
  timezone: string;
  limit: number;
  dataSource: DataSource;
  syncStatus: SyncStatus;
  lastSyncedAt: Date | null;
  lastManualSyncAt: Date | null;
  staleReason: string | null;
  isDemoData: boolean;
  demoReason: DashboardMeta['demoReason'];
  now?: Date;
}): PlayerDashboardResponse {
  const now = input.now ?? new Date();
  const rank = buildRankSummary(input.mmr);
  const todaySummary = computeTodaySummary({
    mmrEvents: input.mmrEvents,
    matches: input.matches,
    currentElo: input.mmr.currentElo,
    timezone: input.timezone,
    now,
  });

  // Stored remake flags predate the RR delta; reconcile so overview/agents/maps match "today".
  const rrDeltaByMatchId = new Map(input.mmrEvents.map((ev) => [ev.matchId, ev.rrDelta]));
  const windowedMatches = input.matches
    .slice(0, input.limit)
    .map((m) => ({ ...m, isRemake: isRemakeMatch(m, rrDeltaByMatchId.get(m.matchId)) }));
  const overviewCombat = computeCombatMetrics(windowedMatches);
  const overviewStreak = computeStreak(windowedMatches);
  const rrHistory = buildRrTimeline(input.mmrEvents, input.matches, input.timezone, now);
  const agents = aggregateByAgent(windowedMatches);
  const maps = aggregateByMap(windowedMatches);
  const recentMatches = buildMatchHistoryItems(windowedMatches, input.mmrEvents, input.timezone, now);

  const cooldownKey = input.isDemoData
    ? cacheKey(input.account.region, input.account.gameName, input.account.tagLine)
    : input.account.puuid;

  return {
    meta: {
      dataSource: input.dataSource,
      syncStatus: input.syncStatus,
      lastSyncedAt: input.lastSyncedAt ? input.lastSyncedAt.toISOString() : null,
      nextManualSyncAt: getNextManualSyncIso(cooldownKey, input.lastManualSyncAt),
      timezone: input.timezone,
      canonicalRegion: input.account.region,
      staleReason: input.staleReason,
      isDemoData: input.isDemoData,
      demoReason: input.demoReason,
    },
    account: input.account,
    rank,
    todaySummary,
    overview: {
      windowSize: input.limit,
      ...overviewCombat,
      streak: overviewStreak,
    },
    rrHistory,
    agents,
    maps,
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
  const selection = selectValorantProvider({
    region: input.region,
    name: input.name,
    tag: input.tag,
  });

  const { SYNC_FRESH_TTL_SECONDS } = getServerEnv();
  const platform: Platform = 'pc';

  // 1. Demo / Mock mode: fast deterministic response without DB dependency
  if (selection.isDemoData) {
    try {
      const synced = await syncPlayerAccount({
        provider: selection.provider,
        region: input.region,
        platform,
        name: input.name,
        tag: input.tag,
        timezone: input.timezone,
        isDemoData: true,
        demoReason: selection.demoReason,
      });

      if (!synced.account || !synced.mmr) {
        throw new AppError('INTERNAL_ERROR', 'Falha ao montar dados demo.', 500);
      }

      return {
        dto: assembleDashboardDto({
          account: synced.account,
          mmr: synced.mmr,
          mmrEvents: synced.mmrEvents ?? [],
          matches: synced.matches ?? [],
          timezone: input.timezone,
          limit: input.limit,
          dataSource: 'mock',
          syncStatus: 'fresh',
          lastSyncedAt: synced.syncedAt ?? new Date(),
          lastManualSyncAt: null,
          staleReason: null,
          isDemoData: true,
          demoReason: selection.demoReason,
        }),
      };
    } catch (err) {
      throw mapProviderErrorToAppError(err);
    }
  }

  // 2. Live mode: check DB cache first (SWR)
  const dbAccount = await findAccountByLookup({
    region: input.region,
    platform,
    name: input.name,
    tag: input.tag,
  }).catch(() => null);

  if (dbAccount) {
    const [dbEvents, dbMatches] = await Promise.all([
      getRecentMmrEvents(dbAccount.puuid, 30).catch(() => []),
      getRecentMatchPlayerStats({
        puuid: dbAccount.puuid,
        region: dbAccount.region as Region,
        platform,
        queue: input.queue,
        limit: Math.max(input.limit, 20),
      }).catch(() => []),
    ]);

    const lastSyncedMs = dbAccount.lastSyncedAt ? dbAccount.lastSyncedAt.getTime() : 0;
    const isFresh = Date.now() - lastSyncedMs < SYNC_FRESH_TTL_SECONDS * 1000;
    const profile = accountRowToProfile(dbAccount);

    const dto = assembleDashboardDto({
      account: profile,
      mmr: accountRowToMmr(dbAccount),
      mmrEvents: dbEvents,
      matches: dbMatches,
      timezone: input.timezone,
      limit: input.limit,
      dataSource: 'db',
      syncStatus: isFresh ? 'fresh' : 'stale',
      lastSyncedAt: dbAccount.lastSyncedAt,
      lastManualSyncAt: dbAccount.lastManualSyncAt,
      staleReason: null,
      isDemoData: false,
      demoReason: null,
    });

    if (isFresh) {
      return { dto };
    }

    return {
      dto,
      revalidate: async () => {
        await syncPlayerAccount({
          provider: selection.provider,
          region: profile.region,
          platform,
          name: profile.gameName,
          tag: profile.tagLine,
          knownAccount: profile,
          timezone: input.timezone,
          isManualSync: false,
          isDemoData: false,
          demoReason: null,
        }).catch(() => {});
      },
    };
  }

  // 3. Check in-memory cache (protects HenrikDev quota when DB is not configured)
  const memKey = cacheKey(input.region, input.name, input.tag);
  const memCached = memoryDashboardCache.get(memKey);
  if (memCached && Date.now() - memCached.syncedAt.getTime() < SYNC_FRESH_TTL_SECONDS * 1000) {
    return {
      dto: assembleDashboardDto({
        account: memCached.account,
        mmr: memCached.mmr,
        mmrEvents: memCached.mmrEvents,
        matches: memCached.matches,
        timezone: input.timezone,
        limit: input.limit,
        dataSource: 'db',
        syncStatus: 'fresh',
        lastSyncedAt: memCached.syncedAt,
        lastManualSyncAt: null,
        staleReason: null,
        isDemoData: false,
        demoReason: null,
      }),
    };
  }

  // 4. Cold miss: blocking sync with fallback to stale memory cache on upstream failure
  if (!memCached) await enforceColdMissLimit(input.clientIp);

  try {
    const synced = await syncPlayerAccount({
      provider: selection.provider,
      region: input.region,
      platform,
      name: input.name,
      tag: input.tag,
      timezone: input.timezone,
      isManualSync: false,
      isDemoData: false,
      demoReason: null,
    });

    if (synced.status === 'already_syncing' && memCached) {
      return {
        dto: assembleDashboardDto({
          account: memCached.account,
          mmr: memCached.mmr,
          mmrEvents: memCached.mmrEvents,
          matches: memCached.matches,
          timezone: input.timezone,
          limit: input.limit,
          dataSource: 'db',
          syncStatus: 'syncing',
          lastSyncedAt: memCached.syncedAt,
          lastManualSyncAt: null,
          staleReason: null,
          isDemoData: false,
          demoReason: null,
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
      matches: synced.matches ?? [],
      syncedAt: synced.syncedAt ?? new Date(),
    };
    memoryDashboardCache.set(memKey, entry);

    return {
      dto: assembleDashboardDto({
        account: entry.account,
        mmr: entry.mmr,
        mmrEvents: entry.mmrEvents,
        matches: entry.matches,
        timezone: input.timezone,
        limit: input.limit,
        dataSource: 'synced',
        syncStatus: 'fresh',
        lastSyncedAt: entry.syncedAt,
        lastManualSyncAt: null,
        staleReason: null,
        isDemoData: false,
        demoReason: null,
      }),
    };
  } catch (err) {
    if (memCached) {
      return {
        dto: assembleDashboardDto({
          account: memCached.account,
          mmr: memCached.mmr,
          mmrEvents: memCached.mmrEvents,
          matches: memCached.matches,
          timezone: input.timezone,
          limit: input.limit,
          dataSource: 'cache-fallback',
          syncStatus: 'stale',
          lastSyncedAt: memCached.syncedAt,
          lastManualSyncAt: null,
          staleReason: 'API externa temporariamente limitada. Exibindo últimos dados em cache.',
          isDemoData: false,
          demoReason: null,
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
  const selection = selectValorantProvider({
    region: input.region,
    name: input.name,
    tag: input.tag,
  });
  const platform: Platform = 'pc';

  const dbAccount = selection.isDemoData
    ? null
    : await findAccountByLookup({
        region: input.region,
        platform,
        name: input.name,
        tag: input.tag,
      }).catch(() => null);

  const cooldownKey = dbAccount
    ? dbAccount.puuid
    : cacheKey(input.region, input.name, input.tag);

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

  if (!selection.isDemoData && !dbAccount && !memoryDashboardCache.has(cacheKey(input.region, input.name, input.tag))) {
    await enforceColdMissLimit(input.clientIp);
  }

  try {
    const synced = await syncPlayerAccount({
      provider: selection.provider,
      region: input.region,
      platform,
      name: input.name,
      tag: input.tag,
      knownAccount: dbAccount ? accountRowToProfile(dbAccount) : null,
      timezone: input.timezone,
      isManualSync: true,
      isDemoData: selection.isDemoData,
      demoReason: selection.demoReason,
    });

    if (synced.status === 'already_syncing') {
      return { status: 'already_syncing' };
    }

    if (!synced.account || !synced.mmr) {
      throw new AppError('UPSTREAM_UNAVAILABLE', 'Não foi possível sincronizar agora.', 503);
    }

    const syncedAt = synced.syncedAt ?? new Date();
    if (!selection.isDemoData) {
      memoryDashboardCache.set(cacheKey(input.region, input.name, input.tag), {
        account: synced.account,
        mmr: synced.mmr,
        mmrEvents: synced.mmrEvents ?? [],
        matches: synced.matches ?? [],
        syncedAt,
      });
    }

    return {
      status: 'ok',
      dto: assembleDashboardDto({
        account: synced.account,
        mmr: synced.mmr,
        mmrEvents: synced.mmrEvents ?? [],
        matches: synced.matches ?? [],
        timezone: input.timezone,
        limit: input.limit,
        dataSource: selection.isDemoData ? 'mock' : 'synced',
        syncStatus: 'fresh',
        lastSyncedAt: syncedAt,
        lastManualSyncAt: syncedAt,
        staleReason: null,
        isDemoData: selection.isDemoData,
        demoReason: selection.demoReason,
      }),
    };
  } catch (err) {
    // Graceful fallback to DB cache if available
    if (dbAccount) {
      const [dbEvents, dbMatches] = await Promise.all([
        getRecentMmrEvents(dbAccount.puuid, 30).catch(() => []),
        getRecentMatchPlayerStats({
          puuid: dbAccount.puuid,
          region: dbAccount.region as Region,
          platform,
          queue: 'competitive',
          limit: Math.max(input.limit, 20),
        }).catch(() => []),
      ]);

      return {
        status: 'ok',
        dto: assembleDashboardDto({
          account: accountRowToProfile(dbAccount),
          mmr: accountRowToMmr(dbAccount),
          mmrEvents: dbEvents,
          matches: dbMatches,
          timezone: input.timezone,
          limit: input.limit,
          dataSource: 'cache-fallback',
          syncStatus: 'stale',
          lastSyncedAt: dbAccount.lastSyncedAt,
          lastManualSyncAt: dbAccount.lastManualSyncAt,
          staleReason: 'API externa temporariamente limitada. Mantendo os últimos dados salvos.',
          isDemoData: false,
          demoReason: null,
        }),
      };
    }

    const memCached = memoryDashboardCache.get(cacheKey(input.region, input.name, input.tag));
    if (memCached) {
      return {
        status: 'ok',
        dto: assembleDashboardDto({
          account: memCached.account,
          mmr: memCached.mmr,
          mmrEvents: memCached.mmrEvents,
          matches: memCached.matches,
          timezone: input.timezone,
          limit: input.limit,
          dataSource: 'cache-fallback',
          syncStatus: 'stale',
          lastSyncedAt: memCached.syncedAt,
          lastManualSyncAt: null,
          staleReason: 'API externa temporariamente limitada. Mantendo os últimos dados salvos.',
          isDemoData: false,
          demoReason: null,
        }),
      };
    }

    throw mapProviderErrorToAppError(err);
  }
}
