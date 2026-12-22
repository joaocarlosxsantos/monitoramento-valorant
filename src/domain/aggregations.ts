import { computeCombatMetrics, computeSingleMatchMetrics, isRemakeMatch } from './metrics';
import { getTodayLocalDate, toLocalDateKey, toLocalTimeLabel } from './timezone';
import type {
  AgentPerformance,
  MapPerformance,
  MatchHistoryItem,
  MatchPlayerRecord,
  MmrEvent,
  RrHistoryPoint,
} from './types';

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function aggregateByAgent(matches: MatchPlayerRecord[]): AgentPerformance[] {
  const valid = matches.filter((m) => !m.isRemake);
  const grouped = new Map<string, MatchPlayerRecord[]>();

  for (const m of valid) {
    const existing = grouped.get(m.agentName);
    if (existing) {
      existing.push(m);
    } else {
      grouped.set(m.agentName, [m]);
    }
  }

  const results: AgentPerformance[] = [];
  for (const [agentName, list] of grouped.entries()) {
    const metrics = computeCombatMetrics(list);
    const totalKills = list.reduce((sum, m) => sum + m.kills, 0);
    const totalDeaths = list.reduce((sum, m) => sum + m.deaths, 0);
    const totalAssists = list.reduce((sum, m) => sum + m.assists, 0);
    const icon = list.find((m) => m.agentIconUrl)?.agentIconUrl ?? null;

    results.push({
      agentName,
      agentIconUrl: icon,
      ...metrics,
      avgKills: list.length > 0 ? roundTo(totalKills / list.length, 1) : null,
      avgDeaths: list.length > 0 ? roundTo(totalDeaths / list.length, 1) : null,
      avgAssists: list.length > 0 ? roundTo(totalAssists / list.length, 1) : null,
    });
  }

  return results.sort((a, b) => {
    if (b.matchesCount !== a.matchesCount) return b.matchesCount - a.matchesCount;
    return (b.winRate ?? -1) - (a.winRate ?? -1);
  });
}

export function aggregateByMap(matches: MatchPlayerRecord[]): MapPerformance[] {
  const valid = matches.filter((m) => !m.isRemake);
  const grouped = new Map<string, MatchPlayerRecord[]>();

  for (const m of valid) {
    const existing = grouped.get(m.mapName);
    if (existing) {
      existing.push(m);
    } else {
      grouped.set(m.mapName, [m]);
    }
  }

  const results: MapPerformance[] = [];
  for (const [mapName, list] of grouped.entries()) {
    const metrics = computeCombatMetrics(list);
    const totalWon = list.reduce((sum, m) => sum + m.roundsWon, 0);
    const totalLost = list.reduce((sum, m) => sum + m.roundsLost, 0);

    results.push({
      mapName,
      ...metrics,
      avgRoundsWon: list.length > 0 ? roundTo(totalWon / list.length, 1) : null,
      avgRoundsLost: list.length > 0 ? roundTo(totalLost / list.length, 1) : null,
    });
  }

  return results.sort((a, b) => {
    if (b.matchesCount !== a.matchesCount) return b.matchesCount - a.matchesCount;
    return (b.winRate ?? -1) - (a.winRate ?? -1);
  });
}

export function buildRrTimeline(
  mmrEvents: MmrEvent[],
  matches: MatchPlayerRecord[],
  timezone: string,
  now: Date = new Date(),
): RrHistoryPoint[] {
  const todayLocalDate = getTodayLocalDate(timezone, now);
  const matchById = new Map<string, MatchPlayerRecord>();
  for (const m of matches) {
    matchById.set(m.matchId, m);
  }

  return [...mmrEvents]
    .sort((a, b) => new Date(a.playedAt).getTime() - new Date(b.playedAt).getTime())
    .map((ev) => {
      const m = matchById.get(ev.matchId);
      const localDate = toLocalDateKey(ev.playedAt, timezone);
      const single = m ? computeSingleMatchMetrics(m) : null;

      let outcome: RrHistoryPoint['outcome'] = 'draw';
      if (m) {
        if (isRemakeMatch(m, ev.rrDelta)) outcome = 'remake';
        else if (m.isDraw) outcome = 'draw';
        else outcome = m.won ? 'win' : 'loss';
      } else if (ev.rrDelta > 0) {
        outcome = 'win';
      } else if (ev.rrDelta < 0) {
        outcome = 'loss';
      }

      return {
        matchId: ev.matchId,
        playedAt: ev.playedAt,
        localDate,
        localTimeLabel: toLocalTimeLabel(ev.playedAt, timezone),
        isToday: localDate === todayLocalDate,
        eloAfter: ev.eloAfter,
        rrAfter: ev.rrAfter,
        rrDelta: ev.rrDelta,
        tierId: ev.tierId,
        tierName: ev.tierName,
        mapName: m?.mapName ?? ev.mapName ?? 'Desconhecido',
        agentName: m?.agentName ?? null,
        scoreLine: m ? `${m.roundsWon} - ${m.roundsLost}` : null,
        outcome,
        kd: single?.kd ?? null,
        acs: single?.acs ?? null,
      };
    });
}

export function buildMatchHistoryItems(
  matches: MatchPlayerRecord[],
  mmrEvents: MmrEvent[],
  timezone: string,
  now: Date = new Date(),
): MatchHistoryItem[] {
  const todayLocalDate = getTodayLocalDate(timezone, now);
  const eventByMatchId = new Map<string, MmrEvent>();
  for (const ev of mmrEvents) {
    eventByMatchId.set(ev.matchId, ev);
  }

  return [...matches]
    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
    .map((m) => {
      const ev = eventByMatchId.get(m.matchId);
      const remake = isRemakeMatch(m, ev?.rrDelta);
      const localDate = toLocalDateKey(m.startedAt, timezone);
      const single = computeSingleMatchMetrics(m);

      return {
        matchId: m.matchId,
        playedAt: m.startedAt,
        localDate,
        localTimeLabel: toLocalTimeLabel(m.startedAt, timezone),
        isToday: localDate === todayLocalDate,
        queueId: m.queueId,
        mapName: m.mapName,
        agentName: m.agentName,
        agentIconUrl: m.agentIconUrl,
        won: m.won,
        isDraw: m.isDraw,
        isRemake: remake,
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
}
