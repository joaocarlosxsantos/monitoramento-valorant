import { computeCombatMetrics, computeSingleMatchMetrics, computeStreak, isRemakeMatch } from './metrics';
import { getTodayLocalDate, toLocalDateKey, toLocalTimeLabel } from './timezone';
import type { MatchHistoryItem, MatchPlayerRecord, MmrEvent, TodaySummary } from './types';

export interface ComputeTodaySummaryInput {
  mmrEvents: MmrEvent[];
  matches: MatchPlayerRecord[];
  currentElo: number | null;
  timezone: string;
  now?: Date;
}

export function computeTodaySummary(input: ComputeTodaySummaryInput): TodaySummary {
  const { mmrEvents, matches, currentElo, timezone, now = new Date() } = input;
  const todayLocalDate = getTodayLocalDate(timezone, now);

  // Filter MMR events belonging to today in the target IANA timezone
  const todayEvents = mmrEvents
    .filter((ev) => toLocalDateKey(ev.playedAt, timezone) === todayLocalDate)
    .sort((a, b) => new Date(a.playedAt).getTime() - new Date(b.playedAt).getTime());

  const eventByMatchId = new Map<string, MmrEvent>();
  for (const ev of todayEvents) {
    eventByMatchId.set(ev.matchId, ev);
  }

  // Competitive matches played today (by match startedAt or linked to a today MMR event)
  const competitiveMatches = matches.filter((m) => m.queueId === 'competitive');
  const matchById = new Map<string, MatchPlayerRecord>();
  for (const m of competitiveMatches) {
    matchById.set(m.matchId, m);
  }

  const todayMatchesMap = new Map<string, MatchPlayerRecord>();
  for (const m of competitiveMatches) {
    if (toLocalDateKey(m.startedAt, timezone) === todayLocalDate || eventByMatchId.has(m.matchId)) {
      const ev = eventByMatchId.get(m.matchId);
      const remake = isRemakeMatch(m, ev?.rrDelta);
      todayMatchesMap.set(m.matchId, remake !== m.isRemake ? { ...m, isRemake: remake } : m);
    }
  }

  const todayMatches = Array.from(todayMatchesMap.values()).sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
  );

  let rrGained = 0;
  let rrLost = 0;

  for (const ev of todayEvents) {
    if (ev.rrDelta > 0) {
      rrGained += ev.rrDelta;
    } else if (ev.rrDelta < 0) {
      rrLost += Math.abs(ev.rrDelta);
    }
  }

  const firstEvent = todayEvents[0];
  const lastEvent = todayEvents[todayEvents.length - 1];
  // Gross deltas can miss elo changes (decay, penalties), so follow elo when today is a single act
  // and every match is placed (elo > 0). Otherwise fall back to the sum of today's deltas.
  // shortcut: a gap in stored history can anchor on a stale elo; detect gaps if history ever misses days.
  const sameAct = (ev: MmrEvent) =>
    firstEvent?.seasonId != null && ev.seasonId === firstEvent.seasonId && ev.eloAfter > 0;
  const beforeToday = mmrEvents
    .filter((ev) => toLocalDateKey(ev.playedAt, timezone) < todayLocalDate)
    .sort((a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime())[0];
  const previous = beforeToday && sameAct(beforeToday) ? beforeToday : undefined;
  const eloStartOfDay = previous ? previous.eloAfter : firstEvent ? firstEvent.eloAfter - firstEvent.rrDelta : currentElo;
  const eloEndOfDay = lastEvent ? lastEvent.eloAfter : currentElo;
  const rrNet =
    lastEvent && todayEvents.every(sameAct)
      ? lastEvent.eloAfter - (eloStartOfDay as number)
      : rrGained - rrLost;

  // Check if there are MMR events today whose detailed match stats haven't arrived yet
  const partialStats = todayEvents.some((ev) => !matchById.has(ev.matchId));

  const combat = computeCombatMetrics(todayMatches);
  const streak = computeStreak(todayMatches);

  // Events without match details still count as played; a known remake never does.
  const effectiveMatchesCount =
    combat.matchesCount + todayEvents.filter((ev) => !matchById.has(ev.matchId)).length;

  const matchItems: MatchHistoryItem[] = todayMatches.map((m) => {
    const ev = eventByMatchId.get(m.matchId);
    const single = computeSingleMatchMetrics(m);
    return {
      matchId: m.matchId,
      playedAt: m.startedAt,
      localDate: toLocalDateKey(m.startedAt, timezone),
      localTimeLabel: toLocalTimeLabel(m.startedAt, timezone),
      isToday: true,
      queueId: m.queueId,
      mapName: m.mapName,
      agentName: m.agentName,
      agentIconUrl: m.agentIconUrl,
      won: m.won,
      isDraw: m.isDraw,
      isRemake: m.isRemake,
      roundsWon: m.roundsWon,
      roundsLost: m.roundsLost,
      scoreLine: `${m.roundsWon} - ${m.roundsLost}`,
      kills: m.kills,
      deaths: m.deaths,
      assists: m.assists,
      kd: single.kd,
      acs: single.acs,
      hsPct: single.hsPct,
      adr: single.adr,
      damageDeltaPerRound: single.damageDeltaPerRound,
      rrDelta: ev ? ev.rrDelta : null,
      rrAfter: ev ? ev.rrAfter : null,
      eloAfter: ev ? ev.eloAfter : null,
      tierName: ev ? ev.tierName : null,
    };
  });

  return {
    localDate: todayLocalDate,
    timezone,
    ...combat,
    matchesCount: effectiveMatchesCount,
    rrGained,
    rrLost,
    rrNet,
    eloStartOfDay,
    eloEndOfDay,
    streak,
    partialStats,
    matches: matchItems,
  };
}
