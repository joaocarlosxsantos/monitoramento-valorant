import { isRemakeMatch } from './metrics';
import { getTodayLocalDate, shiftLocalDateKey, toLocalDateKey } from './timezone';
import type {
  DailyRrEntry,
  MatchPlayerRecord,
  MmrEvent,
  RrDailyTimeline,
  TodaySummary,
} from './types';

export const RR_TIMELINE_DAYS = 7;

export interface ComputeDailyRrTimelineInput {
  mmrEvents: MmrEvent[];
  matches?: MatchPlayerRecord[];
  todaySummary: Pick<TodaySummary, 'localDate' | 'rrNet' | 'matchesCount'>;
  timezone: string;
  now?: Date;
  daysCount?: number;
}

/**
 * Computes the net RR for a past day strictly from that day's own MMR events.
 * Uses `last.eloAfter - (first.eloAfter - first.rrDelta)` when all events belong
 * to the same non-null season and have `eloAfter > 0`; otherwise sums `rrDelta`.
 * Never anchors to a previous day's event so gaps in stored history do not bleed
 * missing matches into the wrong day.
 */
function computePastDayRrNet(dayEvents: MmrEvent[]): number {
  const first = dayEvents[0]!;
  const last = dayEvents[dayEvents.length - 1]!;
  const canUseElo =
    first.seasonId != null &&
    dayEvents.every((ev) => ev.seasonId === first.seasonId && ev.eloAfter > 0);

  if (canUseElo) {
    return last.eloAfter - (first.eloAfter - first.rrDelta);
  }

  return dayEvents.reduce((sum, ev) => sum + ev.rrDelta, 0);
}

/**
 * Builds the rolling 7-day local RR timeline (6 previous local days + today,
 * ordered oldest to newest) plus the 7-day total.
 * Today reuses `todaySummary.rrNet` and `todaySummary.matchesCount` so hero,
 * timeline, and total stay consistent ("—" only when both are 0).
 */
export function computeDailyRrTimeline(input: ComputeDailyRrTimelineInput): RrDailyTimeline {
  const {
    mmrEvents,
    matches = [],
    todaySummary,
    timezone,
    now = new Date(),
    daysCount = RR_TIMELINE_DAYS,
  } = input;
  const effectiveDaysCount = Math.max(1, Math.trunc(daysCount));
  const todayLocalDate = todaySummary.localDate || getTodayLocalDate(timezone, now);

  // Build rolling window keys from oldest (today - (daysCount - 1)) to newest (today)
  const dateKeys: string[] = [];
  for (let offset = -(effectiveDaysCount - 1); offset <= 0; offset++) {
    dateKeys.push(shiftLocalDateKey(todayLocalDate, offset));
  }
  const dateKeySet = new Set(dateKeys);

  // Deduplicate MMR events by matchId and group by local date key
  const uniqueByMatch = new Map<string, MmrEvent>();
  for (const ev of mmrEvents) {
    if (!uniqueByMatch.has(ev.matchId)) {
      uniqueByMatch.set(ev.matchId, ev);
    }
  }

  const eventsByDate = new Map<string, MmrEvent[]>();
  for (const ev of uniqueByMatch.values()) {
    const key = toLocalDateKey(ev.playedAt, timezone);
    if (!dateKeySet.has(key)) continue;
    const list = eventsByDate.get(key) ?? [];
    list.push(ev);
    eventsByDate.set(key, list);
  }

  // Deduplicate competitive non-remake matches by matchId and group by local date key
  const seenCompetitiveMatchIds = new Set<string>();
  const matchIdsByDate = new Map<string, Set<string>>();
  for (const m of matches) {
    if (m.queueId !== 'competitive') continue;
    const ev = uniqueByMatch.get(m.matchId);
    if (isRemakeMatch(m, ev?.rrDelta)) continue;
    if (seenCompetitiveMatchIds.has(m.matchId)) continue;
    seenCompetitiveMatchIds.add(m.matchId);
    const key = toLocalDateKey(m.startedAt, timezone);
    if (!dateKeySet.has(key)) continue;
    const set = matchIdsByDate.get(key) ?? new Set<string>();
    set.add(m.matchId);
    matchIdsByDate.set(key, set);
  }

  const days: DailyRrEntry[] = dateKeys.map((localDate) => {
    const isToday = localDate === todayLocalDate;
    if (isToday) {
      const hasTodayActivity = todaySummary.matchesCount > 0 || todaySummary.rrNet !== 0;
      return {
        localDate,
        isToday: true,
        rrNet: hasTodayActivity ? todaySummary.rrNet : null,
        matchesCount: todaySummary.matchesCount,
      };
    }

    const dayEvents = (eventsByDate.get(localDate) ?? []).sort(
      (a, b) => new Date(a.playedAt).getTime() - new Date(b.playedAt).getTime(),
    );

    const dayMatchIds = new Set<string>(matchIdsByDate.get(localDate));
    for (const ev of dayEvents) {
      dayMatchIds.add(ev.matchId);
    }

    if (dayEvents.length === 0) {
      return {
        localDate,
        isToday: false,
        rrNet: null,
        matchesCount: dayMatchIds.size,
      };
    }

    return {
      localDate,
      isToday: false,
      rrNet: computePastDayRrNet(dayEvents),
      matchesCount: dayMatchIds.size,
    };
  });

  let hasAnyData = false;
  let totalRrNet = 0;
  let totalMatchesCount = 0;

  for (const day of days) {
    totalMatchesCount += day.matchesCount;
    if (day.rrNet !== null) {
      hasAnyData = true;
      totalRrNet += day.rrNet;
    }
  }

  return {
    timezone,
    days,
    totalRrNet: hasAnyData ? totalRrNet : null,
    totalMatchesCount,
  };
}
