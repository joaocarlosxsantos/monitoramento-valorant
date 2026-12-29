import { computeCombatMetrics, computeSingleMatchMetrics, isRemakeMatch } from './metrics';
import { DEFAULT_TIMEZONE, isValidTimezone, toLocalDateKey } from './timezone';
import type {
  BestAgentByMapSummary,
  BestAgentOnMap,
  MapBestAgentEntry,
  MatchPlayerRecord,
  MmrEvent,
  PersonalRecordItem,
  PersonalRecordsSummary,
} from './types';

export const MIN_MATCHES_FOR_BEST_AGENT = 3;
export const MIN_ROUNDS_FOR_HS_RECORD = 10;

export function selectValidCompetitiveMatches(
  matches: MatchPlayerRecord[],
  mmrEvents?: MmrEvent[],
): MatchPlayerRecord[] {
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
    // Normalize isRemake=false after reconciliation so downstream combat metrics never re-drop valid surrenders.
    uniqueMatches.set(
      match.matchId,
      match.isRemake ? { ...match, isRemake: false } : match,
    );
  }

  return Array.from(uniqueMatches.values());
}

function compareBestAgents(a: BestAgentOnMap, b: BestAgentOnMap): number {
  const winRateDiff = (b.winRate ?? -1) - (a.winRate ?? -1);
  if (winRateDiff !== 0) return winRateDiff;

  const acsDiff = (b.acs ?? -1) - (a.acs ?? -1);
  if (acsDiff !== 0) return acsDiff;

  if (b.matchesCount !== a.matchesCount) return b.matchesCount - a.matchesCount;

  return a.agentName.localeCompare(b.agentName, 'pt-BR', { sensitivity: 'base' });
}

export function buildBestAgentByMap(
  matches: MatchPlayerRecord[],
  mmrEvents?: MmrEvent[],
): BestAgentByMapSummary {
  const valid = selectValidCompetitiveMatches(matches, mmrEvents);
  const byMapGrouped = new Map<string, MatchPlayerRecord[]>();

  for (const match of valid) {
    const existing = byMapGrouped.get(match.mapName);
    if (existing) {
      existing.push(match);
    } else {
      byMapGrouped.set(match.mapName, [match]);
    }
  }

  const byMap: Record<string, MapBestAgentEntry> = {};

  for (const [mapName, mapMatches] of byMapGrouped.entries()) {
    const byAgent = new Map<string, MatchPlayerRecord[]>();
    for (const match of mapMatches) {
      const existing = byAgent.get(match.agentName);
      if (existing) {
        existing.push(match);
      } else {
        byAgent.set(match.agentName, [match]);
      }
    }

    const candidates: BestAgentOnMap[] = [];
    for (const [agentName, agentMatches] of byAgent.entries()) {
      if (agentMatches.length < MIN_MATCHES_FOR_BEST_AGENT) continue;
      const combat = computeCombatMetrics(agentMatches);
      const icon = agentMatches.find((m) => m.agentIconUrl)?.agentIconUrl ?? null;
      candidates.push({
        agentName,
        agentIconUrl: icon,
        matchesCount: combat.matchesCount,
        wins: combat.wins,
        losses: combat.losses,
        draws: combat.draws,
        winRate: combat.winRate,
        acs: combat.acs,
      });
    }

    const bestAgent = candidates.sort(compareBestAgents)[0] ?? null;

    byMap[mapName] = {
      mapName,
      totalMapMatches: mapMatches.length,
      bestAgent,
      isSmallSample: bestAgent === null,
    };
  }

  return {
    analyzedMatchesCount: valid.length,
    minMatches: MIN_MATCHES_FOR_BEST_AGENT,
    byMap,
  };
}

function toRecordItem(
  value: number,
  match: MatchPlayerRecord,
  timeZone: string,
): PersonalRecordItem {
  return {
    value,
    mapName: match.mapName,
    agentName: match.agentName,
    playedAt: match.startedAt,
    localDate: toLocalDateKey(match.startedAt, timeZone),
    matchId: match.matchId,
  };
}

function isMoreRecentMatch(candidate: MatchPlayerRecord, current: MatchPlayerRecord): boolean {
  const diff = new Date(candidate.startedAt).getTime() - new Date(current.startedAt).getTime();
  if (diff !== 0) return diff > 0;
  return candidate.matchId.localeCompare(current.matchId) > 0;
}

export function buildPersonalRecords(
  matches: MatchPlayerRecord[],
  timeZone: string,
  mmrEvents?: MmrEvent[],
): PersonalRecordsSummary {
  const safeTz = isValidTimezone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const valid = selectValidCompetitiveMatches(matches, mmrEvents);

  if (valid.length === 0) {
    return {
      analyzedMatchesCount: 0,
      timezone: safeTz,
      mostKills: null,
      highestAcs: null,
      highestHsPct: null,
      longestWinStreak: null,
    };
  }

  let bestKills: { match: MatchPlayerRecord; kills: number; acs: number } | null = null;
  let bestAcs: { match: MatchPlayerRecord; acs: number; kills: number } | null = null;
  let bestHs: { match: MatchPlayerRecord; hsPct: number; headshots: number; rounds: number } | null =
    null;

  for (const match of valid) {
    const single = computeSingleMatchMetrics(match);
    const acsForTie = single.acs ?? -1;

    // 1. Most kills
    if (
      !bestKills ||
      match.kills > bestKills.kills ||
      (match.kills === bestKills.kills && acsForTie > bestKills.acs) ||
      (match.kills === bestKills.kills &&
        acsForTie === bestKills.acs &&
        isMoreRecentMatch(match, bestKills.match))
    ) {
      bestKills = { match, kills: match.kills, acs: acsForTie };
    }

    // 2. Highest ACS
    if (single.acs !== null) {
      if (
        !bestAcs ||
        single.acs > bestAcs.acs ||
        (single.acs === bestAcs.acs && match.kills > bestAcs.kills) ||
        (single.acs === bestAcs.acs &&
          match.kills === bestAcs.kills &&
          isMoreRecentMatch(match, bestAcs.match))
      ) {
        bestAcs = { match, acs: single.acs, kills: match.kills };
      }
    }

    // 3. Highest HS% (min 10 rounds)
    if (match.roundsPlayed >= MIN_ROUNDS_FOR_HS_RECORD && single.hsPct !== null) {
      if (
        !bestHs ||
        single.hsPct > bestHs.hsPct ||
        (single.hsPct === bestHs.hsPct && match.headshots > bestHs.headshots) ||
        (single.hsPct === bestHs.hsPct &&
          match.headshots === bestHs.headshots &&
          match.roundsPlayed > bestHs.rounds) ||
        (single.hsPct === bestHs.hsPct &&
          match.headshots === bestHs.headshots &&
          match.roundsPlayed === bestHs.rounds &&
          isMoreRecentMatch(match, bestHs.match))
      ) {
        bestHs = {
          match,
          hsPct: single.hsPct,
          headshots: match.headshots,
          rounds: match.roundsPlayed,
        };
      }
    }
  }

  // 4. Longest win streak (chronological, draws ignored to match computeStreak)
  const chronological = [...valid].sort((a, b) => {
    const diff = new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime();
    if (diff !== 0) return diff;
    return a.matchId.localeCompare(b.matchId);
  });

  let currentStreak = 0;
  let longestCount = 0;
  let longestEndMatch: MatchPlayerRecord | null = null;

  for (const match of chronological) {
    if (match.isDraw) continue;
    if (match.won) {
      currentStreak += 1;
      if (currentStreak >= longestCount) {
        longestCount = currentStreak;
        longestEndMatch = match;
      }
    } else {
      currentStreak = 0;
    }
  }

  return {
    analyzedMatchesCount: valid.length,
    timezone: safeTz,
    mostKills: bestKills ? toRecordItem(bestKills.kills, bestKills.match, safeTz) : null,
    highestAcs: bestAcs ? toRecordItem(bestAcs.acs, bestAcs.match, safeTz) : null,
    highestHsPct: bestHs ? toRecordItem(bestHs.hsPct, bestHs.match, safeTz) : null,
    longestWinStreak:
      longestEndMatch && longestCount > 0
        ? toRecordItem(longestCount, longestEndMatch, safeTz)
        : null,
  };
}
