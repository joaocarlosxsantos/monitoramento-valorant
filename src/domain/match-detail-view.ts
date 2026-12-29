import type {
  MatchDetail,
  MatchDetailPlayer,
  MatchDetailPlayerEconomy,
  MatchDetailPlayerRoundImpact,
  MatchDetailRoundClutch,
  MatchDetailRoundDefuse,
  MatchDetailRoundFirstBlood,
  MatchDetailRoundPlant,
  Region,
  RoundOutcomeType,
} from './types';

export interface McpMatchDetailPlayer {
  riotId: string;
  name: string;
  tag: string;
  team: 'Red' | 'Blue';
  agentName: string;
  tierId: number | null;
  tierName: string | null;
  inSameParty: boolean | null;
  kills: number;
  deaths: number;
  assists: number;
  kda: string;
  kd: number | null;
  score: number;
  acs: number | null;
  hsPct: number | null;
  adr: number | null;
  damageDealt: number | null;
  damageReceived: number | null;
  damageDeltaPerRound: number | null;
  economy: MatchDetailPlayerEconomy | null;
  roundImpact: MatchDetailPlayerRoundImpact | null;
}

export interface McpMatchDetailRound {
  roundNumber: number;
  winningTeam: 'Red' | 'Blue' | null;
  wonByTargetTeam: boolean | null;
  outcome: RoundOutcomeType;
  rawResult: string | null;
  plant: MatchDetailRoundPlant | null;
  defuse: MatchDetailRoundDefuse | null;
  firstBlood: MatchDetailRoundFirstBlood | null;
  killsCount: number | null;
  clutch: MatchDetailRoundClutch | null;
  targetPlayerKills: number | null;
  targetPlayerDied: boolean | null;
}

export type McpMatchDetailPerspective =
  | {
      found: true;
      riotId: string;
      team: 'Red' | 'Blue';
      result: 'win' | 'loss' | 'draw';
      roundsWon: number;
      roundsLost: number;
      scoreLine: string;
    }
  | {
      found: false;
      query: string;
      note: string;
    };

export interface McpMatchDetailOutput {
  matchId: string;
  region: Region;
  available: boolean;
  isIncomplete: boolean;
  mapName: string;
  queueId: string | null;
  queueName: string | null;
  startedAt: string | null;
  durationMs: number | null;
  roundsPlayed: number;
  teams: Array<{
    team: 'Red' | 'Blue';
    side: 'ally' | 'opponent' | null;
    won: boolean;
    roundsWon: number;
    roundsLost: number;
  }>;
  perspective: McpMatchDetailPerspective | null;
  player: McpMatchDetailPlayer | null;
  teammates: McpMatchDetailPlayer[];
  opponents: McpMatchDetailPlayer[];
  playersByTeam: {
    Red: McpMatchDetailPlayer[];
    Blue: McpMatchDetailPlayer[];
  };
  roundsIncluded: boolean;
  rounds: McpMatchDetailRound[];
}

export interface MatchDetailTargetQuery {
  puuid?: string;
  name?: string;
  tag?: string;
  queryLabel?: string;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function formatRiotId(name: string, tag: string): string {
  if (name && tag) return `${name}#${tag}`;
  return name || 'Desconhecido';
}

function computeKd(kills: number, deaths: number): number | null {
  if (deaths > 0) return roundTo(kills / deaths, 2);
  if (kills > 0) return roundTo(kills, 2);
  return null;
}

function sortByAcsDesc(a: MatchDetailPlayer, b: MatchDetailPlayer): number {
  const acsDiff = (b.acs ?? -1) - (a.acs ?? -1);
  if (acsDiff !== 0) return acsDiff;
  if (b.kills !== a.kills) return b.kills - a.kills;
  return a.deaths - b.deaths;
}

function findTargetPlayer(
  players: MatchDetailPlayer[],
  target: MatchDetailTargetQuery,
): MatchDetailPlayer | null {
  const targetPuuid = target.puuid?.trim().toLowerCase();
  if (targetPuuid) {
    const byPuuid = players.find((p) => p.puuid.trim().toLowerCase() === targetPuuid);
    if (byPuuid) return byPuuid;
  }

  const targetName = target.name?.trim().toLowerCase();
  const targetTag = target.tag?.trim().toLowerCase();
  if (targetName && targetTag) {
    const byRiotId = players.find(
      (p) =>
        p.name.trim().toLowerCase() === targetName &&
        p.tag.trim().toLowerCase() === targetTag,
    );
    if (byRiotId) return byRiotId;
  }

  return null;
}

function toMcpPlayer(
  p: MatchDetailPlayer,
  targetPlayer: MatchDetailPlayer | null,
): McpMatchDetailPlayer {
  let inSameParty: boolean | null = null;
  if (targetPlayer) {
    const targetPartyId = targetPlayer.partyId?.trim().toLowerCase() ?? '';
    if (targetPartyId.length > 0) {
      if (p.puuid.trim().toLowerCase() === targetPlayer.puuid.trim().toLowerCase()) {
        inSameParty = true;
      } else if (p.team === targetPlayer.team) {
        const memberPartyId = p.partyId?.trim().toLowerCase() ?? '';
        inSameParty = memberPartyId.length > 0 && memberPartyId === targetPartyId;
      } else {
        inSameParty = false;
      }
    }
  }

  return {
    riotId: formatRiotId(p.name, p.tag),
    name: p.name,
    tag: p.tag,
    team: p.team,
    agentName: p.agentName,
    tierId: p.tierId,
    tierName: p.tierName ?? null,
    inSameParty,
    kills: p.kills,
    deaths: p.deaths,
    assists: p.assists,
    kda: `${p.kills}/${p.deaths}/${p.assists}`,
    kd: p.kd ?? computeKd(p.kills, p.deaths),
    score: p.score,
    acs: p.acs,
    hsPct: p.hsPct,
    adr: p.adr,
    damageDealt: p.damageDealt ?? null,
    damageReceived: p.damageReceived ?? null,
    damageDeltaPerRound: p.damageDeltaPerRound ?? null,
    economy: p.economy ?? null,
    roundImpact: p.roundImpact ?? null,
  };
}

/**
 * Remove campos estritamente internos (partyId, killsByPuuid, diedPuuids)
 * antes de expor MatchDetail na API HTTP pública.
 */
export function sanitizePublicMatchDetail(detail: MatchDetail): MatchDetail {
  return {
    ...detail,
    players: detail.players.map((p) => {
      const rest = { ...p };
      delete rest.partyId;
      return rest;
    }),
    rounds: detail.rounds.map((r) => {
      const rest = { ...r };
      delete rest.killsByPuuid;
      delete rest.diedPuuids;
      return rest;
    }),
  };
}

export function buildMcpMatchDetailView(input: {
  detail: MatchDetail;
  target?: MatchDetailTargetQuery | null;
  includeRounds?: boolean;
}): McpMatchDetailOutput {
  const { detail, target } = input;
  const includeRounds = input.includeRounds !== false;

  const hasTargetQuery = Boolean(
    target && (target.puuid?.trim() || (target.name?.trim() && target.tag?.trim())),
  );
  const targetPlayer = hasTargetQuery && target ? findTargetPlayer(detail.players, target) : null;
  const targetPuuidLower = targetPlayer?.puuid.trim().toLowerCase() ?? null;
  const targetTeam = targetPlayer?.team ?? null;

  let perspective: McpMatchDetailPerspective | null = null;
  if (hasTargetQuery) {
    if (targetPlayer && targetTeam) {
      const teamInfo = detail.teams.find((t) => t.team === targetTeam);
      const roundsWon = teamInfo?.roundsWon ?? 0;
      const roundsLost = teamInfo?.roundsLost ?? 0;
      const isDraw =
        teamInfo !== undefined && !teamInfo.won && roundsWon === roundsLost && detail.roundsPlayed > 0;
      const result: 'win' | 'loss' | 'draw' = isDraw
        ? 'draw'
        : teamInfo?.won
          ? 'win'
          : 'loss';

      perspective = {
        found: true,
        riotId: formatRiotId(targetPlayer.name, targetPlayer.tag),
        team: targetTeam,
        result,
        roundsWon,
        roundsLost,
        scoreLine: `${roundsWon}-${roundsLost}`,
      };
    } else {
      const queryLabel =
        target?.queryLabel ??
        (target?.name && target?.tag
          ? `${target.name}#${target.tag}`
          : target?.puuid ?? 'desconhecido');
      perspective = {
        found: false,
        query: queryLabel,
        note: 'Jogador não encontrado entre os participantes desta partida.',
      };
    }
  }

  const sortedPlayers = [...detail.players].sort(sortByAcsDesc);
  const redPlayers = sortedPlayers
    .filter((p) => p.team === 'Red')
    .map((p) => toMcpPlayer(p, targetPlayer));
  const bluePlayers = sortedPlayers
    .filter((p) => p.team === 'Blue')
    .map((p) => toMcpPlayer(p, targetPlayer));

  const player = targetPlayer ? toMcpPlayer(targetPlayer, targetPlayer) : null;
  const teammates =
    targetPlayer && targetTeam
      ? sortedPlayers
          .filter(
            (p) =>
              p.team === targetTeam &&
              p.puuid.trim().toLowerCase() !== targetPuuidLower,
          )
          .map((p) => toMcpPlayer(p, targetPlayer))
      : [];
  const opponents =
    targetPlayer && targetTeam
      ? sortedPlayers
          .filter((p) => p.team !== targetTeam)
          .map((p) => toMcpPlayer(p, targetPlayer))
      : [];

  const teams = detail.teams.map((t) => ({
    team: t.team,
    side: targetTeam ? ((t.team === targetTeam ? 'ally' : 'opponent') as 'ally' | 'opponent') : null,
    won: t.won,
    roundsWon: t.roundsWon,
    roundsLost: t.roundsLost,
  }));

  const rounds: McpMatchDetailRound[] = includeRounds
    ? detail.rounds.map((r) => {
        const wonByTargetTeam =
          targetTeam !== null && r.winningTeam !== null ? r.winningTeam === targetTeam : null;
        const hasKillTracking = r.killsByPuuid !== undefined;
        const targetPlayerKills =
          targetPuuidLower !== null && hasKillTracking
            ? (r.killsByPuuid![targetPuuidLower] ?? 0)
            : null;
        const targetPlayerDied =
          targetPuuidLower !== null && r.diedPuuids !== undefined
            ? r.diedPuuids.includes(targetPuuidLower)
            : null;

        return {
          roundNumber: r.roundNumber,
          winningTeam: r.winningTeam,
          wonByTargetTeam,
          outcome: r.outcome,
          rawResult: r.rawResult,
          plant: r.plant ?? null,
          defuse: r.defuse ?? null,
          firstBlood: r.firstBlood ?? null,
          killsCount: r.killsCount ?? null,
          clutch: r.clutch ?? null,
          targetPlayerKills,
          targetPlayerDied,
        };
      })
    : [];

  return {
    matchId: detail.matchId,
    region: detail.region,
    available: detail.available,
    isIncomplete: detail.isIncomplete,
    mapName: detail.mapName,
    queueId: detail.queueId ?? null,
    queueName: detail.queueName ?? null,
    startedAt: detail.startedAt ?? null,
    durationMs: detail.durationMs ?? null,
    roundsPlayed: detail.roundsPlayed,
    teams,
    perspective,
    player,
    teammates,
    opponents,
    playersByTeam: {
      Red: redPlayers,
      Blue: bluePlayers,
    },
    roundsIncluded: includeRounds,
    rounds,
  };
}
