import { computeCombatMetrics, isRemakeMatch } from './metrics';
import {
  DEFAULT_TIMEZONE,
  isValidTimezone,
  toLocalHour,
  toLocalWeekday,
} from './timezone';
import type {
  MatchPlayerRecord,
  MmrEvent,
  TimeBucketStat,
  TimePerformanceSummary,
  TimePeriodId,
} from './types';

const MIN_DECIDED_MATCHES_FOR_HIGHLIGHT = 3;
const SMALL_SAMPLE_THRESHOLD = 3;

interface BucketDefinition {
  id: string;
  label: string;
  sublabel: string;
}

const PERIOD_DEFINITIONS: ReadonlyArray<BucketDefinition & { id: TimePeriodId }> = [
  { id: 'dawn', label: 'Madrugada', sublabel: '00h–06h' },
  { id: 'morning', label: 'Manhã', sublabel: '06h–12h' },
  { id: 'afternoon', label: 'Tarde', sublabel: '12h–18h' },
  { id: 'night', label: 'Noite', sublabel: '18h–24h' },
];

// Ordered Monday (1) through Sunday (0)
const WEEKDAY_DEFINITIONS: ReadonlyArray<BucketDefinition & { weekday: number }> = [
  { weekday: 1, id: 'mon', label: 'Seg', sublabel: 'Segunda' },
  { weekday: 2, id: 'tue', label: 'Ter', sublabel: 'Terça' },
  { weekday: 3, id: 'wed', label: 'Qua', sublabel: 'Quarta' },
  { weekday: 4, id: 'thu', label: 'Qui', sublabel: 'Quinta' },
  { weekday: 5, id: 'fri', label: 'Sex', sublabel: 'Sexta' },
  { weekday: 6, id: 'sat', label: 'Sáb', sublabel: 'Sábado' },
  { weekday: 0, id: 'sun', label: 'Dom', sublabel: 'Domingo' },
];

function classifyPeriod(localHour: number): TimePeriodId {
  if (localHour < 6) return 'dawn';
  if (localHour < 12) return 'morning';
  if (localHour < 18) return 'afternoon';
  return 'night';
}

function buildBucketStat(
  def: BucketDefinition,
  bucketMatches: MatchPlayerRecord[],
): TimeBucketStat {
  // Matches in bucketMatches have already passed isRemakeMatch reconciliation;
  // normalize isRemake=false so computeCombatMetrics never re-drops them.
  const normalized = bucketMatches.map((m) => (m.isRemake ? { ...m, isRemake: false } : m));
  const combat = computeCombatMetrics(normalized);

  return {
    id: def.id,
    label: def.label,
    sublabel: def.sublabel,
    matchesCount: combat.matchesCount,
    wins: combat.wins,
    losses: combat.losses,
    draws: combat.draws,
    winRate: combat.winRate,
    kd: combat.kd,
    acs: combat.acs,
    isSmallSample: combat.matchesCount > 0 && combat.matchesCount < SMALL_SAMPLE_THRESHOLD,
  };
}

function compareBest(a: TimeBucketStat, b: TimeBucketStat): number {
  const winRateDiff = (b.winRate ?? -1) - (a.winRate ?? -1);
  if (winRateDiff !== 0) return winRateDiff;
  if (b.matchesCount !== a.matchesCount) return b.matchesCount - a.matchesCount;
  return (b.kd ?? -1) - (a.kd ?? -1);
}

function compareWorst(a: TimeBucketStat, b: TimeBucketStat): number {
  const winRateDiff = (a.winRate ?? Number.POSITIVE_INFINITY) - (b.winRate ?? Number.POSITIVE_INFINITY);
  if (winRateDiff !== 0) return winRateDiff;
  if (b.matchesCount !== a.matchesCount) return b.matchesCount - a.matchesCount;
  return (b.kd ?? -1) - (a.kd ?? -1);
}

function pickHighlights(buckets: TimeBucketStat[]): {
  best: TimeBucketStat | null;
  worst: TimeBucketStat | null;
} {
  const eligible = buckets.filter(
    (b) => b.wins + b.losses >= MIN_DECIDED_MATCHES_FOR_HIGHLIGHT && b.winRate !== null,
  );
  if (eligible.length === 0) {
    return { best: null, worst: null };
  }

  const best = [...eligible].sort(compareBest)[0] ?? null;
  if (eligible.length === 1 || !best) {
    return { best, worst: null };
  }

  const remaining = eligible.filter((b) => b.id !== best.id);
  const worst = [...remaining].sort(compareWorst)[0] ?? null;
  return { best, worst };
}

export function buildTimePerformanceSummary(
  matches: MatchPlayerRecord[],
  timeZone: string,
  mmrEvents?: MmrEvent[],
): TimePerformanceSummary {
  const safeTz = isValidTimezone(timeZone) ? timeZone : DEFAULT_TIMEZONE;

  const rrDeltaByMatchId = new Map<string, number>();
  for (const ev of mmrEvents ?? []) {
    rrDeltaByMatchId.set(ev.matchId, ev.rrDelta);
  }

  const uniqueMatches = new Map<string, MatchPlayerRecord>();
  for (const match of matches) {
    if (match.queueId.toLowerCase() !== 'competitive') continue;
    if (isRemakeMatch(match, rrDeltaByMatchId.get(match.matchId))) continue;
    if (uniqueMatches.has(match.matchId)) continue;
    const parsedTime = new Date(match.startedAt).getTime();
    if (Number.isNaN(parsedTime)) continue;
    uniqueMatches.set(match.matchId, match);
  }

  const periodBuckets = new Map<TimePeriodId, MatchPlayerRecord[]>([
    ['dawn', []],
    ['morning', []],
    ['afternoon', []],
    ['night', []],
  ]);

  const weekdayBuckets = new Map<number, MatchPlayerRecord[]>([
    [1, []],
    [2, []],
    [3, []],
    [4, []],
    [5, []],
    [6, []],
    [0, []],
  ]);

  for (const match of uniqueMatches.values()) {
    const localHour = toLocalHour(match.startedAt, safeTz);
    const periodId = classifyPeriod(localHour);
    periodBuckets.get(periodId)?.push(match);

    const localWeekday = toLocalWeekday(match.startedAt, safeTz);
    weekdayBuckets.get(localWeekday)?.push(match);
  }

  const periods = PERIOD_DEFINITIONS.map((def) =>
    buildBucketStat(def, periodBuckets.get(def.id) ?? []),
  );
  const weekdays = WEEKDAY_DEFINITIONS.map((def) =>
    buildBucketStat(def, weekdayBuckets.get(def.weekday) ?? []),
  );

  const periodHighlights = pickHighlights(periods);
  const weekdayHighlights = pickHighlights(weekdays);

  return {
    timezone: safeTz,
    analyzedMatchesCount: uniqueMatches.size,
    periods,
    weekdays,
    bestPeriod: periodHighlights.best,
    worstPeriod: periodHighlights.worst,
    bestWeekday: weekdayHighlights.best,
    worstWeekday: weekdayHighlights.worst,
  };
}
