import type { CombatMetrics, MatchPlayerRecord, StreakInfo } from './types';

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Single remake rule, shared by the provider mapper and every read path.
 * <=3 rounds (1-0 to 2-1) is always a remake. 4-5 rounds is a remake only without an RR change
 * (or while the delta is still unknown), so a known delta overrides the flag set by the mapper.
 */
export function isRemakeMatch(match: Pick<MatchPlayerRecord, 'isRemake' | 'roundsPlayed'>, rrDelta?: number | null): boolean {
  if (match.roundsPlayed <= 3) return true;
  if (match.roundsPlayed <= 5) return rrDelta === undefined || rrDelta === null || rrDelta === 0;
  return match.isRemake;
}

export function computeSingleMatchMetrics(match: MatchPlayerRecord): {
  kd: number | null;
  acs: number | null;
  hsPct: number | null;
  adr: number | null;
  damageDeltaPerRound: number | null;
} {
  const kd = match.deaths === 0 ? roundTo(match.kills, 2) : roundTo(match.kills / match.deaths, 2);
  const acs = match.roundsPlayed > 0 ? roundTo(match.score / match.roundsPlayed, 1) : null;
  const totalShots = match.headshots + match.bodyshots + match.legshots;
  const hsPct = totalShots > 0 ? roundTo((match.headshots / totalShots) * 100, 1) : null;
  const adr = match.roundsPlayed > 0 ? roundTo(match.damageDealt / match.roundsPlayed, 1) : null;
  const damageDeltaPerRound =
    match.roundsPlayed > 0
      ? roundTo((match.damageDealt - match.damageReceived) / match.roundsPlayed, 1)
      : null;

  return { kd, acs, hsPct, adr, damageDeltaPerRound };
}

export function computeCombatMetrics(matches: MatchPlayerRecord[]): CombatMetrics {
  const valid = matches.filter((m) => !m.isRemake);
  if (valid.length === 0) {
    return {
      matchesCount: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      winRate: null,
      kd: null,
      kda: null,
      acs: null,
      hsPct: null,
      adr: null,
      damageDeltaPerRound: null,
    };
  }

  let wins = 0;
  let losses = 0;
  let draws = 0;
  let totalKills = 0;
  let totalDeaths = 0;
  let totalAssists = 0;
  let totalScore = 0;
  let totalRounds = 0;
  let totalHeadshots = 0;
  let totalBodyshots = 0;
  let totalLegshots = 0;
  let totalDamageDealt = 0;
  let totalDamageReceived = 0;

  for (const m of valid) {
    if (m.isDraw) {
      draws += 1;
    } else if (m.won) {
      wins += 1;
    } else {
      losses += 1;
    }

    totalKills += m.kills;
    totalDeaths += m.deaths;
    totalAssists += m.assists;
    totalScore += m.score;
    totalRounds += m.roundsPlayed;
    totalHeadshots += m.headshots;
    totalBodyshots += m.bodyshots;
    totalLegshots += m.legshots;
    totalDamageDealt += m.damageDealt;
    totalDamageReceived += m.damageReceived;
  }

  const decided = wins + losses;
  const winRate = decided > 0 ? roundTo((wins / decided) * 100, 1) : null;
  const kd = totalDeaths === 0 ? roundTo(totalKills, 2) : roundTo(totalKills / totalDeaths, 2);
  const kda = roundTo((totalKills + totalAssists) / Math.max(1, totalDeaths), 2);
  const acs = totalRounds > 0 ? roundTo(totalScore / totalRounds, 1) : null;
  const totalShots = totalHeadshots + totalBodyshots + totalLegshots;
  const hsPct = totalShots > 0 ? roundTo((totalHeadshots / totalShots) * 100, 1) : null;
  const adr = totalRounds > 0 ? roundTo(totalDamageDealt / totalRounds, 1) : null;
  const damageDeltaPerRound =
    totalRounds > 0 ? roundTo((totalDamageDealt - totalDamageReceived) / totalRounds, 1) : null;

  return {
    matchesCount: valid.length,
    wins,
    losses,
    draws,
    winRate,
    kd,
    kda,
    acs,
    hsPct,
    adr,
    damageDeltaPerRound,
  };
}

export function computeStreak(matchesDesc: MatchPlayerRecord[]): StreakInfo {
  const decided = matchesDesc
    .filter((m) => !m.isRemake && !m.isDraw)
    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());

  const first = decided[0];
  if (!first) return { type: 'none', count: 0 };

  const targetWon = first.won;
  let count = 0;
  for (const m of decided) {
    if (m.won === targetWon) {
      count += 1;
    } else {
      break;
    }
  }

  return {
    type: targetWon ? 'win' : 'loss',
    count,
  };
}
