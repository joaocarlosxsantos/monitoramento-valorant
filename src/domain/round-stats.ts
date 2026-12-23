import { isRemakeMatch } from './metrics';
import type {
  MatchPlayerRecord,
  MatchRoundStats,
  MmrEvent,
  RoundStatsSummary,
  WeaponKillStat,
} from './types';

const TRADE_WINDOW_MS = 5000;
const TOP_WEAPONS_LIMIT = 5;

export interface RoundStatsPlayerInput {
  puuid: string;
  team_id: string;
}

export interface RoundStatsKillInput {
  round?: number | null;
  time_in_round_in_ms?: number | null;
  killer?: {
    puuid?: string | null;
    team?: string | null;
  } | null;
  victim?: {
    puuid?: string | null;
    team?: string | null;
  } | null;
  assistants?: Array<{
    puuid?: string | null;
  }> | null;
  weapon?: {
    id?: string | null;
    name?: string | null;
    type?: string | null;
  } | null;
}

export interface RoundStatsRoundInput {
  id?: number | null;
  winning_team?: string | null;
  result?: string | null;
  plant?: {
    player?: {
      puuid?: string | null;
    } | null;
  } | null;
  defuse?: {
    player?: {
      puuid?: string | null;
    } | null;
  } | null;
}

export interface RoundStatsMatchInput {
  players: RoundStatsPlayerInput[];
  kills?: RoundStatsKillInput[] | null;
  rounds?: RoundStatsRoundInput[] | null;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function normalizeId(raw: string | null | undefined): string {
  return raw?.trim().toLowerCase() ?? '';
}

function normalizeTeam(raw: string | null | undefined): 'Red' | 'Blue' | null {
  const lowered = raw?.trim().toLowerCase();
  if (lowered === 'red') return 'Red';
  if (lowered === 'blue') return 'Blue';
  return null;
}

export function extractMatchRoundStats(
  input: RoundStatsMatchInput,
  targetPuuid: string,
): MatchRoundStats | null {
  const targetId = normalizeId(targetPuuid);
  if (!targetId) return null;

  const rounds = input.rounds ?? [];
  if (rounds.length === 0) return null;

  const teamByPuuid = new Map<string, 'Red' | 'Blue'>();
  const initialRed: string[] = [];
  const initialBlue: string[] = [];

  for (const player of input.players) {
    const pid = normalizeId(player.puuid);
    const team = normalizeTeam(player.team_id);
    if (!pid || !team) continue;
    if (!teamByPuuid.has(pid)) {
      teamByPuuid.set(pid, team);
      if (team === 'Red') initialRed.push(pid);
      else initialBlue.push(pid);
    }
  }

  const targetTeam = teamByPuuid.get(targetId);
  if (!targetTeam) return null;

  const killsByRound = new Map<number, RoundStatsKillInput[]>();
  for (const kill of input.kills ?? []) {
    if (typeof kill.round !== 'number' || !Number.isInteger(kill.round) || kill.round < 0) {
      continue;
    }
    const list = killsByRound.get(kill.round);
    if (list) {
      list.push(kill);
    } else {
      killsByRound.set(kill.round, [kill]);
    }
  }

  for (const list of killsByRound.values()) {
    list.sort(
      (a, b) =>
        (a.time_in_round_in_ms ?? Number.MAX_SAFE_INTEGER) -
        (b.time_in_round_in_ms ?? Number.MAX_SAFE_INTEGER),
    );
  }

  let firstBloods = 0;
  let firstDeaths = 0;
  let kastRounds = 0;
  let clutchesWon = 0;
  let clutchesAttempted = 0;
  let plants = 0;
  let defuses = 0;
  const weaponKills: Record<string, number> = {};

  for (let idx = 0; idx < rounds.length; idx++) {
    const round = rounds[idx]!;
    const roundId =
      typeof round.id === 'number' && Number.isInteger(round.id) && round.id >= 0 ? round.id : idx;
    const roundKills = killsByRound.get(roundId) ?? [];

    // 1. First Blood / First Death (ignore suicide and same-team kills)
    for (const kill of roundKills) {
      const killerId = normalizeId(kill.killer?.puuid);
      const victimId = normalizeId(kill.victim?.puuid);
      if (!killerId || !victimId || killerId === victimId) continue;

      const killerTeam = normalizeTeam(kill.killer?.team) ?? teamByPuuid.get(killerId) ?? null;
      const victimTeam = normalizeTeam(kill.victim?.team) ?? teamByPuuid.get(victimId) ?? null;
      if (killerTeam && victimTeam && killerTeam === victimTeam) continue;

      if (killerId === targetId) firstBloods += 1;
      else if (victimId === targetId) firstDeaths += 1;
      break;
    }

    // 2. KAST (Kill, Assist, Survived, Traded within 5000ms) + Weapon Kills
    let hasKill = false;
    let hasAssist = false;
    const targetDeaths: Array<{ killerId: string; timeMs: number | null }> = [];

    for (const kill of roundKills) {
      const killerId = normalizeId(kill.killer?.puuid);
      const victimId = normalizeId(kill.victim?.puuid);
      const killerTeam = normalizeTeam(kill.killer?.team) ?? teamByPuuid.get(killerId) ?? null;
      const victimTeam = normalizeTeam(kill.victim?.team) ?? teamByPuuid.get(victimId) ?? null;
      const isEnemyKill =
        Boolean(killerId) &&
        Boolean(victimId) &&
        killerId !== victimId &&
        !(killerTeam && victimTeam && killerTeam === victimTeam);

      if (isEnemyKill && killerId === targetId && victimTeam !== targetTeam) {
        hasKill = true;
        const weaponName = kill.weapon?.name?.trim() ?? '';
        if (weaponName.length > 0) {
          weaponKills[weaponName] = (weaponKills[weaponName] ?? 0) + 1;
        }
      }

      if (
        !hasAssist &&
        isEnemyKill &&
        victimTeam !== targetTeam &&
        Array.isArray(kill.assistants) &&
        kill.assistants.some((a) => normalizeId(a.puuid) === targetId)
      ) {
        hasAssist = true;
      }

      if (victimId === targetId) {
        targetDeaths.push({
          killerId,
          timeMs: typeof kill.time_in_round_in_ms === 'number' ? kill.time_in_round_in_ms : null,
        });
      }
    }

    const survived = targetDeaths.length === 0;
    let traded = false;

    if (!hasKill && !hasAssist && !survived) {
      for (const death of targetDeaths) {
        if (!death.killerId || death.killerId === targetId || death.timeMs === null) continue;
        const wasTraded = roundKills.some((kill) => {
          const tradeVictimId = normalizeId(kill.victim?.puuid);
          if (tradeVictimId !== death.killerId) return false;
          const tradeKillerId = normalizeId(kill.killer?.puuid);
          if (!tradeKillerId || tradeKillerId === death.killerId) return false;
          const tradeKillerTeam =
            normalizeTeam(kill.killer?.team) ?? teamByPuuid.get(tradeKillerId) ?? null;
          if (tradeKillerTeam !== targetTeam) return false;
          if (typeof kill.time_in_round_in_ms !== 'number') return false;
          const delta = kill.time_in_round_in_ms - death.timeMs!;
          return delta >= 0 && delta <= TRADE_WINDOW_MS;
        });
        if (wasTraded) {
          traded = true;
          break;
        }
      }
    }

    if (hasKill || hasAssist || survived || traded) {
      kastRounds += 1;
    }

    // 3. Clutch (1vN)
    const aliveTarget = new Set(targetTeam === 'Red' ? initialRed : initialBlue);
    const aliveEnemy = new Set(targetTeam === 'Red' ? initialBlue : initialRed);
    let clutchAttemptedInRound = false;

    for (const kill of roundKills) {
      const victimId = normalizeId(kill.victim?.puuid);
      if (!victimId) continue;
      aliveTarget.delete(victimId);
      aliveEnemy.delete(victimId);

      if (
        !clutchAttemptedInRound &&
        aliveTarget.size === 1 &&
        aliveTarget.has(targetId) &&
        aliveEnemy.size >= 1
      ) {
        clutchAttemptedInRound = true;
      }
    }

    if (clutchAttemptedInRound) {
      clutchesAttempted += 1;
      if (normalizeTeam(round.winning_team) === targetTeam) {
        clutchesWon += 1;
      }
    }

    // 4. Plants / Defuses
    if (normalizeId(round.plant?.player?.puuid) === targetId) {
      plants += 1;
    }
    if (normalizeId(round.defuse?.player?.puuid) === targetId) {
      defuses += 1;
    }
  }

  return {
    roundsCount: rounds.length,
    firstBloods,
    firstDeaths,
    kastRounds,
    clutchesWon,
    clutchesAttempted,
    plants,
    defuses,
    weaponKills,
  };
}

export function buildRoundStatsSummary(
  matches: MatchPlayerRecord[],
  mmrEvents?: MmrEvent[],
): RoundStatsSummary {
  const rrDeltaByMatchId = new Map<string, number>();
  for (const ev of mmrEvents ?? []) {
    rrDeltaByMatchId.set(ev.matchId, ev.rrDelta);
  }

  const uniqueMatches = new Map<string, MatchRoundStats>();
  for (const match of matches) {
    if (match.queueId.toLowerCase() !== 'competitive') continue;
    if (isRemakeMatch(match, rrDeltaByMatchId.get(match.matchId))) continue;
    if (!match.roundStats || match.roundStats.roundsCount <= 0) continue;
    if (uniqueMatches.has(match.matchId)) continue;
    uniqueMatches.set(match.matchId, match.roundStats);
  }

  let totalRounds = 0;
  let kastRounds = 0;
  let firstBloods = 0;
  let firstDeaths = 0;
  let clutchesWon = 0;
  let clutchesAttempted = 0;
  let plants = 0;
  let defuses = 0;
  const weaponTotals = new Map<string, number>();
  let totalWeaponKills = 0;

  for (const rs of uniqueMatches.values()) {
    totalRounds += rs.roundsCount;
    kastRounds += rs.kastRounds;
    firstBloods += rs.firstBloods;
    firstDeaths += rs.firstDeaths;
    clutchesWon += rs.clutchesWon;
    clutchesAttempted += rs.clutchesAttempted;
    plants += rs.plants;
    defuses += rs.defuses;

    for (const [weaponName, kills] of Object.entries(rs.weaponKills)) {
      const cleanName = weaponName.trim();
      if (!cleanName || !Number.isFinite(kills) || kills <= 0) continue;
      weaponTotals.set(cleanName, (weaponTotals.get(cleanName) ?? 0) + kills);
      totalWeaponKills += kills;
    }
  }

  const topWeapons: WeaponKillStat[] = Array.from(weaponTotals.entries())
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0]);
    })
    .slice(0, TOP_WEAPONS_LIMIT)
    .map(([weaponName, kills]) => ({
      weaponName,
      kills,
      sharePct: totalWeaponKills > 0 ? roundTo((kills / totalWeaponKills) * 100, 1) : 0,
    }));

  const kastPct = totalRounds > 0 ? roundTo((kastRounds / totalRounds) * 100, 1) : null;
  const firstBloodRatePct =
    totalRounds > 0 ? roundTo((firstBloods / totalRounds) * 100, 1) : null;
  const fkFdRatio =
    firstDeaths > 0
      ? roundTo(firstBloods / firstDeaths, 2)
      : firstBloods > 0
        ? roundTo(firstBloods, 2)
        : null;
  const clutchWinRatePct =
    clutchesAttempted > 0 ? roundTo((clutchesWon / clutchesAttempted) * 100, 1) : null;

  return {
    analyzedMatchesCount: uniqueMatches.size,
    totalRounds,
    kastPct,
    firstBloods,
    firstDeaths,
    firstBloodRatePct,
    fkFdRatio,
    clutchesWon,
    clutchesAttempted,
    clutchWinRatePct,
    plants,
    defuses,
    topWeapons,
  };
}
