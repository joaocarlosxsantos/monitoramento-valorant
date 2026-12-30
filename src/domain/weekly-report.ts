import { buildMatchHistoryItems } from './aggregations';
import { computeCombatMetrics, isRemakeMatch } from './metrics';
import { computeRecentDriversSummary } from './player-insights';
import { buildRankSummary } from './ranks';
import { buildRoundStatsSummary } from './round-stats';
import { computeDailyRrTimeline } from './rr-timeline';
import { getTodayLocalDate, shiftLocalDateKey, toLocalDateKey } from './timezone';
import { computeTodaySummary } from './today-summary';
import type {
  AccountProfile,
  MatchPlayerRecord,
  MmrEvent,
  MmrSnapshot,
  RecentDriversSummary,
  Region,
} from './types';

export const WEEKLY_REPORT_TIMEZONE = 'America/Sao_Paulo' as const;
export const WEEKLY_REPORT_FULL_DAYS = 7;
export const WEEKLY_REPORT_MAX_MATCHES = 40;
export const WEEKLY_COMPARISON_MIN_MATCHES = 3;

export const COMPARISON_STABILITY_THRESHOLDS = {
  winRate: 3, // percentage points
  kd: 0.05, // ratio
  acs: 10, // score per round
  adr: 5, // damage per round
  hsPct: 2, // percentage points
  kastPct: 2, // percentage points
} as const;

export type ComparisonClassification =
  | 'melhorou'
  | 'piorou'
  | 'estavel'
  | 'amostra insuficiente';

export interface ComparisonMetric {
  current: number | null;
  previous: number | null;
  delta: number | null;
  classification: ComparisonClassification;
}

export interface WeeklyReportDailyRrEntry {
  date: string; // YYYY-MM-DD
  isToday: boolean;
  isPartial: boolean;
  rrNet: number | null; // null = sem RR (nunca 0 quando não há eventos de RR)
  matchesCount: number;
}

export interface WeeklyReportMatchItem {
  matchId: string;
  playedAtLocal: string; // YYYY-MM-DD HH:mm
  localDate: string;
  localTime: string;
  isPartialDay: boolean;
  map: string;
  agent: string;
  result: 'win' | 'loss' | 'draw' | 'remake';
  isRemake: boolean;
  score: string;
  kills: number;
  deaths: number;
  assists: number;
  kda: string;
  acs: number | null;
  hsPct: number | null;
  adr: number | null;
  rrDelta: number | null;
}

export interface WeeklyReportOutput {
  account: {
    riotId: string;
    name: string;
    tag: string;
    region: Region;
  };
  rank: {
    currentTier: string;
    currentTierId: number;
    currentRr: number;
    currentElo: number;
    lastRrChange: number;
    atDemotionRisk: boolean;
    peakTier: string | null;
    peakSeasonShort: string | null;
  };
  lastSyncedAt: string | null;
  stale: boolean;
  staleReason: string | null;
  timezone: typeof WEEKLY_REPORT_TIMEZONE;
  windows: {
    currentFull7Days: { startDate: string; endDate: string };
    previousFull7Days: { startDate: string; endDate: string };
    partialToday: string;
  };
  dailyRr: {
    timezone: typeof WEEKLY_REPORT_TIMEZONE;
    window: { startDate: string; endDate: string; partialToday: string };
    days: WeeklyReportDailyRrEntry[];
    completedDaysTotalRrNet: number | null;
    completedDaysMatchesCount: number;
    totalRrNet: number | null;
    totalMatchesCount: number;
  };
  matches: {
    window: { startDate: string; endDate: string; partialToday: string };
    totalCount: number;
    returnedCount: number;
    truncated: boolean;
    maxItems: number;
    items: WeeklyReportMatchItem[];
  };
  comparison: {
    minMatchesPerWindow: number;
    windows: {
      current: {
        startDate: string;
        endDate: string;
        matchesCount: number;
        roundStatsMatchesCount: number;
      };
      previous: {
        startDate: string;
        endDate: string;
        matchesCount: number;
        roundStatsMatchesCount: number;
      };
    };
    coverage: {
      previousWindowCovered: boolean;
      hasHistoryGap: boolean;
      gapReason: string | null;
      oldestStoredMatchDate: string | null;
      requiredStartDate: string;
    };
    sufficientSample: boolean;
    insufficientSampleReason: string | null;
    metrics: {
      winRate: ComparisonMetric;
      kd: ComparisonMetric;
      acs: ComparisonMetric;
      adr: ComparisonMetric;
      hsPct: ComparisonMetric;
      kastPct: ComparisonMetric;
    };
  };
  drivers?: RecentDriversSummary;
}

export interface BuildWeeklyReportInput {
  account: AccountProfile;
  mmr: MmrSnapshot;
  mmrEvents: MmrEvent[];
  matches: MatchPlayerRecord[];
  lastSyncedAt: Date | null;
  stale: boolean;
  staleReason: string | null;
  oldestStoredMatchAt?: Date | null;
  accountTrackedSince?: Date | null;
  historyGapDetected?: boolean;
  historyGapReason?: string | null;
  now?: Date;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function dedupeMatches(records: MatchPlayerRecord[]): MatchPlayerRecord[] {
  const byId = new Map<string, MatchPlayerRecord>();
  for (const r of records) {
    const existing = byId.get(r.matchId);
    if (!existing) {
      byId.set(r.matchId, r);
    } else if (existing.roundStats === null && r.roundStats !== null) {
      byId.set(r.matchId, { ...existing, roundStats: r.roundStats });
    }
  }
  return Array.from(byId.values());
}

function dedupeMmrEvents(events: MmrEvent[]): MmrEvent[] {
  const byId = new Map<string, MmrEvent>();
  for (const ev of events) {
    if (!byId.has(ev.matchId)) {
      byId.set(ev.matchId, ev);
    }
  }
  return Array.from(byId.values());
}

function buildComparisonMetric(input: {
  current: number | null;
  previous: number | null;
  decimals: number;
  threshold: number;
  sufficientSample: boolean;
}): ComparisonMetric {
  const { current, previous, decimals, threshold, sufficientSample } = input;
  const delta =
    current !== null && previous !== null ? roundTo(current - previous, decimals) : null;

  if (!sufficientSample || delta === null) {
    return {
      current,
      previous,
      delta,
      classification: 'amostra insuficiente',
    };
  }

  let classification: ComparisonClassification = 'estavel';
  if (delta >= threshold) {
    classification = 'melhorou';
  } else if (delta <= -threshold) {
    classification = 'piorou';
  }

  return {
    current,
    previous,
    delta,
    classification,
  };
}

export function buildWeeklyReport(input: BuildWeeklyReportInput): WeeklyReportOutput {
  const timezone = WEEKLY_REPORT_TIMEZONE;
  const now = input.now ?? new Date();
  const todayLocalDate = getTodayLocalDate(timezone, now);

  // 7 complete days before today + previous 7 complete days
  const currentEndDate = shiftLocalDateKey(todayLocalDate, -1);
  const currentStartDate = shiftLocalDateKey(todayLocalDate, -WEEKLY_REPORT_FULL_DAYS);
  const previousEndDate = shiftLocalDateKey(todayLocalDate, -(WEEKLY_REPORT_FULL_DAYS + 1));
  const previousStartDate = shiftLocalDateKey(todayLocalDate, -(WEEKLY_REPORT_FULL_DAYS * 2));

  const uniqueEvents = dedupeMmrEvents(input.mmrEvents);
  const rrDeltaByMatchId = new Map<string, number>();
  for (const ev of uniqueEvents) {
    rrDeltaByMatchId.set(ev.matchId, ev.rrDelta);
  }

  // Filter to competitive matches and reconcile remake flag with the single domain rule
  const competitiveMatches = dedupeMatches(input.matches)
    .filter((m) => m.queueId.toLowerCase() === 'competitive')
    .map((m) => {
      const remake = isRemakeMatch(m, rrDeltaByMatchId.get(m.matchId));
      return { ...m, queueId: 'competitive', isRemake: remake };
    });

  const rankSummary = buildRankSummary(input.mmr);

  // Reuse todaySummary + computeDailyRrTimeline across the 7 complete days + partial today (8 days)
  const todaySummary = computeTodaySummary({
    mmrEvents: uniqueEvents,
    matches: competitiveMatches,
    currentElo: input.mmr.currentElo,
    timezone,
    now,
  });

  const timeline = computeDailyRrTimeline({
    mmrEvents: uniqueEvents,
    matches: competitiveMatches,
    todaySummary,
    timezone,
    now,
    daysCount: WEEKLY_REPORT_FULL_DAYS + 1,
  });

  const todayHasMmrEvent = uniqueEvents.some(
    (ev) => toLocalDateKey(ev.playedAt, timezone) === todayLocalDate,
  );

  const dailyRrDays: WeeklyReportDailyRrEntry[] = timeline.days.map((day) => {
    const rrNet = day.isToday && !todayHasMmrEvent ? null : day.rrNet;
    return {
      date: day.localDate,
      isToday: day.isToday,
      isPartial: day.isToday,
      rrNet,
      matchesCount: day.matchesCount,
    };
  });

  let completedHasRr = false;
  let completedRrSum = 0;
  let completedMatchesSum = 0;
  let totalHasRr = false;
  let totalRrSum = 0;
  let totalMatchesSum = 0;

  for (const day of dailyRrDays) {
    totalMatchesSum += day.matchesCount;
    if (day.rrNet !== null) {
      totalHasRr = true;
      totalRrSum += day.rrNet;
    }
    if (!day.isPartial) {
      completedMatchesSum += day.matchesCount;
      if (day.rrNet !== null) {
        completedHasRr = true;
        completedRrSum += day.rrNet;
      }
    }
  }

  // Matches for the same 7 complete days + partial today
  const matchesInWindow = competitiveMatches.filter((m) => {
    const localDate = toLocalDateKey(m.startedAt, timezone);
    return localDate >= currentStartDate && localDate <= todayLocalDate;
  });

  const historyItems = buildMatchHistoryItems(matchesInWindow, uniqueEvents, timezone, now);
  const totalMatchesInWindow = historyItems.length;
  const slicedHistory = historyItems.slice(0, WEEKLY_REPORT_MAX_MATCHES);

  const matchItems: WeeklyReportMatchItem[] = slicedHistory.map((item) => {
    const result: WeeklyReportMatchItem['result'] = item.isRemake
      ? 'remake'
      : item.isDraw
        ? 'draw'
        : item.won
          ? 'win'
          : 'loss';

    return {
      matchId: item.matchId,
      playedAtLocal: `${item.localDate} ${item.localTimeLabel}`,
      localDate: item.localDate,
      localTime: item.localTimeLabel,
      isPartialDay: item.isToday,
      map: item.mapName,
      agent: item.agentName,
      result,
      isRemake: item.isRemake,
      score: item.scoreLine,
      kills: item.kills,
      deaths: item.deaths,
      assists: item.assists,
      kda: `${item.kills}/${item.deaths}/${item.assists}`,
      acs: item.acs,
      hsPct: item.hsPct,
      adr: item.adr,
      rrDelta: item.rrDelta,
    };
  });

  // Comparison: 7 complete days vs previous 7 complete days (strictly excluding today and remakes)
  const currentWindowMatches: MatchPlayerRecord[] = [];
  const previousWindowMatches: MatchPlayerRecord[] = [];

  for (const m of competitiveMatches) {
    if (m.isRemake) continue;
    const localDate = toLocalDateKey(m.startedAt, timezone);
    if (localDate >= currentStartDate && localDate <= currentEndDate) {
      currentWindowMatches.push(m);
    } else if (localDate >= previousStartDate && localDate <= previousEndDate) {
      previousWindowMatches.push(m);
    }
  }

  const currentCombat = computeCombatMetrics(currentWindowMatches);
  const previousCombat = computeCombatMetrics(previousWindowMatches);
  const currentRoundStats = buildRoundStatsSummary(currentWindowMatches, uniqueEvents);
  const previousRoundStats = buildRoundStatsSummary(previousWindowMatches, uniqueEvents);

  let oldestStoredMatchDate: string | null = input.oldestStoredMatchAt
    ? toLocalDateKey(input.oldestStoredMatchAt, timezone)
    : null;
  for (const m of competitiveMatches) {
    const localDate = toLocalDateKey(m.startedAt, timezone);
    if (oldestStoredMatchDate === null || localDate < oldestStoredMatchDate) {
      oldestStoredMatchDate = localDate;
    }
  }

  const trackedSinceDate = input.accountTrackedSince
    ? toLocalDateKey(input.accountTrackedSince, timezone)
    : null;
  const previousWindowCovered =
    (oldestStoredMatchDate !== null && oldestStoredMatchDate <= previousStartDate) ||
    (trackedSinceDate !== null && trackedSinceDate <= previousStartDate);

  const hasHistoryGap = Boolean(input.historyGapDetected);
  const gapReason = hasHistoryGap
    ? (input.historyGapReason ?? 'Lacuna no histórico de partidas competitivas sincronizadas.')
    : null;

  const hasMinMatches =
    currentCombat.matchesCount >= WEEKLY_COMPARISON_MIN_MATCHES &&
    previousCombat.matchesCount >= WEEKLY_COMPARISON_MIN_MATCHES;

  const hasEnoughMatches = hasMinMatches && previousWindowCovered && !hasHistoryGap;
  const insufficientSampleReason = !hasMinMatches
    ? `Menos de ${WEEKLY_COMPARISON_MIN_MATCHES} partidas válidas em uma das janelas.`
    : hasHistoryGap
      ? gapReason
      : !previousWindowCovered
        ? 'Histórico armazenado não alcança o início da janela anterior.'
        : null;

  const hasEnoughRoundStats =
    hasEnoughMatches &&
    currentRoundStats.analyzedMatchesCount >= WEEKLY_COMPARISON_MIN_MATCHES &&
    previousRoundStats.analyzedMatchesCount >= WEEKLY_COMPARISON_MIN_MATCHES;

  return {
    account: {
      riotId: `${input.account.gameName}#${input.account.tagLine}`,
      name: input.account.gameName,
      tag: input.account.tagLine,
      region: input.account.region,
    },
    rank: {
      currentTier: rankSummary.currentTierName,
      currentTierId: rankSummary.currentTierId,
      currentRr: rankSummary.currentRr,
      currentElo: rankSummary.currentElo,
      lastRrChange: rankSummary.lastRrChange,
      atDemotionRisk: rankSummary.atDemotionRisk,
      peakTier: rankSummary.peakTierName,
      peakSeasonShort: rankSummary.peakSeasonShort,
    },
    lastSyncedAt: input.lastSyncedAt ? input.lastSyncedAt.toISOString() : null,
    stale: input.stale,
    staleReason: input.staleReason,
    timezone,
    windows: {
      currentFull7Days: { startDate: currentStartDate, endDate: currentEndDate },
      previousFull7Days: { startDate: previousStartDate, endDate: previousEndDate },
      partialToday: todayLocalDate,
    },
    dailyRr: {
      timezone,
      window: {
        startDate: currentStartDate,
        endDate: currentEndDate,
        partialToday: todayLocalDate,
      },
      days: dailyRrDays,
      completedDaysTotalRrNet: completedHasRr ? completedRrSum : null,
      completedDaysMatchesCount: completedMatchesSum,
      totalRrNet: totalHasRr ? totalRrSum : null,
      totalMatchesCount: totalMatchesSum,
    },
    matches: {
      window: {
        startDate: currentStartDate,
        endDate: currentEndDate,
        partialToday: todayLocalDate,
      },
      totalCount: totalMatchesInWindow,
      returnedCount: matchItems.length,
      truncated: totalMatchesInWindow > WEEKLY_REPORT_MAX_MATCHES,
      maxItems: WEEKLY_REPORT_MAX_MATCHES,
      items: matchItems,
    },
    comparison: {
      minMatchesPerWindow: WEEKLY_COMPARISON_MIN_MATCHES,
      windows: {
        current: {
          startDate: currentStartDate,
          endDate: currentEndDate,
          matchesCount: currentCombat.matchesCount,
          roundStatsMatchesCount: currentRoundStats.analyzedMatchesCount,
        },
        previous: {
          startDate: previousStartDate,
          endDate: previousEndDate,
          matchesCount: previousCombat.matchesCount,
          roundStatsMatchesCount: previousRoundStats.analyzedMatchesCount,
        },
      },
      coverage: {
        previousWindowCovered,
        hasHistoryGap,
        gapReason,
        oldestStoredMatchDate,
        requiredStartDate: previousStartDate,
      },
      sufficientSample: hasEnoughMatches,
      insufficientSampleReason,
      metrics: {
        winRate: buildComparisonMetric({
          current: currentCombat.winRate,
          previous: previousCombat.winRate,
          decimals: 1,
          threshold: COMPARISON_STABILITY_THRESHOLDS.winRate,
          sufficientSample: hasEnoughMatches,
        }),
        kd: buildComparisonMetric({
          current: currentCombat.kd,
          previous: previousCombat.kd,
          decimals: 2,
          threshold: COMPARISON_STABILITY_THRESHOLDS.kd,
          sufficientSample: hasEnoughMatches,
        }),
        acs: buildComparisonMetric({
          current: currentCombat.acs,
          previous: previousCombat.acs,
          decimals: 1,
          threshold: COMPARISON_STABILITY_THRESHOLDS.acs,
          sufficientSample: hasEnoughMatches,
        }),
        adr: buildComparisonMetric({
          current: currentCombat.adr,
          previous: previousCombat.adr,
          decimals: 1,
          threshold: COMPARISON_STABILITY_THRESHOLDS.adr,
          sufficientSample: hasEnoughMatches,
        }),
        hsPct: buildComparisonMetric({
          current: currentCombat.hsPct,
          previous: previousCombat.hsPct,
          decimals: 1,
          threshold: COMPARISON_STABILITY_THRESHOLDS.hsPct,
          sufficientSample: hasEnoughMatches,
        }),
        kastPct: buildComparisonMetric({
          current: currentRoundStats.kastPct,
          previous: previousRoundStats.kastPct,
          decimals: 1,
          threshold: COMPARISON_STABILITY_THRESHOLDS.kastPct,
          sufficientSample: hasEnoughRoundStats,
        }),
      },
    },
    drivers: computeRecentDriversSummary({
      matches: competitiveMatches,
      mmrEvents: uniqueEvents,
      timezone,
      now,
    }),
  };
}
