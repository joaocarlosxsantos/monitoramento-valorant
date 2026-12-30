import 'server-only';
import {
  findAccountByLookup,
  touchAccountManualSyncAt,
} from '@/db/repositories/accounts.repo';
import {
  getCompetitiveMatchesForAnalytics,
  getCompetitiveMatchesWithPartyData,
  getLatestCompetitiveMatch,
  getMatchPlayerStatsSince,
  getOldestCompetitiveMatchPlayedAt,
  getRecentMatchPlayerStats,
} from '@/db/repositories/matches.repo';
import {
  getMmrEventsByMatchIds,
  getMmrEventsSince,
  getRecentMmrEvents,
} from '@/db/repositories/mmr.repo';
import type { AccountRow } from '@/db/schema';
import {
  aggregateByAgent,
  aggregateByMap,
  buildMatchHistoryItems,
  buildRrTimeline,
} from '@/domain/aggregations';
import {
  buildBestAgentByMap,
  buildPersonalRecords,
  selectValidCompetitiveMatches,
} from '@/domain/map-agent-records';
import { computeCombatMetrics, computeStreak, isRemakeMatch } from '@/domain/metrics';
import { aggregatePartyStats } from '@/domain/party-stats';
import { buildPlayerInsightsSummary } from '@/domain/player-insights';
import { buildRankSummary } from '@/domain/ranks';
import { buildRoundStatsSummary } from '@/domain/round-stats';
import { computeDailyRrTimeline } from '@/domain/rr-timeline';
import { buildTimePerformanceSummary } from '@/domain/time-performance';
import { computeTodaySummary } from '@/domain/today-summary';
import { getTodayLocalDate, shiftLocalDateKey, toLocalDateKey } from '@/domain/timezone';
import {
  buildWeeklyReport,
  WEEKLY_REPORT_FULL_DAYS,
  WEEKLY_REPORT_TIMEZONE,
  type WeeklyReportOutput,
} from '@/domain/weekly-report';
import type {
  AccountProfile,
  AgentPerformance,
  BestAgentOnMap,
  ConsistencyImpactInsight,
  DataSource,
  MapPerformance,
  MatchHistoryItem,
  MatchPlayerRecord,
  MmrEvent,
  MmrSnapshot,
  OverviewSummary,
  PartyStatsSummary,
  PersonalRecordsSummary,
  Platform,
  PlayerDashboardResponse,
  PlaystyleDiagnosisInsight,
  PoolPlanInsight,
  QueueFilter,
  RankSummary,
  RecentDriversSummary,
  Region,
  RoundStatsSummary,
  RrDailyTimeline,
  RrHistoryPoint,
  SessionFatigueInsight,
  SyncStatus,
  TimePerformanceSummary,
  TodaySummary,
} from '@/domain/types';
import { MAX_MATCHES_LIMIT, normalizeRiotPart } from '@/domain/validators';
import { getServerEnv } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { extractSafeDbErrorMeta, logEvent } from '@/lib/logger';
import { selectValorantProvider } from '@/providers/factory';
import { ProviderError } from '@/providers/types';
import {
  backfillPlayerHistoryGap,
  type BackfillGapIncompleteReason,
} from './player-history.service';
import {
  getManualSyncCooldownRemaining,
  getNextManualSyncIso,
  mapProviderErrorToAppError,
  recordManualSyncTimestamp,
  syncPlayerAccount,
} from './player-sync.service';
import { enforceRateLimit } from './rate-limit.service';

const TIMELINE_CUTOFF_MS = 8 * 24 * 60 * 60 * 1000;
const WEEKLY_REPORT_CUTOFF_MS = 16 * 24 * 60 * 60 * 1000;
const TODAY_MATCHES_CUTOFF_MS = 48 * 60 * 60 * 1000;
const PARTY_STATS_MATCH_LIMIT = 200;
const TIME_PERFORMANCE_MATCH_LIMIT = 200;

interface MemoryCacheEntry {
  account: AccountProfile;
  mmr: MmrSnapshot;
  mmrEvents: MmrEvent[];
  timelineMmrEvents: MmrEvent[];
  matches: MatchPlayerRecord[];
  syncedAt: Date;
  lastManualSyncAt: Date | null;
  isPartial?: boolean;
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

function mergeMatches(
  primary: MatchPlayerRecord[],
  extra?: MatchPlayerRecord[],
): MatchPlayerRecord[] {
  if (!extra || extra.length === 0) return primary;
  const byMatchId = new Map<string, MatchPlayerRecord>();
  for (const m of primary) {
    byMatchId.set(m.matchId, m);
  }
  for (const m of extra) {
    if (!byMatchId.has(m.matchId)) {
      byMatchId.set(m.matchId, m);
    }
  }
  return Array.from(byMatchId.values());
}

async function loadMissingMmrEventsForMatches(
  puuid: string,
  matchGroups: Array<MatchPlayerRecord[] | null | undefined>,
  existingEvents: MmrEvent[],
  source: string,
  analyticsMatches?: MatchPlayerRecord[] | null,
): Promise<{ events: MmrEvent[]; failed: boolean }> {
  const knownMatchIds = new Set(existingEvents.map((ev) => ev.matchId));
  const missingIds = new Set<string>();
  for (const group of matchGroups) {
    if (!group) continue;
    for (const match of group) {
      // Short matches (<= 5 rounds) depend on rrDelta to distinguish remakes from surrenders.
      if (match.roundsPlayed <= 5 && !knownMatchIds.has(match.matchId)) {
        missingIds.add(match.matchId);
      }
    }
  }
  // Also load missing MMR events for analytics matches so insights can compute real RR coverage.
  if (analyticsMatches) {
    for (const match of analyticsMatches) {
      if (!knownMatchIds.has(match.matchId)) {
        missingIds.add(match.matchId);
      }
    }
  }
  if (missingIds.size === 0) return { events: [], failed: false };

  try {
    const rows = await getMmrEventsByMatchIds(puuid, Array.from(missingIds));
    return { events: Array.isArray(rows) ? rows : [], failed: false };
  } catch (err) {
    logEvent('warn', 'db_read_match_mmr_events_failed', {
      source,
      ...extractSafeDbErrorMeta(err),
    });
    return { events: [], failed: true };
  }
}

const memoryDashboardCache = new Map<string, MemoryCacheEntry>();
const mcpSyncFailureTimestamps = new Map<string, number>();

interface UnresolvedWeeklyHistoryGap {
  anchorMatchId: string;
  anchorPlayedAt: Date;
  reason: string;
}

const weeklyHistoryGaps = new Map<string, UnresolvedWeeklyHistoryGap>();

export function resetDashboardCachesForTests(): void {
  memoryDashboardCache.clear();
  mcpSyncFailureTimestamps.clear();
  weeklyHistoryGaps.clear();
}
const WEEKLY_SYNC_BACKFILL_BUDGET_MS = 40_000;
const WEEKLY_GAP_BACKFILL_MAX_PAGES = 2;
const HENRIK_MATCHES_SUBPAGE_SIZE = 10;

function getActiveWeeklyGap(
  keys: string[],
  previousStartDate: string,
): UnresolvedWeeklyHistoryGap | null {
  for (const key of keys) {
    const gap = weeklyHistoryGaps.get(key);
    if (!gap) continue;
    // Se a âncora já saiu das duas janelas de 7 dias, a lacuna não afeta mais o relatório.
    if (toLocalDateKey(gap.anchorPlayedAt, WEEKLY_REPORT_TIMEZONE) < previousStartDate) {
      weeklyHistoryGaps.delete(key);
      continue;
    }
    return gap;
  }
  return null;
}

function setWeeklyGap(keys: string[], gap: UnresolvedWeeklyHistoryGap): void {
  for (const key of keys) {
    if (key) weeklyHistoryGaps.set(key, gap);
  }
}

function clearWeeklyGap(keys: string[]): void {
  for (const key of keys) {
    if (key) weeklyHistoryGaps.delete(key);
  }
}

function findLatestCompetitiveMatchInList(
  matches: MatchPlayerRecord[],
): { matchId: string; playedAt: Date } | null {
  let latest: { matchId: string; playedAt: Date; ts: number } | null = null;
  for (const m of matches) {
    if (m.queueId.toLowerCase() !== 'competitive') continue;
    const ts = new Date(m.startedAt).getTime();
    if (!Number.isFinite(ts)) continue;
    if (!latest || ts > latest.ts) {
      latest = { matchId: m.matchId, playedAt: new Date(ts), ts };
    }
  }
  return latest ? { matchId: latest.matchId, playedAt: latest.playedAt } : null;
}

function syncedBatchReachesAnchorOrWindowStart(
  syncedMatches: MatchPlayerRecord[],
  anchor: { matchId: string; playedAt: Date },
  previousStartDate: string,
): boolean {
  const anchorMs = anchor.playedAt.getTime();
  for (const m of syncedMatches) {
    if (m.matchId === anchor.matchId) return true;
    const ts = new Date(m.startedAt).getTime();
    if (Number.isFinite(ts) && ts <= anchorMs) return true;
    if (toLocalDateKey(m.startedAt, WEEKLY_REPORT_TIMEZONE) < previousStartDate) {
      return true;
    }
  }
  return false;
}

function toSafeGapIncompleteReason(reason: BackfillGapIncompleteReason | 'short_sync_batch'): string {
  switch (reason) {
    case 'budget_exceeded':
      return 'Janela incompleta: tempo limite atingido ao completar partidas desde a última sincronização.';
    case 'cooldown':
      return 'Janela incompleta: aguardando intervalo do backfill para completar partidas desde a última sincronização.';
    case 'already_running':
      return 'Janela incompleta: backfill já em andamento para completar partidas desde a última sincronização.';
    case 'circuit_open':
    case 'provider_error':
      return 'Janela incompleta: falha na API externa ao completar partidas desde a última sincronização.';
    case 'limit_reached':
      return 'Janela incompleta: limite de páginas do backfill atingido antes de alcançar a última partida salva.';
    case 'short_sync_batch':
      return 'Janela incompleta: lote sincronizado não alcançou a última partida salva.';
  }
}

function recordMcpSyncFailureTimestamp(keys: string[], at: Date = new Date()): void {
  const ts = at.getTime();
  for (const key of keys) {
    if (key) mcpSyncFailureTimestamps.set(key, ts);
  }
}

function getMcpSyncFailureCooldownRemaining(keys: string[]): number {
  const { SYNC_MANUAL_COOLDOWN_SECONDS } = getServerEnv();
  const nowMs = Date.now();
  let lastTs = 0;
  for (const key of keys) {
    const ts = mcpSyncFailureTimestamps.get(key) ?? 0;
    if (ts > lastTs) lastTs = ts;
  }
  if (lastTs === 0) return 0;
  const elapsedSec = (nowMs - lastTs) / 1000;
  if (elapsedSec >= SYNC_MANUAL_COOLDOWN_SECONDS) return 0;
  return Math.ceil(SYNC_MANUAL_COOLDOWN_SECONDS - elapsedSec);
}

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
  analyzedMmrEvents?: MmrEvent[];
  matches: MatchPlayerRecord[];
  todayMatches?: MatchPlayerRecord[];
  partyMatches?: MatchPlayerRecord[];
  analyticsMatches?: MatchPlayerRecord[];
  analyticsFallback?: boolean;
  timezone: string;
  limit: number;
  hasMoreMatches?: boolean;
  dataSource: DataSource;
  syncStatus: SyncStatus;
  lastSyncedAt: Date | null;
  lastManualSyncAt: Date | null;
  staleReason: string | null;
  now?: Date;
}): PlayerDashboardResponse {
  const now = input.now ?? new Date();
  const rank = buildRankSummary(input.mmr);
  const mergedMmrEvents = mergeMmrEvents(
    mergeMmrEvents(input.mmrEvents, input.timelineMmrEvents),
    input.analyzedMmrEvents,
  );
  const matchesForToday = mergeMatches(input.matches, input.todayMatches);
  const todaySummary = computeTodaySummary({
    mmrEvents: mergedMmrEvents,
    matches: matchesForToday,
    currentElo: input.mmr.currentElo,
    timezone: input.timezone,
    now,
  });
  const analyticsSource = input.analyticsMatches ?? input.matches.slice(0, input.limit);
  const rrTimeline = computeDailyRrTimeline({
    mmrEvents: mergedMmrEvents,
    matches: analyticsSource,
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
  const rrHistory = buildRrTimeline(input.mmrEvents, matchesForToday, input.timezone, now);
  const agents = aggregateByAgent(windowedMatches);
  const validAnalyticsMatches = selectValidCompetitiveMatches(analyticsSource, mergedMmrEvents);
  const maps =
    validAnalyticsMatches.length > 0
      ? aggregateByMap(validAnalyticsMatches)
      : aggregateByMap(windowedMatches);
  const bestAgentByMap = buildBestAgentByMap(analyticsSource, mergedMmrEvents);
  const personalRecords = buildPersonalRecords(
    analyticsSource,
    input.timezone,
    mergedMmrEvents,
  );
  const partyStats = aggregatePartyStats({
    matches: input.partyMatches ?? input.matches,
    mmrEvents: mergedMmrEvents,
  });
  const timePerformance = buildTimePerformanceSummary(
    analyticsSource,
    input.timezone,
    mergedMmrEvents,
  );
  const roundStats = buildRoundStatsSummary(
    analyticsSource,
    mergedMmrEvents,
  );
  const insights = buildPlayerInsightsSummary({
    matches: analyticsSource,
    mmrEvents: mergedMmrEvents,
    timezone: input.timezone,
    now,
  });
  const recentMatches = buildMatchHistoryItems(windowedMatches, mergedMmrEvents, input.timezone, now);
  const hasMore =
    input.limit < MAX_MATCHES_LIMIT &&
    (input.hasMoreMatches ?? input.matches.length > input.limit);

  return {
    meta: {
      dataSource: input.dataSource,
      syncStatus: input.syncStatus,
      lastSyncedAt: input.lastSyncedAt ? input.lastSyncedAt.toISOString() : null,
      nextManualSyncAt: getNextManualSyncIso(
        [input.account.puuid, cacheKey(input.account.gameName, input.account.tagLine)],
        input.lastManualSyncAt,
      ),
      timezone: input.timezone,
      canonicalRegion: input.account.region,
      staleReason: input.staleReason,
      analyticsFallback: Boolean(input.analyticsFallback),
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
    bestAgentByMap,
    personalRecords,
    partyStats,
    timePerformance,
    roundStats,
    insights,
    recentMatches,
    matchesPagination: {
      limit: input.limit,
      maxLimit: MAX_MATCHES_LIMIT,
      hasMore,
    },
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
  allowRevalidate?: boolean;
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
    const todaySince = new Date(Date.now() - TODAY_MATCHES_CUTOFF_MS);
    const [dbEvents, dbTimelineEvents, dbMatches, dbTodayMatches, dbPartyMatches, dbAnalyticsMatches] = await Promise.all([
      getRecentMmrEvents(dbAccount.puuid, Math.max(30, input.limit)).catch(() => []),
      getMmrEventsSince(dbAccount.puuid, timelineSince).catch(() => []),
      getRecentMatchPlayerStats({
        puuid: dbAccount.puuid,
        region: dbAccount.region as Region,
        platform,
        queue: input.queue,
        limit: input.limit + 1,
      }).catch((err) => {
        logEvent('warn', 'db_read_recent_matches_failed', {
          source: 'dashboard',
          ...extractSafeDbErrorMeta(err),
        });
        return [];
      }),
      getMatchPlayerStatsSince({
        puuid: dbAccount.puuid,
        region: dbAccount.region as Region,
        platform,
        queue: 'competitive',
        since: todaySince,
      }).catch((err) => {
        logEvent('warn', 'db_read_today_matches_failed', {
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
      getCompetitiveMatchesForAnalytics({
        puuid: dbAccount.puuid,
        region: dbAccount.region as Region,
        platform,
        limit: TIME_PERFORMANCE_MATCH_LIMIT,
      }).catch((err) => {
        logEvent('warn', 'db_read_analytics_matches_failed', {
          source: 'dashboard',
          ...extractSafeDbErrorMeta(err),
        });
        return null;
      }),
    ]);

    const { events: dbAnalyzedMmrEvents } = await loadMissingMmrEventsForMatches(
      dbAccount.puuid,
      [dbMatches, dbTodayMatches, dbPartyMatches, dbAnalyticsMatches],
      mergeMmrEvents(dbEvents, dbTimelineEvents),
      'dashboard',
      dbAnalyticsMatches,
    );

    const lastSyncedMs = dbAccount.lastSyncedAt ? dbAccount.lastSyncedAt.getTime() : 0;
    const isPartialStored = dbAccount.lastSyncStatus === 'partial';
    const isFresh =
      !isPartialStored && Date.now() - lastSyncedMs < SYNC_FRESH_TTL_SECONDS * 1000;
    const profile = accountRowToProfile(dbAccount);

    const dto = assembleDashboardDto({
      account: profile,
      mmr: accountRowToMmr(dbAccount),
      mmrEvents: dbEvents,
      timelineMmrEvents: dbTimelineEvents,
      analyzedMmrEvents: dbAnalyzedMmrEvents,
      matches: dbMatches,
      todayMatches: dbTodayMatches,
      partyMatches: dbPartyMatches,
      analyticsMatches: dbAnalyticsMatches ?? undefined,
      analyticsFallback: dbAnalyticsMatches === null,
      timezone: input.timezone,
      limit: input.limit,
      hasMoreMatches: dbMatches.length > input.limit,
      dataSource: 'db',
      syncStatus: isFresh ? 'fresh' : 'stale',
      lastSyncedAt: dbAccount.lastSyncedAt,
      lastManualSyncAt: dbAccount.lastManualSyncAt,
      staleReason: isPartialStored ? PARTIAL_SYNC_STALE_REASON : null,
    });

    if (isFresh || !input.allowRevalidate) {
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
  if (memCached) {
    const isPartialCached = Boolean(memCached.isPartial);
    const isFresh =
      !isPartialCached && Date.now() - memCached.syncedAt.getTime() < SYNC_FRESH_TTL_SECONDS * 1000;
    const dto = assembleDashboardDto({
      account: memCached.account,
      mmr: memCached.mmr,
      mmrEvents: memCached.mmrEvents,
      timelineMmrEvents: memCached.timelineMmrEvents,
      matches: memCached.matches,
      timezone: input.timezone,
      limit: input.limit,
      dataSource: 'db',
      syncStatus: isFresh ? 'fresh' : 'stale',
      lastSyncedAt: memCached.syncedAt,
      lastManualSyncAt: memCached.lastManualSyncAt,
      staleReason: isPartialCached ? PARTIAL_SYNC_STALE_REASON : null,
    });

    if (isFresh || !input.allowRevalidate) {
      return { dto };
    }

    return {
      dto,
      revalidate: async () => {
        const synced = await syncPlayerAccount({
          provider,
          region: memCached.account.region,
          platform,
          name: memCached.account.gameName,
          tag: memCached.account.tagLine,
          knownAccount: memCached.account,
          timezone: input.timezone,
          isManualSync: false,
        }).catch(() => null);
        if (synced?.status === 'synced' && synced.account && synced.mmr) {
          const latestMem = memoryDashboardCache.get(memKey);
          memoryDashboardCache.set(memKey, {
            account: synced.account,
            mmr: synced.mmr,
            mmrEvents: synced.mmrEvents ?? [],
            timelineMmrEvents: synced.timelineMmrEvents ?? synced.mmrEvents ?? [],
            matches: synced.matches ?? [],
            syncedAt: synced.syncedAt ?? new Date(),
            lastManualSyncAt: latestMem?.lastManualSyncAt ?? memCached.lastManualSyncAt,
            isPartial: Boolean(synced.isPartial),
          });
        }
      },
    };
  }

  // 3. Cold miss: blocking sync (no DB or memory snapshot yet)
  await enforceColdMissLimit(input.clientIp);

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
      lastManualSyncAt: null,
      isPartial: Boolean(synced.isPartial),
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
        syncStatus: entry.isPartial ? 'stale' : 'fresh',
        lastSyncedAt: entry.syncedAt,
        lastManualSyncAt: null,
        staleReason: entry.isPartial ? PARTIAL_SYNC_STALE_REASON : null,
      }),
    };
  } catch (err) {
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

  const memKey = cacheKey(input.name, input.tag);
  const cooldownKeys = dbAccount ? [dbAccount.puuid, memKey] : [memKey];

  const remainingCooldown = getManualSyncCooldownRemaining(
    cooldownKeys,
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

  if (!dbAccount && !memoryDashboardCache.has(memKey)) {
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
    const todaySince = new Date(syncedAt.getTime() - TODAY_MATCHES_CUTOFF_MS);
    const [dbEvents, dbMatches, dbTodayMatches, dbPartyMatches, dbAnalyticsMatches] = dbAccount
      ? await Promise.all([
          getRecentMmrEvents(synced.account.puuid, Math.max(30, input.limit)).catch(() => []),
          getRecentMatchPlayerStats({
            puuid: synced.account.puuid,
            region: synced.account.region,
            platform,
            queue: 'competitive',
            limit: input.limit + 1,
          }).catch((err) => {
            logEvent('warn', 'db_read_recent_matches_failed', {
              source: 'force_sync',
              ...extractSafeDbErrorMeta(err),
            });
            return [];
          }),
          getMatchPlayerStatsSince({
            puuid: synced.account.puuid,
            region: synced.account.region,
            platform,
            queue: 'competitive',
            since: todaySince,
          }).catch((err) => {
            logEvent('warn', 'db_read_today_matches_failed', {
              source: 'force_sync',
              ...extractSafeDbErrorMeta(err),
            });
            return [];
          }),
          getCompetitiveMatchesWithPartyData({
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
          }),
          getCompetitiveMatchesForAnalytics({
            puuid: synced.account.puuid,
            region: synced.account.region,
            platform,
            limit: TIME_PERFORMANCE_MATCH_LIMIT,
          }).catch((err) => {
            logEvent('warn', 'db_read_analytics_matches_failed', {
              source: 'force_sync',
              ...extractSafeDbErrorMeta(err),
            });
            return null;
          }),
        ])
      : [[], [], [], [], null];
    const effectiveEvents = dbEvents.length > 0 ? dbEvents : (synced.mmrEvents ?? []);
    const effectiveMatches = dbMatches.length > 0 ? dbMatches : syncedMatches;
    const partyMatches = dbPartyMatches.length > 0 ? dbPartyMatches : syncedMatches;
    const analyticsMatches =
      dbAnalyticsMatches && dbAnalyticsMatches.length > 0 ? dbAnalyticsMatches : undefined;
    const analyzedMmrEvents = dbAccount
      ? (
          await loadMissingMmrEventsForMatches(
            synced.account.puuid,
            [effectiveMatches, dbTodayMatches, partyMatches, analyticsMatches],
            mergeMmrEvents(effectiveEvents, timelineMmrEvents),
            'force_sync',
            analyticsMatches,
          )
        ).events
      : [];

    memoryDashboardCache.set(memKey, {
      account: synced.account,
      mmr: synced.mmr,
      mmrEvents: effectiveEvents,
      timelineMmrEvents,
      matches: effectiveMatches,
      syncedAt,
      lastManualSyncAt: syncedAt,
      isPartial: Boolean(synced.isPartial),
    });

    const isPartialSync = Boolean(synced.isPartial);

    return {
      status: 'ok',
      dto: assembleDashboardDto({
        account: synced.account,
        mmr: synced.mmr,
        mmrEvents: effectiveEvents,
        timelineMmrEvents,
        analyzedMmrEvents,
        matches: effectiveMatches,
        todayMatches: dbTodayMatches,
        partyMatches,
        analyticsMatches,
        analyticsFallback: Boolean(dbAccount) && dbAnalyticsMatches === null,
        timezone: input.timezone,
        limit: input.limit,
        hasMoreMatches: effectiveMatches.length > input.limit,
        dataSource: 'synced',
        syncStatus: isPartialSync ? 'stale' : 'fresh',
        lastSyncedAt: syncedAt,
        lastManualSyncAt: syncedAt,
        staleReason: isPartialSync ? PARTIAL_SYNC_STALE_REASON : null,
      }),
    };
  } catch (err) {
    // Cooldown applies to failed manual sync attempts too and must survive F5.
    const attemptedAt = new Date();
    recordManualSyncTimestamp(cooldownKeys, attemptedAt);
    const errorCode =
      err instanceof ProviderError
        ? err.code
        : err instanceof AppError
          ? err.code
          : 'SYNC_ERROR';

    if (dbAccount) {
      await touchAccountManualSyncAt(dbAccount.puuid, attemptedAt, errorCode).catch((dbErr) => {
        logEvent('warn', 'db_touch_manual_sync_failed', { ...extractSafeDbErrorMeta(dbErr) });
      });

      const timelineSince = new Date(Date.now() - TIMELINE_CUTOFF_MS);
      const todaySince = new Date(Date.now() - TODAY_MATCHES_CUTOFF_MS);
      const [dbEvents, dbTimelineEvents, dbMatches, dbTodayMatches, dbPartyMatches, dbAnalyticsMatches] = await Promise.all([
        getRecentMmrEvents(dbAccount.puuid, Math.max(30, input.limit)).catch(() => []),
        getMmrEventsSince(dbAccount.puuid, timelineSince).catch(() => []),
        getRecentMatchPlayerStats({
          puuid: dbAccount.puuid,
          region: dbAccount.region as Region,
          platform,
          queue: 'competitive',
          limit: input.limit + 1,
        }).catch((dbErr) => {
          logEvent('warn', 'db_read_recent_matches_failed', {
            source: 'force_sync_fallback',
            ...extractSafeDbErrorMeta(dbErr),
          });
          return [];
        }),
        getMatchPlayerStatsSince({
          puuid: dbAccount.puuid,
          region: dbAccount.region as Region,
          platform,
          queue: 'competitive',
          since: todaySince,
        }).catch((dbErr) => {
          logEvent('warn', 'db_read_today_matches_failed', {
            source: 'force_sync_fallback',
            ...extractSafeDbErrorMeta(dbErr),
          });
          return [];
        }),
        getCompetitiveMatchesWithPartyData({
          puuid: dbAccount.puuid,
          region: dbAccount.region as Region,
          platform,
          limit: PARTY_STATS_MATCH_LIMIT,
        }).catch((dbErr) => {
          logEvent('warn', 'db_read_party_matches_failed', {
            source: 'force_sync_fallback',
            ...extractSafeDbErrorMeta(dbErr),
          });
          return [];
        }),
        getCompetitiveMatchesForAnalytics({
          puuid: dbAccount.puuid,
          region: dbAccount.region as Region,
          platform,
          limit: TIME_PERFORMANCE_MATCH_LIMIT,
        }).catch((dbErr) => {
          logEvent('warn', 'db_read_analytics_matches_failed', {
            source: 'force_sync_fallback',
            ...extractSafeDbErrorMeta(dbErr),
          });
          return null;
        }),
      ]);

      const { events: dbAnalyzedMmrEvents } = await loadMissingMmrEventsForMatches(
        dbAccount.puuid,
        [dbMatches, dbTodayMatches, dbPartyMatches, dbAnalyticsMatches],
        mergeMmrEvents(dbEvents, dbTimelineEvents),
        'force_sync_fallback',
        dbAnalyticsMatches,
      );

      return {
        status: 'ok',
        dto: assembleDashboardDto({
          account: accountRowToProfile(dbAccount),
          mmr: accountRowToMmr(dbAccount),
          mmrEvents: dbEvents,
          timelineMmrEvents: dbTimelineEvents,
          analyzedMmrEvents: dbAnalyzedMmrEvents,
          matches: dbMatches,
          todayMatches: dbTodayMatches,
          partyMatches: dbPartyMatches,
          analyticsMatches: dbAnalyticsMatches ?? undefined,
          analyticsFallback: dbAnalyticsMatches === null,
          timezone: input.timezone,
          limit: input.limit,
          hasMoreMatches: dbMatches.length > input.limit,
          dataSource: 'cache-fallback',
          syncStatus: 'stale',
          lastSyncedAt: dbAccount.lastSyncedAt,
          lastManualSyncAt: attemptedAt,
          staleReason: 'API externa temporariamente limitada. Mantendo os últimos dados salvos.',
        }),
      };
    }

    const memCached = memoryDashboardCache.get(memKey);
    if (memCached) {
      const updatedMem: MemoryCacheEntry = { ...memCached, lastManualSyncAt: attemptedAt };
      memoryDashboardCache.set(memKey, updatedMem);
      return {
        status: 'ok',
        dto: assembleDashboardDto({
          account: updatedMem.account,
          mmr: updatedMem.mmr,
          mmrEvents: updatedMem.mmrEvents,
          timelineMmrEvents: updatedMem.timelineMmrEvents,
          matches: updatedMem.matches,
          timezone: input.timezone,
          limit: input.limit,
          dataSource: 'cache-fallback',
          syncStatus: 'stale',
          lastSyncedAt: updatedMem.syncedAt,
          lastManualSyncAt: attemptedAt,
          staleReason: 'API externa temporariamente limitada. Mantendo os últimos dados salvos.',
        }),
      };
    }

    throw mapProviderErrorToAppError(err);
  }
}

function toSafeWeeklyStaleReason(err: unknown): string {
  if (err instanceof ProviderError) {
    switch (err.code) {
      case 'NOT_FOUND':
        return 'Conta não encontrada na API externa; exibindo dados salvos.';
      case 'RATE_LIMITED':
      case 'LOCAL_QUOTA_EXCEEDED':
        return 'API externa temporariamente limitada; exibindo dados salvos.';
      case 'TIMEOUT':
        return 'Tempo limite excedido na API externa; exibindo dados salvos.';
      default:
        return 'API externa temporariamente indisponível; exibindo dados salvos.';
    }
  }
  if (err instanceof AppError && (err.code === 'RATE_LIMITED' || err.code === 'SYNC_COOLDOWN')) {
    return 'Limite temporário de sincronização atingido; exibindo dados salvos.';
  }
  return 'Falha ao atualizar os dados agora; exibindo dados salvos.';
}

const PARTIAL_SYNC_STALE_REASON =
  'Sincronização parcial: parte dos dados externos não pôde ser carregada; os dados podem estar incompletos.';
const DB_READ_FAILED_STALE_REASON =
  'Falha ao ler histórico salvo no banco; dados podem estar incompletos.';

async function readDbWeeklyWindow(
  account: AccountProfile,
  windowSince: Date,
): Promise<{
  mmrEvents: MmrEvent[];
  matches: MatchPlayerRecord[];
  oldestMatchPlayedAt: Date | null;
  dbReadFailed: boolean;
}> {
  let dbReadFailed = false;
  const [mmrEvents, matches, oldestMatchPlayedAt] = await Promise.all([
    getMmrEventsSince(account.puuid, windowSince).catch((err) => {
      dbReadFailed = true;
      logEvent('warn', 'db_read_weekly_mmr_events_failed', {
        source: 'mcp_weekly_report',
        ...extractSafeDbErrorMeta(err),
      });
      return [];
    }),
    getMatchPlayerStatsSince({
      puuid: account.puuid,
      region: account.region,
      platform: account.platform,
      queue: 'competitive',
      since: windowSince,
    }).catch((err) => {
      dbReadFailed = true;
      logEvent('warn', 'db_read_weekly_matches_failed', {
        source: 'mcp_weekly_report',
        ...extractSafeDbErrorMeta(err),
      });
      return [];
    }),
    getOldestCompetitiveMatchPlayedAt(account.puuid).catch((err) => {
      dbReadFailed = true;
      logEvent('warn', 'db_read_weekly_oldest_match_failed', {
        source: 'mcp_weekly_report',
        ...extractSafeDbErrorMeta(err),
      });
      return null;
    }),
  ]);
  const extraMatchEventsResult = await loadMissingMmrEventsForMatches(
    account.puuid,
    [matches],
    mmrEvents,
    'mcp_weekly_report',
    matches,
  );
  if (extraMatchEventsResult.failed) {
    dbReadFailed = true;
  }
  return {
    mmrEvents: mergeMmrEvents(mmrEvents, extraMatchEventsResult.events),
    matches,
    oldestMatchPlayedAt,
    dbReadFailed,
  };
}

export async function getPlayerWeeklyReport(input: {
  region: Region;
  name: string;
  tag: string;
  clientIp?: string;
  now?: Date;
}): Promise<WeeklyReportOutput> {
  const provider = selectValorantProvider();
  const { SYNC_FRESH_TTL_SECONDS } = getServerEnv();
  const platform: Platform = 'pc';
  const requestStartedAtMs = Date.now();
  const backfillDeadlineMs = requestStartedAtMs + WEEKLY_SYNC_BACKFILL_BUDGET_MS;
  const now = input.now ?? new Date();
  const todayLocalDate = getTodayLocalDate(WEEKLY_REPORT_TIMEZONE, now);
  const previousStartDate = shiftLocalDateKey(todayLocalDate, -(WEEKLY_REPORT_FULL_DAYS * 2));
  const windowSince = new Date(now.getTime() - WEEKLY_REPORT_CUTOFF_MS);

  const dbAccount = await findAccountByLookup({
    platform,
    name: input.name,
    tag: input.tag,
  }).catch((err) => {
    logEvent('warn', 'db_read_weekly_account_failed', {
      source: 'mcp_weekly_report',
      ...extractSafeDbErrorMeta(err),
    });
    return null;
  });

  const memKey = cacheKey(input.name, input.tag);
  const memCached = memoryDashboardCache.get(memKey);

  const loadStoredWindow = async (): Promise<{
    account: AccountProfile;
    mmr: MmrSnapshot;
    mmrEvents: MmrEvent[];
    matches: MatchPlayerRecord[];
    lastSyncedAt: Date | null;
    oldestStoredMatchAt: Date | null;
    accountTrackedSince: Date | null;
    dbReadFailed: boolean;
  }> => {
    if (dbAccount) {
      const profile = accountRowToProfile(dbAccount);
      const dbData = await readDbWeeklyWindow(profile, windowSince);
      return {
        account: profile,
        mmr: accountRowToMmr(dbAccount),
        mmrEvents: dbData.mmrEvents,
        matches: dbData.matches,
        lastSyncedAt: dbAccount.lastSyncedAt,
        oldestStoredMatchAt: dbData.oldestMatchPlayedAt,
        accountTrackedSince: dbAccount.createdAt,
        dbReadFailed: dbData.dbReadFailed,
      };
    }
    return {
      account: memCached!.account,
      mmr: memCached!.mmr,
      mmrEvents: mergeMmrEvents(memCached!.mmrEvents, memCached!.timelineMmrEvents),
      matches: memCached!.matches,
      lastSyncedAt: memCached!.syncedAt,
      oldestStoredMatchAt: null,
      accountTrackedSince: null,
      dbReadFailed: false,
    };
  };

  if (dbAccount || memCached) {
    const knownAccount = dbAccount ? accountRowToProfile(dbAccount) : memCached!.account;
    const lastSyncedAt = dbAccount ? dbAccount.lastSyncedAt : memCached!.syncedAt;
    const lastManualSyncAt = dbAccount ? dbAccount.lastManualSyncAt : memCached!.lastManualSyncAt;
    const isFresh =
      lastSyncedAt !== null &&
      now.getTime() - lastSyncedAt.getTime() < SYNC_FRESH_TTL_SECONDS * 1000;

    const cooldownKeys = dbAccount ? [dbAccount.puuid, memKey] : [memKey];
    const existingGap = getActiveWeeklyGap(cooldownKeys, previousStartDate);

    if (isFresh) {
      const stored = await loadStoredWindow();
      const isPartialStored = dbAccount
        ? dbAccount.lastSyncStatus === 'partial'
        : Boolean(memCached?.isPartial);
      const stale = stored.dbReadFailed || isPartialStored || existingGap !== null;
      const staleReason = stored.dbReadFailed
        ? DB_READ_FAILED_STALE_REASON
        : isPartialStored
          ? PARTIAL_SYNC_STALE_REASON
          : existingGap?.reason ?? null;

      return buildWeeklyReport({
        account: stored.account,
        mmr: stored.mmr,
        mmrEvents: stored.mmrEvents,
        matches: stored.matches,
        lastSyncedAt: stored.lastSyncedAt,
        oldestStoredMatchAt: stored.oldestStoredMatchAt,
        accountTrackedSince: stored.accountTrackedSince,
        historyGapDetected: existingGap !== null,
        historyGapReason: existingGap?.reason ?? null,
        stale,
        staleReason,
        now,
      });
    }

    const remainingCooldown = Math.max(
      getMcpSyncFailureCooldownRemaining(cooldownKeys),
      getManualSyncCooldownRemaining(cooldownKeys, lastManualSyncAt),
    );
    if (remainingCooldown > 0) {
      const stored = await loadStoredWindow();
      return buildWeeklyReport({
        account: stored.account,
        mmr: stored.mmr,
        mmrEvents: stored.mmrEvents,
        matches: stored.matches,
        lastSyncedAt: stored.lastSyncedAt,
        oldestStoredMatchAt: stored.oldestStoredMatchAt,
        accountTrackedSince: stored.accountTrackedSince,
        historyGapDetected: existingGap !== null,
        historyGapReason: existingGap?.reason ?? null,
        stale: true,
        staleReason: stored.dbReadFailed
          ? DB_READ_FAILED_STALE_REASON
          : 'Aguardando intervalo entre tentativas de sincronização; exibindo dados salvos.',
        now,
      });
    }

    let preSyncReadFailed = false;
    const latestStoredBeforeSync = dbAccount
      ? await getLatestCompetitiveMatch(dbAccount.puuid).catch((err) => {
          preSyncReadFailed = true;
          logEvent('warn', 'db_read_weekly_latest_match_failed', {
            source: 'mcp_weekly_report',
            ...extractSafeDbErrorMeta(err),
          });
          return null;
        })
      : findLatestCompetitiveMatchInList(memCached!.matches);

    // Se havia uma lacuna anterior não fechada dentro da janela, mantém a âncora mais antiga para tentar fechá-la.
    const gapAnchor: { matchId: string; playedAt: Date } | null =
      existingGap &&
      (!latestStoredBeforeSync ||
        existingGap.anchorPlayedAt.getTime() < latestStoredBeforeSync.playedAt.getTime())
        ? { matchId: existingGap.anchorMatchId, playedAt: existingGap.anchorPlayedAt }
        : latestStoredBeforeSync;

    try {
      const synced = await syncPlayerAccount({
        provider,
        region: knownAccount.region,
        platform,
        name: knownAccount.gameName,
        tag: knownAccount.tagLine,
        knownAccount,
        timezone: WEEKLY_REPORT_TIMEZONE,
        isManualSync: false,
      });

      if (synced.status === 'already_syncing') {
        const stored = await loadStoredWindow();
        return buildWeeklyReport({
          account: stored.account,
          mmr: stored.mmr,
          mmrEvents: stored.mmrEvents,
          matches: stored.matches,
          lastSyncedAt: stored.lastSyncedAt,
          oldestStoredMatchAt: stored.oldestStoredMatchAt,
          accountTrackedSince: stored.accountTrackedSince,
          historyGapDetected: existingGap !== null,
          historyGapReason: existingGap?.reason ?? null,
          stale: true,
          staleReason: stored.dbReadFailed
            ? DB_READ_FAILED_STALE_REASON
            : 'Sincronização já em andamento; exibindo dados salvos.',
          now,
        });
      }

      if (!synced.account || !synced.mmr) {
        const stored = await loadStoredWindow();
        return buildWeeklyReport({
          account: stored.account,
          mmr: stored.mmr,
          mmrEvents: stored.mmrEvents,
          matches: stored.matches,
          lastSyncedAt: stored.lastSyncedAt,
          oldestStoredMatchAt: stored.oldestStoredMatchAt,
          accountTrackedSince: stored.accountTrackedSince,
          historyGapDetected: existingGap !== null,
          historyGapReason: existingGap?.reason ?? null,
          stale: true,
          staleReason: stored.dbReadFailed
            ? DB_READ_FAILED_STALE_REASON
            : 'Falha ao atualizar os dados agora; exibindo dados salvos.',
          now,
        });
      }

      const syncedAt = synced.syncedAt ?? now;
      const syncedEvents = mergeMmrEvents(synced.mmrEvents ?? [], synced.timelineMmrEvents);
      const syncedMatches = synced.matches ?? [];
      let backfilledMatches: MatchPlayerRecord[] = [];
      let historyGapDetected = false;
      let historyGapReason: string | null = null;

      if (gapAnchor && syncedMatches.length > 0) {
        const reachedAnchor = syncedBatchReachesAnchorOrWindowStart(
          syncedMatches,
          gapAnchor,
          previousStartDate,
        );

        if (reachedAnchor) {
          clearWeeklyGap(cooldownKeys);
        } else if (syncedMatches.length >= HENRIK_MATCHES_SUBPAGE_SIZE) {
          const backfillResult = await backfillPlayerHistoryGap({
            provider,
            account: synced.account,
            start: syncedMatches.length,
            anchorMatchId: gapAnchor.matchId,
            anchorPlayedAt: gapAnchor.playedAt,
            stopBeforeLocalDate: previousStartDate,
            timezone: WEEKLY_REPORT_TIMEZONE,
            maxPages: WEEKLY_GAP_BACKFILL_MAX_PAGES,
            deadlineMs: backfillDeadlineMs,
          });
          backfilledMatches = backfillResult.matches;

          if (backfillResult.status === 'closed') {
            clearWeeklyGap(cooldownKeys);
          } else {
            historyGapDetected = true;
            historyGapReason = toSafeGapIncompleteReason(backfillResult.reason);
            setWeeklyGap(cooldownKeys, {
              anchorMatchId: gapAnchor.matchId,
              anchorPlayedAt: gapAnchor.playedAt,
              reason: historyGapReason,
            });
          }
        } else if (toLocalDateKey(gapAnchor.playedAt, WEEKLY_REPORT_TIMEZONE) >= previousStartDate) {
          historyGapDetected = true;
          historyGapReason = toSafeGapIncompleteReason('short_sync_batch');
          setWeeklyGap(cooldownKeys, {
            anchorMatchId: gapAnchor.matchId,
            anchorPlayedAt: gapAnchor.playedAt,
            reason: historyGapReason,
          });
        } else {
          clearWeeklyGap(cooldownKeys);
        }
      } else if (existingGap) {
        historyGapDetected = true;
        historyGapReason = existingGap.reason;
      }

      const combinedSyncedMatches = mergeMatches(syncedMatches, backfilledMatches);
      let effectiveEvents = syncedEvents;
      let effectiveMatches = combinedSyncedMatches;
      let oldestStoredMatchAt: Date | null = null;
      let dbReadFailed = preSyncReadFailed;

      if (dbAccount) {
        const dbData = await readDbWeeklyWindow(synced.account, windowSince);
        effectiveEvents = mergeMmrEvents(syncedEvents, dbData.mmrEvents);
        effectiveMatches = mergeMatches(combinedSyncedMatches, dbData.matches);
        oldestStoredMatchAt = dbData.oldestMatchPlayedAt;
        dbReadFailed = dbReadFailed || dbData.dbReadFailed;
      } else if (memCached) {
        effectiveEvents = mergeMmrEvents(
          syncedEvents,
          mergeMmrEvents(memCached.mmrEvents, memCached.timelineMmrEvents),
        );
        effectiveMatches = mergeMatches(combinedSyncedMatches, memCached.matches);
        const latestMem = memoryDashboardCache.get(memKey);
        memoryDashboardCache.set(memKey, {
          account: synced.account,
          mmr: synced.mmr,
          mmrEvents: synced.mmrEvents ?? [],
          timelineMmrEvents: effectiveEvents,
          matches: effectiveMatches,
          syncedAt,
          lastManualSyncAt: latestMem?.lastManualSyncAt ?? memCached.lastManualSyncAt,
          isPartial: Boolean(synced.isPartial),
        });
      }

      const stale = dbReadFailed || Boolean(synced.isPartial) || historyGapDetected;
      const staleReason = dbReadFailed
        ? DB_READ_FAILED_STALE_REASON
        : synced.isPartial
          ? PARTIAL_SYNC_STALE_REASON
          : historyGapReason;

      return buildWeeklyReport({
        account: synced.account,
        mmr: synced.mmr,
        mmrEvents: effectiveEvents,
        matches: effectiveMatches,
        lastSyncedAt: syncedAt,
        oldestStoredMatchAt,
        accountTrackedSince: dbAccount ? dbAccount.createdAt : null,
        historyGapDetected,
        historyGapReason,
        stale,
        staleReason,
        now,
      });
    } catch (err) {
      // MCP failure throttles only MCP retries; never blocks the website's manual sync button.
      recordMcpSyncFailureTimestamp(cooldownKeys, new Date());

      const stored = await loadStoredWindow();
      return buildWeeklyReport({
        account: stored.account,
        mmr: stored.mmr,
        mmrEvents: stored.mmrEvents,
        matches: stored.matches,
        lastSyncedAt: stored.lastSyncedAt,
        oldestStoredMatchAt: stored.oldestStoredMatchAt,
        accountTrackedSince: stored.accountTrackedSince,
        historyGapDetected: existingGap !== null,
        historyGapReason: existingGap?.reason ?? null,
        stale: true,
        staleReason: stored.dbReadFailed ? DB_READ_FAILED_STALE_REASON : toSafeWeeklyStaleReason(err),
        now,
      });
    }
  }

  // Cold miss: enforce existing cold-miss limit and wait for initial sync.
  await enforceColdMissLimit(input.clientIp);

  try {
    const synced = await syncPlayerAccount({
      provider,
      region: input.region,
      platform,
      name: input.name,
      tag: input.tag,
      timezone: WEEKLY_REPORT_TIMEZONE,
      isManualSync: false,
    });

    if (synced.status === 'already_syncing' || !synced.account || !synced.mmr) {
      throw new AppError(
        'UPSTREAM_UNAVAILABLE',
        'Sincronização em andamento. Tente novamente em instantes.',
        503,
      );
    }

    const syncedAt = synced.syncedAt ?? now;
    const syncedEvents = mergeMmrEvents(synced.mmrEvents ?? [], synced.timelineMmrEvents);
    const syncedMatches = synced.matches ?? [];
    const dbData = await readDbWeeklyWindow(synced.account, windowSince);
    const effectiveEvents = mergeMmrEvents(syncedEvents, dbData.mmrEvents);
    const effectiveMatches = mergeMatches(syncedMatches, dbData.matches);

    memoryDashboardCache.set(memKey, {
      account: synced.account,
      mmr: synced.mmr,
      mmrEvents: synced.mmrEvents ?? [],
      timelineMmrEvents: effectiveEvents,
      matches: effectiveMatches,
      syncedAt,
      lastManualSyncAt: null,
      isPartial: Boolean(synced.isPartial),
    });

    const stale = dbData.dbReadFailed || Boolean(synced.isPartial);
    const staleReason = dbData.dbReadFailed
      ? DB_READ_FAILED_STALE_REASON
      : synced.isPartial
        ? PARTIAL_SYNC_STALE_REASON
        : null;

    return buildWeeklyReport({
      account: synced.account,
      mmr: synced.mmr,
      mmrEvents: effectiveEvents,
      matches: effectiveMatches,
      lastSyncedAt: syncedAt,
      oldestStoredMatchAt: dbData.oldestMatchPlayedAt,
      accountTrackedSince: null,
      stale,
      staleReason,
      now,
    });
  } catch (err) {
    throw mapProviderErrorToAppError(err);
  }
}

export type McpSyncMode = 'auto' | 'cache_only';
export type McpOverviewSection = 'rank' | 'today' | 'rr_timeline' | 'overview' | 'rr_history';
export type McpAnalyticsSection =
  | 'agents'
  | 'maps'
  | 'records'
  | 'party_stats'
  | 'time_performance'
  | 'round_stats';
export type McpMatchResultFilter = 'win' | 'loss' | 'draw' | 'remake';

export interface McpDashboardMeta {
  dataSource: DataSource;
  syncStatus: 'fresh' | 'stale';
  stale: boolean;
  staleReason: string | null;
  lastSyncedAt: string | null;
  timezone: string;
  canonicalRegion: Region;
  analyticsFallback: boolean;
}

export interface McpPlayerOverviewOutput {
  meta: McpDashboardMeta;
  account: {
    riotId: string;
    name: string;
    tag: string;
    region: Region;
    platform: Platform;
    accountLevel: number | null;
    cardSmallUrl: string | null;
    cardWideUrl: string | null;
  };
  rank?: RankSummary;
  todaySummary?: TodaySummary & {
    deltasVsOverview: {
      kd: number | null;
      acs: number | null;
      hsPct: number | null;
      adr: number | null;
    };
  };
  rrTimeline?: RrDailyTimeline;
  overview?: OverviewSummary;
  rrHistory?: RrHistoryPoint[];
}

export interface McpPlayerAnalyticsOutput {
  meta: McpDashboardMeta;
  account: {
    riotId: string;
    name: string;
    tag: string;
    region: Region;
  };
  agents?: {
    windowSize: number;
    items: AgentPerformance[];
  };
  maps?: {
    analyzedMatchesCount: number;
    minMatchesForBestAgent: number;
    items: Array<
      MapPerformance & {
        bestAgent: BestAgentOnMap | null;
        bestAgentSmallSample: boolean;
      }
    >;
  };
  personalRecords?: PersonalRecordsSummary;
  partyStats?: PartyStatsSummary;
  timePerformance?: TimePerformanceSummary;
  roundStats?: RoundStatsSummary;
}

export interface McpMatchHistoryOutput {
  meta: Omit<McpDashboardMeta, 'analyticsFallback'>;
  account: {
    riotId: string;
    name: string;
    tag: string;
    region: Region;
  };
  filters: {
    queue: QueueFilter;
    onlyToday: boolean;
    map: string | null;
    agent: string | null;
    result: McpMatchResultFilter | null;
  };
  pagination: {
    limit: number;
    offset: number;
    returnedCount: number;
    totalMatched: number;
    hasMore: boolean;
    nextOffset: number | null;
    maxLimit: number;
  };
  matches: Array<
    MatchHistoryItem & {
      result: McpMatchResultFilter;
      kda: string;
    }
  >;
}

function roundDelta(current: number | null, baseline: number | null, decimals: number): number | null {
  if (current === null || baseline === null) return null;
  const factor = 10 ** decimals;
  return Math.round((current - baseline) * factor) / factor;
}

function buildMcpDashboardMeta(dto: PlayerDashboardResponse): McpDashboardMeta {
  const isFresh = dto.meta.syncStatus === 'fresh';
  return {
    dataSource: dto.meta.dataSource,
    syncStatus: isFresh ? 'fresh' : 'stale',
    stale: !isFresh,
    staleReason: dto.meta.staleReason,
    lastSyncedAt: dto.meta.lastSyncedAt,
    timezone: dto.meta.timezone,
    canonicalRegion: dto.meta.canonicalRegion,
    analyticsFallback: Boolean(dto.meta.analyticsFallback),
  };
}

async function loadDbDashboardSnapshot(input: {
  dbAccount: AccountRow;
  platform: Platform;
  queue: QueueFilter;
  limit: number;
  mmrEventsLimit?: number;
  now: Date;
  source: string;
}) {
  const { dbAccount, platform, queue, limit, mmrEventsLimit, now, source } = input;
  const timelineSince = new Date(now.getTime() - TIMELINE_CUTOFF_MS);
  const todaySince = new Date(now.getTime() - TODAY_MATCHES_CUTOFF_MS);
  const eventsLimit = Math.max(30, limit, mmrEventsLimit ?? 0);
  let dbReadFailed = false;

  const [dbEvents, dbTimelineEvents, dbMatches, dbTodayMatches, dbPartyMatches, dbAnalyticsMatches] =
    await Promise.all([
      getRecentMmrEvents(dbAccount.puuid, eventsLimit).catch((err) => {
        dbReadFailed = true;
        logEvent('warn', 'db_read_recent_mmr_events_failed', {
          source,
          ...extractSafeDbErrorMeta(err),
        });
        return [];
      }),
      getMmrEventsSince(dbAccount.puuid, timelineSince).catch((err) => {
        dbReadFailed = true;
        logEvent('warn', 'db_read_timeline_mmr_events_failed', {
          source,
          ...extractSafeDbErrorMeta(err),
        });
        return [];
      }),
      getRecentMatchPlayerStats({
        puuid: dbAccount.puuid,
        region: dbAccount.region as Region,
        platform,
        queue,
        limit: limit + 1,
      }).catch((err) => {
        dbReadFailed = true;
        logEvent('warn', 'db_read_recent_matches_failed', {
          source,
          ...extractSafeDbErrorMeta(err),
        });
        return [];
      }),
      getMatchPlayerStatsSince({
        puuid: dbAccount.puuid,
        region: dbAccount.region as Region,
        platform,
        queue: 'competitive',
        since: todaySince,
      }).catch((err) => {
        dbReadFailed = true;
        logEvent('warn', 'db_read_today_matches_failed', {
          source,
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
        dbReadFailed = true;
        logEvent('warn', 'db_read_party_matches_failed', {
          source,
          ...extractSafeDbErrorMeta(err),
        });
        return [];
      }),
      getCompetitiveMatchesForAnalytics({
        puuid: dbAccount.puuid,
        region: dbAccount.region as Region,
        platform,
        limit: TIME_PERFORMANCE_MATCH_LIMIT,
      }).catch((err) => {
        dbReadFailed = true;
        logEvent('warn', 'db_read_analytics_matches_failed', {
          source,
          ...extractSafeDbErrorMeta(err),
        });
        return null;
      }),
    ]);

  const analyzedMmrResult = await loadMissingMmrEventsForMatches(
    dbAccount.puuid,
    [dbMatches, dbTodayMatches, dbPartyMatches, dbAnalyticsMatches],
    mergeMmrEvents(dbEvents, dbTimelineEvents),
    source,
    dbAnalyticsMatches,
  );
  if (analyzedMmrResult.failed) {
    dbReadFailed = true;
  }
  const dbAnalyzedMmrEvents = analyzedMmrResult.events;

  return {
    dbEvents,
    dbTimelineEvents,
    dbAnalyzedMmrEvents,
    dbMatches,
    dbTodayMatches,
    dbPartyMatches,
    dbAnalyticsMatches,
    dbReadFailed,
  };
}

export async function getPlayerDashboardForMcp(input: {
  region: Region;
  name: string;
  tag: string;
  timezone: string;
  queue: QueueFilter;
  limit: number;
  mmrEventsLimit?: number;
  syncMode: McpSyncMode;
  clientIp?: string;
  now?: Date;
}): Promise<PlayerDashboardResponse> {
  const { SYNC_FRESH_TTL_SECONDS } = getServerEnv();
  const platform: Platform = 'pc';
  const now = input.now ?? new Date();

  const dbAccount = await findAccountByLookup({
    platform,
    name: input.name,
    tag: input.tag,
  }).catch(() => null);

  const memKey = cacheKey(input.name, input.tag);
  const memCached = memoryDashboardCache.get(memKey);

  const buildStoredDto = async (overrides?: {
    dataSource?: DataSource;
    syncStatus?: SyncStatus;
    staleReason?: string | null;
  }): Promise<PlayerDashboardResponse> => {
    if (dbAccount) {
      const snap = await loadDbDashboardSnapshot({
        dbAccount,
        platform,
        queue: input.queue,
        limit: input.limit,
        mmrEventsLimit: input.mmrEventsLimit,
        now,
        source: 'mcp_dashboard',
      });
      const lastSyncedMs = dbAccount.lastSyncedAt ? dbAccount.lastSyncedAt.getTime() : 0;
      const isPartialStored = dbAccount.lastSyncStatus === 'partial';
      const isFresh =
        !snap.dbReadFailed &&
        !isPartialStored &&
        now.getTime() - lastSyncedMs < SYNC_FRESH_TTL_SECONDS * 1000;

      const resolvedSyncStatus: SyncStatus = snap.dbReadFailed
        ? 'stale'
        : overrides?.syncStatus ?? (isFresh ? 'fresh' : 'stale');
      const resolvedStaleReason = snap.dbReadFailed
        ? DB_READ_FAILED_STALE_REASON
        : overrides?.staleReason !== undefined
          ? overrides.staleReason
          : isPartialStored
            ? PARTIAL_SYNC_STALE_REASON
            : null;

      return assembleDashboardDto({
        account: accountRowToProfile(dbAccount),
        mmr: accountRowToMmr(dbAccount),
        mmrEvents: snap.dbEvents,
        timelineMmrEvents: snap.dbTimelineEvents,
        analyzedMmrEvents: snap.dbAnalyzedMmrEvents,
        matches: snap.dbMatches,
        todayMatches: snap.dbTodayMatches,
        partyMatches: snap.dbPartyMatches,
        analyticsMatches: snap.dbAnalyticsMatches ?? undefined,
        analyticsFallback: snap.dbAnalyticsMatches === null,
        timezone: input.timezone,
        limit: input.limit,
        hasMoreMatches: snap.dbMatches.length > input.limit,
        dataSource: overrides?.dataSource ?? 'db',
        syncStatus: resolvedSyncStatus,
        lastSyncedAt: dbAccount.lastSyncedAt,
        lastManualSyncAt: dbAccount.lastManualSyncAt,
        staleReason: resolvedStaleReason,
        now,
      });
    }

    const isPartialCached = Boolean(memCached!.isPartial);
    const isFresh =
      !isPartialCached && now.getTime() - memCached!.syncedAt.getTime() < SYNC_FRESH_TTL_SECONDS * 1000;

    return assembleDashboardDto({
      account: memCached!.account,
      mmr: memCached!.mmr,
      mmrEvents: memCached!.mmrEvents,
      timelineMmrEvents: memCached!.timelineMmrEvents,
      matches: memCached!.matches,
      timezone: input.timezone,
      limit: input.limit,
      dataSource: overrides?.dataSource ?? 'db',
      syncStatus: overrides?.syncStatus ?? (isFresh ? 'fresh' : 'stale'),
      lastSyncedAt: memCached!.syncedAt,
      lastManualSyncAt: memCached!.lastManualSyncAt,
      staleReason:
        overrides?.staleReason !== undefined
          ? overrides.staleReason
          : isPartialCached
            ? PARTIAL_SYNC_STALE_REASON
            : null,
      now,
    });
  };

  if (input.syncMode === 'cache_only') {
    if (!dbAccount && !memCached) {
      throw new AppError(
        'PLAYER_NOT_FOUND',
        'Conta não encontrada no cache local. Execute novamente com sync: "auto" para sincronizar.',
        404,
      );
    }
    return buildStoredDto();
  }

  // syncMode === 'auto'
  if (dbAccount || memCached) {
    const knownAccount = dbAccount ? accountRowToProfile(dbAccount) : memCached!.account;
    const lastSyncedAt = dbAccount ? dbAccount.lastSyncedAt : memCached!.syncedAt;
    const lastManualSyncAt = dbAccount ? dbAccount.lastManualSyncAt : memCached!.lastManualSyncAt;
    const isPartialStored = dbAccount
      ? dbAccount.lastSyncStatus === 'partial'
      : Boolean(memCached?.isPartial);
    const isFresh =
      !isPartialStored &&
      lastSyncedAt !== null &&
      now.getTime() - lastSyncedAt.getTime() < SYNC_FRESH_TTL_SECONDS * 1000;

    if (isFresh) {
      return buildStoredDto();
    }

    const cooldownKeys = dbAccount ? [dbAccount.puuid, memKey] : [memKey];
    const remainingCooldown = Math.max(
      getMcpSyncFailureCooldownRemaining(cooldownKeys),
      getManualSyncCooldownRemaining(cooldownKeys, lastManualSyncAt),
    );
    if (remainingCooldown > 0) {
      return buildStoredDto({
        dataSource: 'cache-fallback',
        syncStatus: 'stale',
        staleReason: 'Aguardando intervalo entre tentativas de sincronização; exibindo dados salvos.',
      });
    }

    try {
      const provider = selectValorantProvider();
      const synced = await syncPlayerAccount({
        provider,
        region: knownAccount.region,
        platform,
        name: knownAccount.gameName,
        tag: knownAccount.tagLine,
        knownAccount,
        timezone: input.timezone,
        isManualSync: false,
      });

      if (synced.status === 'already_syncing') {
        return buildStoredDto({
          dataSource: 'cache-fallback',
          syncStatus: 'stale',
          staleReason: 'Sincronização já em andamento; exibindo dados salvos.',
        });
      }

      if (!synced.account || !synced.mmr) {
        return buildStoredDto({
          dataSource: 'cache-fallback',
          syncStatus: 'stale',
          staleReason: 'Falha ao atualizar os dados agora; exibindo dados salvos.',
        });
      }

      const syncedAt = synced.syncedAt ?? now;
      const syncedTimelineEvents = synced.timelineMmrEvents ?? synced.mmrEvents ?? [];
      const syncedMatches = synced.matches ?? [];
      const isPartialSync = Boolean(synced.isPartial);

      if (dbAccount) {
        const snap = await loadDbDashboardSnapshot({
          dbAccount: {
            ...dbAccount,
            region: synced.account.region,
            gameName: synced.account.gameName,
            tagLine: synced.account.tagLine,
            lastSyncedAt: syncedAt,
          },
          platform,
          queue: input.queue,
          limit: input.limit,
          mmrEventsLimit: input.mmrEventsLimit,
          now,
          source: 'mcp_dashboard_post_sync',
        });

        const effectiveEvents =
          snap.dbEvents.length > 0 ? snap.dbEvents : (synced.mmrEvents ?? []);
        const effectiveTimeline = mergeMmrEvents(syncedTimelineEvents, snap.dbTimelineEvents);
        const effectiveMatches =
          snap.dbMatches.length > 0 ? snap.dbMatches : syncedMatches;
        const partyMatches =
          snap.dbPartyMatches.length > 0 ? snap.dbPartyMatches : syncedMatches;
        const analyticsMatches =
          snap.dbAnalyticsMatches && snap.dbAnalyticsMatches.length > 0
            ? snap.dbAnalyticsMatches
            : undefined;
        const isStalePostSync = isPartialSync || snap.dbReadFailed;

        memoryDashboardCache.set(memKey, {
          account: synced.account,
          mmr: synced.mmr,
          mmrEvents: effectiveEvents,
          timelineMmrEvents: effectiveTimeline,
          matches: effectiveMatches,
          syncedAt,
          lastManualSyncAt: dbAccount.lastManualSyncAt,
          isPartial: isPartialSync,
        });

        return assembleDashboardDto({
          account: synced.account,
          mmr: synced.mmr,
          mmrEvents: effectiveEvents,
          timelineMmrEvents: effectiveTimeline,
          analyzedMmrEvents: snap.dbAnalyzedMmrEvents,
          matches: effectiveMatches,
          todayMatches: snap.dbTodayMatches,
          partyMatches,
          analyticsMatches,
          analyticsFallback: snap.dbAnalyticsMatches === null,
          timezone: input.timezone,
          limit: input.limit,
          hasMoreMatches: effectiveMatches.length > input.limit,
          dataSource: 'synced',
          syncStatus: isStalePostSync ? 'stale' : 'fresh',
          lastSyncedAt: syncedAt,
          lastManualSyncAt: dbAccount.lastManualSyncAt,
          staleReason: snap.dbReadFailed
            ? DB_READ_FAILED_STALE_REASON
            : isPartialSync
              ? PARTIAL_SYNC_STALE_REASON
              : null,
          now,
        });
      }

      const effectiveEvents = mergeMmrEvents(synced.mmrEvents ?? [], memCached!.mmrEvents);
      const effectiveTimeline = mergeMmrEvents(syncedTimelineEvents, memCached!.timelineMmrEvents);
      const effectiveMatches = mergeMatches(syncedMatches, memCached!.matches);
      const latestMem = memoryDashboardCache.get(memKey);
      memoryDashboardCache.set(memKey, {
        account: synced.account,
        mmr: synced.mmr,
        mmrEvents: effectiveEvents,
        timelineMmrEvents: effectiveTimeline,
        matches: effectiveMatches,
        syncedAt,
        lastManualSyncAt: latestMem?.lastManualSyncAt ?? memCached!.lastManualSyncAt,
        isPartial: isPartialSync,
      });

      return assembleDashboardDto({
        account: synced.account,
        mmr: synced.mmr,
        mmrEvents: effectiveEvents,
        timelineMmrEvents: effectiveTimeline,
        matches: effectiveMatches,
        timezone: input.timezone,
        limit: input.limit,
        dataSource: 'synced',
        syncStatus: isPartialSync ? 'stale' : 'fresh',
        lastSyncedAt: syncedAt,
        lastManualSyncAt: latestMem?.lastManualSyncAt ?? memCached!.lastManualSyncAt,
        staleReason: isPartialSync ? PARTIAL_SYNC_STALE_REASON : null,
        now,
      });
    } catch (err) {
      recordMcpSyncFailureTimestamp(cooldownKeys, new Date());
      return buildStoredDto({
        dataSource: 'cache-fallback',
        syncStatus: 'stale',
        staleReason: toSafeWeeklyStaleReason(err),
      });
    }
  }

  // Cold miss: enforce cold-miss limit and wait for initial sync
  await enforceColdMissLimit(input.clientIp);

  try {
    const provider = selectValorantProvider();
    const synced = await syncPlayerAccount({
      provider,
      region: input.region,
      platform,
      name: input.name,
      tag: input.tag,
      timezone: input.timezone,
      isManualSync: false,
    });

    if (synced.status === 'already_syncing' || !synced.account || !synced.mmr) {
      throw new AppError(
        'UPSTREAM_UNAVAILABLE',
        'Sincronização em andamento. Tente novamente em instantes.',
        503,
      );
    }

    const syncedAt = synced.syncedAt ?? now;
    const entry: MemoryCacheEntry = {
      account: synced.account,
      mmr: synced.mmr,
      mmrEvents: synced.mmrEvents ?? [],
      timelineMmrEvents: synced.timelineMmrEvents ?? synced.mmrEvents ?? [],
      matches: synced.matches ?? [],
      syncedAt,
      lastManualSyncAt: null,
      isPartial: Boolean(synced.isPartial),
    };
    memoryDashboardCache.set(memKey, entry);

    return assembleDashboardDto({
      account: entry.account,
      mmr: entry.mmr,
      mmrEvents: entry.mmrEvents,
      timelineMmrEvents: entry.timelineMmrEvents,
      matches: entry.matches,
      timezone: input.timezone,
      limit: input.limit,
      dataSource: 'synced',
      syncStatus: entry.isPartial ? 'stale' : 'fresh',
      lastSyncedAt: entry.syncedAt,
      lastManualSyncAt: null,
      staleReason: entry.isPartial ? PARTIAL_SYNC_STALE_REASON : null,
      now,
    });
  } catch (err) {
    throw mapProviderErrorToAppError(err);
  }
}

export async function getMcpPlayerOverview(input: {
  region: Region;
  name: string;
  tag: string;
  timezone: string;
  windowSize: number;
  sections: McpOverviewSection[];
  rrHistoryLimit: number;
  syncMode: McpSyncMode;
  clientIp?: string;
  now?: Date;
}): Promise<McpPlayerOverviewOutput> {
  const dto = await getPlayerDashboardForMcp({
    region: input.region,
    name: input.name,
    tag: input.tag,
    timezone: input.timezone,
    queue: 'competitive',
    limit: input.windowSize,
    mmrEventsLimit: input.rrHistoryLimit,
    syncMode: input.syncMode,
    clientIp: input.clientIp,
    now: input.now,
  });

  const wanted = new Set<McpOverviewSection>(input.sections);
  const out: McpPlayerOverviewOutput = {
    meta: buildMcpDashboardMeta(dto),
    account: {
      riotId: `${dto.account.gameName}#${dto.account.tagLine}`,
      name: dto.account.gameName,
      tag: dto.account.tagLine,
      region: dto.account.region,
      platform: dto.account.platform,
      accountLevel: dto.account.accountLevel,
      cardSmallUrl: dto.account.cardSmallUrl,
      cardWideUrl: dto.account.cardWideUrl,
    },
  };

  if (wanted.has('rank')) {
    out.rank = dto.rank;
  }
  if (wanted.has('today')) {
    out.todaySummary = {
      ...dto.todaySummary,
      deltasVsOverview: {
        kd: roundDelta(dto.todaySummary.kd, dto.overview.kd, 2),
        acs: roundDelta(dto.todaySummary.acs, dto.overview.acs, 1),
        hsPct: roundDelta(dto.todaySummary.hsPct, dto.overview.hsPct, 1),
        adr: roundDelta(dto.todaySummary.adr, dto.overview.adr, 1),
      },
    };
  }
  if (wanted.has('rr_timeline')) {
    out.rrTimeline = dto.rrTimeline;
  }
  if (wanted.has('overview')) {
    out.overview = dto.overview;
  }
  if (wanted.has('rr_history')) {
    out.rrHistory = dto.rrHistory.slice(-input.rrHistoryLimit);
  }

  return out;
}

export async function getMcpPlayerAnalytics(input: {
  region: Region;
  name: string;
  tag: string;
  timezone: string;
  agentsWindowSize: number;
  sections: McpAnalyticsSection[];
  syncMode: McpSyncMode;
  clientIp?: string;
  now?: Date;
}): Promise<McpPlayerAnalyticsOutput> {
  const dto = await getPlayerDashboardForMcp({
    region: input.region,
    name: input.name,
    tag: input.tag,
    timezone: input.timezone,
    queue: 'competitive',
    limit: input.agentsWindowSize,
    syncMode: input.syncMode,
    clientIp: input.clientIp,
    now: input.now,
  });

  const wanted = new Set<McpAnalyticsSection>(input.sections);
  const out: McpPlayerAnalyticsOutput = {
    meta: buildMcpDashboardMeta(dto),
    account: {
      riotId: `${dto.account.gameName}#${dto.account.tagLine}`,
      name: dto.account.gameName,
      tag: dto.account.tagLine,
      region: dto.account.region,
    },
  };

  if (wanted.has('agents')) {
    out.agents = {
      windowSize: input.agentsWindowSize,
      items: dto.agents,
    };
  }
  if (wanted.has('maps')) {
    out.maps = {
      analyzedMatchesCount: dto.bestAgentByMap.analyzedMatchesCount,
      minMatchesForBestAgent: dto.bestAgentByMap.minMatches,
      items: dto.maps.map((m) => {
        const entry = dto.bestAgentByMap.byMap[m.mapName];
        return {
          ...m,
          bestAgent: entry?.bestAgent ?? null,
          bestAgentSmallSample: entry?.isSmallSample ?? false,
        };
      }),
    };
  }
  if (wanted.has('records')) {
    out.personalRecords = dto.personalRecords;
  }
  if (wanted.has('party_stats')) {
    out.partyStats = dto.partyStats;
  }
  if (wanted.has('time_performance')) {
    out.timePerformance = dto.timePerformance;
  }
  if (wanted.has('round_stats')) {
    out.roundStats = dto.roundStats;
  }

  return out;
}

export type McpInsightsSection =
  | 'session_fatigue'
  | 'pool_plan'
  | 'playstyle_diagnosis'
  | 'consistency_impact'
  | 'recent_drivers';

export interface McpPlayerInsightsOutput {
  meta: McpDashboardMeta;
  account: {
    riotId: string;
    name: string;
    tag: string;
    region: Region;
  };
  sessionFatigue?: SessionFatigueInsight;
  poolPlan?: PoolPlanInsight;
  playstyleDiagnosis?: PlaystyleDiagnosisInsight;
  consistencyImpact?: ConsistencyImpactInsight;
  recentDrivers?: RecentDriversSummary;
}

export async function getMcpPlayerInsights(input: {
  region: Region;
  name: string;
  tag: string;
  timezone: string;
  sections: McpInsightsSection[];
  syncMode: McpSyncMode;
  clientIp?: string;
  now?: Date;
}): Promise<McpPlayerInsightsOutput> {
  const dto = await getPlayerDashboardForMcp({
    region: input.region,
    name: input.name,
    tag: input.tag,
    timezone: input.timezone,
    queue: 'competitive',
    limit: 20,
    syncMode: input.syncMode,
    clientIp: input.clientIp,
    now: input.now,
  });

  const wanted = new Set<McpInsightsSection>(input.sections);
  const out: McpPlayerInsightsOutput = {
    meta: buildMcpDashboardMeta(dto),
    account: {
      riotId: `${dto.account.gameName}#${dto.account.tagLine}`,
      name: dto.account.gameName,
      tag: dto.account.tagLine,
      region: dto.account.region,
    },
  };

  if (wanted.has('session_fatigue')) {
    out.sessionFatigue = dto.insights.sessionFatigue;
  }
  if (wanted.has('pool_plan')) {
    out.poolPlan = dto.insights.poolPlan;
  }
  if (wanted.has('playstyle_diagnosis')) {
    out.playstyleDiagnosis = dto.insights.playstyleDiagnosis;
  }
  if (wanted.has('consistency_impact')) {
    out.consistencyImpact = dto.insights.consistencyImpact;
  }
  if (wanted.has('recent_drivers')) {
    out.recentDrivers = dto.insights.recentDrivers;
  }

  return out;
}

export async function getMcpMatchHistory(input: {
  region: Region;
  name: string;
  tag: string;
  timezone: string;
  queue: QueueFilter;
  limit: number;
  offset: number;
  onlyToday: boolean;
  map?: string;
  agent?: string;
  result?: McpMatchResultFilter;
  syncMode: McpSyncMode;
  clientIp?: string;
  now?: Date;
}): Promise<McpMatchHistoryOutput> {
  const dto = await getPlayerDashboardForMcp({
    region: input.region,
    name: input.name,
    tag: input.tag,
    timezone: input.timezone,
    queue: input.queue,
    limit: MAX_MATCHES_LIMIT,
    syncMode: input.syncMode,
    clientIp: input.clientIp,
    now: input.now,
  });

  const mapFilter = input.map?.trim().toLowerCase() ?? null;
  const agentFilter = input.agent?.trim().toLowerCase() ?? null;

  const enriched = dto.recentMatches.map((item) => {
    const result: McpMatchResultFilter = item.isRemake
      ? 'remake'
      : item.isDraw
        ? 'draw'
        : item.won
          ? 'win'
          : 'loss';
    return {
      ...item,
      result,
      kda: `${item.kills}/${item.deaths}/${item.assists}`,
    };
  });

  const filtered = enriched.filter((item) => {
    if (input.onlyToday && !item.isToday) return false;
    if (mapFilter && item.mapName.trim().toLowerCase() !== mapFilter) return false;
    if (agentFilter && item.agentName.trim().toLowerCase() !== agentFilter) return false;
    if (input.result && item.result !== input.result) return false;
    return true;
  });

  const totalMatched = filtered.length;
  const sliced = filtered.slice(input.offset, input.offset + input.limit);
  const returnedCount = sliced.length;
  const hasMore = input.offset + returnedCount < totalMatched;
  const nextOffset = hasMore ? input.offset + returnedCount : null;

  const fullMeta = buildMcpDashboardMeta(dto);
  const { analyticsFallback: _unused, ...meta } = fullMeta;
  void _unused;

  return {
    meta,
    account: {
      riotId: `${dto.account.gameName}#${dto.account.tagLine}`,
      name: dto.account.gameName,
      tag: dto.account.tagLine,
      region: dto.account.region,
    },
    filters: {
      queue: input.queue,
      onlyToday: input.onlyToday,
      map: input.map?.trim() || null,
      agent: input.agent?.trim() || null,
      result: input.result ?? null,
    },
    pagination: {
      limit: input.limit,
      offset: input.offset,
      returnedCount,
      totalMatched,
      hasMore,
      nextOffset,
      maxLimit: MAX_MATCHES_LIMIT,
    },
    matches: sliced,
  };
}
