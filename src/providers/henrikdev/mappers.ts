import { isRemakeMatch } from '@/domain/metrics';
import { getTierMeta } from '@/domain/ranks';
import { extractMatchRoundStats } from '@/domain/round-stats';
import type {
  AccountProfile,
  MatchDetail,
  MatchDetailPlayer,
  MatchDetailPlayerEconomy,
  MatchDetailRound,
  MatchDetailRoundClutch,
  MatchDetailRoundDefuse,
  MatchDetailRoundFirstBlood,
  MatchDetailRoundPlant,
  MatchDetailTeam,
  MatchPlayerRecord,
  MmrEvent,
  MmrSnapshot,
  PartyMember,
  Platform,
  Region,
  RoundOutcomeType,
} from '@/domain/types';
import { isAllowedAssetUrl, RegionSchema } from '@/domain/validators';
import type {
  HenrikAccountPayload,
  HenrikMatchesV4Payload,
  HenrikMatchV4Payload,
  HenrikMmrHistoryV2Payload,
  HenrikMmrV3Payload,
  HenrikStoredMmrHistoryV2Payload,
} from './schemas';

function normalizeRegion(raw: string | undefined, fallback: Region = 'br'): Region {
  const parsed = RegionSchema.safeParse(raw?.trim().toLowerCase());
  return parsed.success ? parsed.data : fallback;
}

export function mapHenrikAccount(
  payload: HenrikAccountPayload,
  fallbackRegion: Region = 'br',
): AccountProfile {
  const d = payload.data;
  return {
    puuid: d.puuid,
    region: normalizeRegion(d.region, fallbackRegion),
    platform: 'pc',
    gameName: d.name,
    tagLine: d.tag,
    accountLevel: d.account_level ?? null,
    cardSmallUrl: isAllowedAssetUrl(d.card?.small),
    cardWideUrl: isAllowedAssetUrl(d.card?.wide),
  };
}

export function mapHenrikMmrSnapshot(payload: HenrikMmrV3Payload): MmrSnapshot {
  const current = payload.data.current;
  const peak = payload.data.peak;

  return {
    currentTierId: current?.tier?.id ?? 0,
    currentTierName: current?.tier?.name ?? 'Unranked',
    currentRr: current?.rr ?? 0,
    currentElo: current?.elo ?? 0,
    lastRrChange: current?.last_change ?? 0,
    peakTierId: peak?.tier?.id ?? null,
    peakTierName: peak?.tier?.name ?? null,
    peakSeasonShort: peak?.season?.short ?? null,
  };
}

export function mapHenrikMmrHistory(payload: HenrikMmrHistoryV2Payload): MmrEvent[] {
  const list = Array.isArray(payload.data) ? payload.data : payload.data.history;

  return list.map((item) => {
    let playedAt: string;
    if (typeof item.date_raw === 'number' && item.date_raw > 0) {
      const ms = item.date_raw > 1e12 ? item.date_raw : item.date_raw * 1000;
      playedAt = new Date(ms).toISOString();
    } else if (item.date) {
      const parsed = new Date(item.date);
      playedAt = Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
    } else {
      playedAt = new Date().toISOString();
    }

    return {
      matchId: item.match_id,
      playedAt,
      seasonId: item.season?.id ?? null,
      seasonShort: item.season?.short ?? null,
      mapId: item.map?.id ?? null,
      mapName: item.map?.name ?? null,
      tierId: item.tier.id,
      tierName: item.tier.name,
      rrAfter: item.rr ?? item.ranking_in_tier ?? 0,
      eloAfter: item.elo,
      rrDelta: item.last_change ?? item.mmr_change_to_last_game ?? 0,
      refundedRr: item.refunded_rr ?? 0,
    };
  });
}

export function mapHenrikStoredMmrHistory(payload: HenrikStoredMmrHistoryV2Payload): MmrEvent[] {
  const list = Array.isArray(payload.data) ? payload.data : payload.data.history;
  const events: MmrEvent[] = [];

  for (const item of list) {
    let playedAt: string | null = null;
    if (typeof item.date_raw === 'number' && item.date_raw > 0) {
      const ms = item.date_raw > 1e12 ? item.date_raw : item.date_raw * 1000;
      const parsed = new Date(ms);
      if (!Number.isNaN(parsed.getTime())) playedAt = parsed.toISOString();
    } else if (item.date) {
      const parsed = new Date(item.date);
      if (!Number.isNaN(parsed.getTime())) playedAt = parsed.toISOString();
    }

    // Skip undated stored items so they never pollute today's bucket.
    if (!playedAt) continue;

    events.push({
      matchId: item.match_id,
      playedAt,
      seasonId: item.season?.id ?? null,
      seasonShort: item.season?.short ?? null,
      mapId: item.map?.id ?? null,
      mapName: item.map?.name ?? null,
      tierId: item.tier.id,
      tierName: item.tier.name,
      rrAfter: item.rr ?? item.ranking_in_tier ?? 0,
      eloAfter: item.elo,
      rrDelta: item.last_change ?? item.mmr_change_to_last_game ?? 0,
      refundedRr: item.refunded_rr ?? 0,
    });
  }

  return events;
}

export function mapHenrikMatches(
  payload: HenrikMatchesV4Payload,
  targetPuuid: string,
  region: Region,
  platform: Platform,
): MatchPlayerRecord[] {
  const results: MatchPlayerRecord[] = [];

  for (const match of payload.data) {
    const player = match.players.find(
      (p) => p.puuid.toLowerCase() === targetPuuid.toLowerCase(),
    );
    if (!player) continue;

    const redTeam = match.teams.find((t) => t.team_id.toLowerCase() === 'red');
    const blueTeam = match.teams.find((t) => t.team_id.toLowerCase() === 'blue');
    const teamRedRounds = redTeam?.rounds.won ?? 0;
    const teamBlueRounds = blueTeam?.rounds.won ?? 0;
    const roundsPlayed = teamRedRounds + teamBlueRounds;

    const playerTeam: 'Red' | 'Blue' =
      player.team_id.toLowerCase() === 'red' ? 'Red' : 'Blue';
    const roundsWon = playerTeam === 'Red' ? teamRedRounds : teamBlueRounds;
    const roundsLost = playerTeam === 'Red' ? teamBlueRounds : teamRedRounds;
    const isDraw = roundsPlayed > 0 && teamRedRounds === teamBlueRounds;

    let winningTeam: 'Red' | 'Blue' | 'Draw' | null = null;
    if (isDraw) {
      winningTeam = 'Draw';
    } else if (redTeam?.won || teamRedRounds > teamBlueRounds) {
      winningTeam = 'Red';
    } else if (blueTeam?.won || teamBlueRounds > teamRedRounds) {
      winningTeam = 'Blue';
    }

    const won = !isDraw && winningTeam === playerTeam;
    const remake = isRemakeMatch({ isRemake: false, roundsPlayed });

    const agentId = player.agent?.id ?? null;
    const agentIconUrl = agentId
      ? isAllowedAssetUrl(`https://media.valorant-api.com/agents/${agentId}/displayicon.png`)
      : null;

    const targetPartyId = player.party_id?.trim() ?? '';
    let partyMembers: PartyMember[] | null = null;
    if (targetPartyId.length > 0) {
      const targetPartyIdLower = targetPartyId.toLowerCase();
      const targetPuuidLower = player.puuid.toLowerCase();
      const targetTeamLower = player.team_id.toLowerCase();
      partyMembers = match.players
        .filter((p) => {
          if (p.puuid.toLowerCase() === targetPuuidLower) return false;
          if (p.team_id.toLowerCase() !== targetTeamLower) return false;
          const memberPartyId = p.party_id?.trim() ?? '';
          return memberPartyId.length > 0 && memberPartyId.toLowerCase() === targetPartyIdLower;
        })
        .map((p) => ({
          puuid: p.puuid,
          name: p.name?.trim() ?? '',
          tag: p.tag?.trim() ?? '',
        }));
    }

    const roundStats = extractMatchRoundStats(match, player.puuid);

    results.push({
      matchId: match.metadata.match_id,
      puuid: player.puuid,
      region: normalizeRegion(match.metadata.region, region),
      platform,
      queueId: match.metadata.queue.id.toLowerCase(),
      queueName: match.metadata.queue.name ?? null,
      seasonId: match.metadata.season?.id ?? null,
      mapId: match.metadata.map.id ?? null,
      mapName: match.metadata.map.name,
      startedAt: new Date(match.metadata.started_at).toISOString(),
      durationMs: match.metadata.game_length_in_ms,
      roundsPlayed,
      teamRedRounds,
      teamBlueRounds,
      winningTeam,
      team: playerTeam,
      won,
      isDraw,
      isRemake: remake,
      agentId,
      agentName: player.agent?.name ?? player.character ?? 'Desconhecido',
      agentIconUrl,
      tierIdAtMatch: player.tier?.id ?? null,
      kills: player.stats.kills,
      deaths: player.stats.deaths,
      assists: player.stats.assists,
      score: player.stats.score,
      headshots: player.stats.headshots,
      bodyshots: player.stats.bodyshots,
      legshots: player.stats.legshots,
      damageDealt: player.stats.damage?.dealt ?? 0,
      damageReceived: player.stats.damage?.received ?? 0,
      roundsWon,
      roundsLost,
      partyMembers,
      roundStats,
    });
  }

  return results;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function normalizeTeamId(raw: string | null | undefined): 'Red' | 'Blue' | null {
  const lowered = raw?.trim().toLowerCase();
  if (lowered === 'red') return 'Red';
  if (lowered === 'blue') return 'Blue';
  return null;
}

export function normalizeRoundOutcome(raw: string | null | undefined): RoundOutcomeType {
  const normalized = raw?.trim().toLowerCase() ?? '';
  if (!normalized) return 'unknown';
  if (normalized.includes('defus')) return 'defused';
  if (normalized.includes('detonat') || normalized.includes('explod') || normalized.includes('boom')) {
    return 'detonated';
  }
  if (normalized.includes('eliminat')) return 'elimination';
  if (normalized.includes('time') || normalized.includes('expir')) return 'time';
  if (normalized.includes('surrender')) return 'surrendered';
  return 'unknown';
}

function formatActorLabel(
  actor: { puuid?: string | null; name?: string | null; tag?: string | null } | null | undefined,
  labelByPuuid: Map<string, string>,
): string | null {
  if (!actor) return null;
  const pid = actor.puuid?.trim().toLowerCase();
  if (pid) {
    const known = labelByPuuid.get(pid);
    if (known) return known;
  }
  const name = actor.name?.trim() ?? '';
  const tag = actor.tag?.trim() ?? '';
  if (name && tag) return `${name}#${tag}`;
  if (name) return name;
  return null;
}

function resolveActorTeam(
  actor: { puuid?: string | null; team?: string | null } | null | undefined,
  teamByPuuid: Map<string, 'Red' | 'Blue'>,
): 'Red' | 'Blue' | null {
  if (!actor) return null;
  const explicit = normalizeTeamId(actor.team);
  if (explicit) return explicit;
  const pid = actor.puuid?.trim().toLowerCase();
  return pid ? (teamByPuuid.get(pid) ?? null) : null;
}

function computePlayerEconomy(
  player: HenrikMatchV4Payload['data']['players'][number],
  roundEconAcc: {
    loadoutSum: number;
    loadoutCount: number;
    spentSum: number;
    spentCount: number;
    remainingSum: number;
    remainingCount: number;
  } | undefined,
): MatchDetailPlayerEconomy | null {
  const avgLoadoutValue =
    typeof player.economy?.loadout_value?.average === 'number'
      ? Math.round(player.economy.loadout_value.average)
      : roundEconAcc && roundEconAcc.loadoutCount > 0
        ? Math.round(roundEconAcc.loadoutSum / roundEconAcc.loadoutCount)
        : null;

  const avgSpent =
    typeof player.economy?.spent?.average === 'number'
      ? Math.round(player.economy.spent.average)
      : roundEconAcc && roundEconAcc.spentCount > 0
        ? Math.round(roundEconAcc.spentSum / roundEconAcc.spentCount)
        : null;

  const avgRemaining =
    typeof player.economy?.remaining?.average === 'number'
      ? Math.round(player.economy.remaining.average)
      : roundEconAcc && roundEconAcc.remainingCount > 0
        ? Math.round(roundEconAcc.remainingSum / roundEconAcc.remainingCount)
        : null;

  if (avgLoadoutValue === null && avgSpent === null && avgRemaining === null) {
    return null;
  }

  return {
    avgLoadoutValue,
    avgSpent,
    avgRemaining,
  };
}

export function mapHenrikMatchDetail(
  payload: HenrikMatchV4Payload,
  fallbackRegion: Region = 'br',
): MatchDetail {
  const match = payload.data;
  const region = normalizeRegion(match.metadata.region, fallbackRegion);

  const teamsMap = new Map<'Red' | 'Blue', MatchDetailTeam>();
  for (const t of match.teams) {
    const team = normalizeTeamId(t.team_id);
    if (!team) continue;
    teamsMap.set(team, {
      team,
      won: t.won,
      roundsWon: t.rounds.won,
      roundsLost: t.rounds.lost,
    });
  }
  const teams = Array.from(teamsMap.values());

  const redTeam = teamsMap.get('Red');
  const blueTeam = teamsMap.get('Blue');
  const roundsFromTeams =
    redTeam && blueTeam
      ? redTeam.roundsWon + blueTeam.roundsWon
      : teams[0]
        ? teams[0].roundsWon + teams[0].roundsLost
        : 0;
  const roundsPlayed = roundsFromTeams > 0 ? roundsFromTeams : match.rounds.length;

  // Lookup maps for round events and clutch calculation
  const labelByPuuid = new Map<string, string>();
  const teamByPuuid = new Map<string, 'Red' | 'Blue'>();
  const initialRed: string[] = [];
  const initialBlue: string[] = [];

  for (const p of match.players) {
    const pid = p.puuid.trim().toLowerCase();
    const team = normalizeTeamId(p.team_id);
    if (!pid || !team) continue;
    const name = p.name?.trim() ?? '';
    const tag = p.tag?.trim() ?? '';
    if (name && tag) labelByPuuid.set(pid, `${name}#${tag}`);
    else if (name) labelByPuuid.set(pid, name);

    if (!teamByPuuid.has(pid)) {
      teamByPuuid.set(pid, team);
      if (team === 'Red') initialRed.push(pid);
      else initialBlue.push(pid);
    }
  }

  // Aggregate per-round economy fallback from rounds[].stats[].economy
  const roundEconByPuuid = new Map<
    string,
    {
      loadoutSum: number;
      loadoutCount: number;
      spentSum: number;
      spentCount: number;
      remainingSum: number;
      remainingCount: number;
    }
  >();

  for (const r of match.rounds) {
    for (const st of r.stats ?? []) {
      const pid = st.player?.puuid?.trim().toLowerCase();
      const econ = st.economy;
      if (!pid || !econ) continue;
      let acc = roundEconByPuuid.get(pid);
      if (!acc) {
        acc = {
          loadoutSum: 0,
          loadoutCount: 0,
          spentSum: 0,
          spentCount: 0,
          remainingSum: 0,
          remainingCount: 0,
        };
        roundEconByPuuid.set(pid, acc);
      }
      if (typeof econ.loadout_value === 'number' && Number.isFinite(econ.loadout_value)) {
        acc.loadoutSum += econ.loadout_value;
        acc.loadoutCount += 1;
      }
      if (typeof econ.spent === 'number' && Number.isFinite(econ.spent)) {
        acc.spentSum += econ.spent;
        acc.spentCount += 1;
      }
      if (typeof econ.remaining === 'number' && Number.isFinite(econ.remaining)) {
        acc.remainingSum += econ.remaining;
        acc.remainingCount += 1;
      }
    }
  }

  const players: MatchDetailPlayer[] = [];
  for (const p of match.players) {
    const team = normalizeTeamId(p.team_id);
    if (!team) continue;

    const agentId = p.agent?.id ?? null;
    const agentIconUrl = agentId
      ? isAllowedAssetUrl(`https://media.valorant-api.com/agents/${agentId}/displayicon.png`)
      : null;

    const totalShots = p.stats.headshots + p.stats.bodyshots + p.stats.legshots;
    const acs = roundsPlayed > 0 ? roundTo(p.stats.score / roundsPlayed, 1) : null;
    const hsPct = totalShots > 0 ? roundTo((p.stats.headshots / totalShots) * 100, 1) : null;
    const adr =
      roundsPlayed > 0 && p.stats.damage !== undefined
        ? roundTo(p.stats.damage.dealt / roundsPlayed, 1)
        : null;
    const kd =
      p.stats.deaths > 0
        ? roundTo(p.stats.kills / p.stats.deaths, 2)
        : p.stats.kills > 0
          ? roundTo(p.stats.kills, 2)
          : null;
    const damageDealt = p.stats.damage !== undefined ? p.stats.damage.dealt : null;
    const damageReceived = p.stats.damage !== undefined ? p.stats.damage.received : null;
    const damageDeltaPerRound =
      roundsPlayed > 0 && p.stats.damage !== undefined
        ? roundTo((p.stats.damage.dealt - p.stats.damage.received) / roundsPlayed, 1)
        : null;
    const tierId = p.tier?.id ?? null;
    const tierName =
      p.tier?.name?.trim() || (tierId !== null ? getTierMeta(tierId).name : null);
    const partyId = p.party_id?.trim() || null;
    const economy = computePlayerEconomy(p, roundEconByPuuid.get(p.puuid.trim().toLowerCase()));

    const extractedRoundStats =
      match.rounds.length > 0 ? extractMatchRoundStats(match, p.puuid) : null;
    const roundImpact =
      extractedRoundStats && extractedRoundStats.roundsCount > 0
        ? {
            firstBloods: extractedRoundStats.firstBloods,
            firstDeaths: extractedRoundStats.firstDeaths,
            kastPct: roundTo(
              (extractedRoundStats.kastRounds / extractedRoundStats.roundsCount) * 100,
              1,
            ),
            clutchesWon: extractedRoundStats.clutchesWon,
            clutchesAttempted: extractedRoundStats.clutchesAttempted,
            plants: extractedRoundStats.plants,
            defuses: extractedRoundStats.defuses,
          }
        : null;

    players.push({
      puuid: p.puuid,
      name: p.name?.trim() ?? '',
      tag: p.tag?.trim() ?? '',
      team,
      agentId,
      agentName: p.agent?.name ?? p.character ?? 'Desconhecido',
      agentIconUrl,
      tierId,
      tierName,
      partyId,
      kills: p.stats.kills,
      deaths: p.stats.deaths,
      assists: p.stats.assists,
      kd,
      score: p.stats.score,
      acs,
      hsPct,
      adr,
      headshots: p.stats.headshots,
      bodyshots: p.stats.bodyshots,
      legshots: p.stats.legshots,
      damageDealt,
      damageReceived,
      damageDeltaPerRound,
      economy,
      roundImpact,
    });
  }

  players.sort((a, b) => {
    const acsDiff = (b.acs ?? -1) - (a.acs ?? -1);
    if (acsDiff !== 0) return acsDiff;
    if (b.kills !== a.kills) return b.kills - a.kills;
    return a.deaths - b.deaths;
  });

  // Group kills by round id for timeline enrichment
  const killsByRound = new Map<number, HenrikMatchV4Payload['data']['kills']>();
  for (const kill of match.kills ?? []) {
    if (typeof kill.round !== 'number' || !Number.isInteger(kill.round) || kill.round < 0) {
      continue;
    }
    const list = killsByRound.get(kill.round);
    if (list) list.push(kill);
    else killsByRound.set(kill.round, [kill]);
  }
  for (const list of killsByRound.values()) {
    list.sort(
      (a, b) =>
        (a.time_in_round_in_ms ?? Number.MAX_SAFE_INTEGER) -
        (b.time_in_round_in_ms ?? Number.MAX_SAFE_INTEGER),
    );
  }

  const hasAnyKills = (match.kills?.length ?? 0) > 0;

  const rounds: MatchDetailRound[] = match.rounds
    .map((r, idx) => ({
      raw: r,
      sortKey:
        typeof r.id === 'number' && Number.isInteger(r.id) && r.id >= 0 ? r.id : idx,
      idx,
      winningTeam: normalizeTeamId(r.winning_team),
      rawResult: (r.result ?? r.end_type ?? r.round_result ?? null)?.trim() || null,
    }))
    .sort((a, b) => (a.sortKey !== b.sortKey ? a.sortKey - b.sortKey : a.idx - b.idx))
    .map((r, idx) => {
      const base: MatchDetailRound = {
        roundNumber: idx + 1,
        winningTeam: r.winningTeam,
        outcome: normalizeRoundOutcome(r.rawResult),
        rawResult: r.rawResult,
      };

      const rawPlant = r.raw.plant;
      if (rawPlant && (rawPlant.player?.puuid || rawPlant.player?.name || rawPlant.site)) {
        const plant: MatchDetailRoundPlant = {
          by: formatActorLabel(rawPlant.player, labelByPuuid),
          team: resolveActorTeam(rawPlant.player, teamByPuuid),
          site: rawPlant.site?.trim() || null,
        };
        base.plant = plant;
      }

      const rawDefuse = r.raw.defuse;
      if (rawDefuse && (rawDefuse.player?.puuid || rawDefuse.player?.name)) {
        const defuse: MatchDetailRoundDefuse = {
          by: formatActorLabel(rawDefuse.player, labelByPuuid),
          team: resolveActorTeam(rawDefuse.player, teamByPuuid),
        };
        base.defuse = defuse;
      }

      if (hasAnyKills) {
        const roundKills = killsByRound.get(r.sortKey) ?? [];
        const killsByPuuid: Record<string, number> = {};
        const diedSet = new Set<string>();
        let firstBlood: MatchDetailRoundFirstBlood | null = null;
        let enemyKillsCount = 0;

        for (const kill of roundKills) {
          const killerId = kill.killer?.puuid?.trim().toLowerCase() ?? '';
          const victimId = kill.victim?.puuid?.trim().toLowerCase() ?? '';
          const killerTeam = resolveActorTeam(kill.killer, teamByPuuid);
          const victimTeam = resolveActorTeam(kill.victim, teamByPuuid);

          if (victimId) {
            diedSet.add(victimId);
          }

          const isEnemyKill =
            Boolean(killerId) &&
            Boolean(victimId) &&
            killerId !== victimId &&
            !(killerTeam && victimTeam && killerTeam === victimTeam);

          if (isEnemyKill) {
            enemyKillsCount += 1;
            killsByPuuid[killerId] = (killsByPuuid[killerId] ?? 0) + 1;
            if (!firstBlood) {
              firstBlood = {
                killer: formatActorLabel(kill.killer, labelByPuuid),
                killerTeam,
                victim: formatActorLabel(kill.victim, labelByPuuid),
                victimTeam,
                weapon: kill.weapon?.name?.trim() || null,
              };
            }
          }
        }

        // Detect clutch (1vN) in this round
        let clutch: MatchDetailRoundClutch | null = null;
        if (initialRed.length > 0 && initialBlue.length > 0 && roundKills.length > 0) {
          const aliveRed = new Set(initialRed);
          const aliveBlue = new Set(initialBlue);
          const candidates: Array<{
            puuid: string;
            team: 'Red' | 'Blue';
            vsCount: number;
          }> = [];
          const seenTeams = new Set<'Red' | 'Blue'>();

          for (const kill of roundKills) {
            const victimId = kill.victim?.puuid?.trim().toLowerCase();
            if (!victimId) continue;
            aliveRed.delete(victimId);
            aliveBlue.delete(victimId);

            if (!seenTeams.has('Red') && aliveRed.size === 1 && aliveBlue.size >= 1) {
              const [soleRed] = aliveRed;
              if (soleRed) {
                seenTeams.add('Red');
                candidates.push({ puuid: soleRed, team: 'Red', vsCount: aliveBlue.size });
              }
            }
            if (!seenTeams.has('Blue') && aliveBlue.size === 1 && aliveRed.size >= 1) {
              const [soleBlue] = aliveBlue;
              if (soleBlue) {
                seenTeams.add('Blue');
                candidates.push({ puuid: soleBlue, team: 'Blue', vsCount: aliveRed.size });
              }
            }
          }

          if (candidates.length > 0) {
            const chosen =
              candidates.find((c) => c.team === r.winningTeam) ?? candidates[0]!;
            const playerLabel = labelByPuuid.get(chosen.puuid);
            if (playerLabel) {
              clutch = {
                player: playerLabel,
                team: chosen.team,
                vsCount: chosen.vsCount,
                won: r.winningTeam === chosen.team,
              };
            }
          }
        }

        base.killsCount = enemyKillsCount;
        base.killsByPuuid = killsByPuuid;
        base.diedPuuids = Array.from(diedSet);
        if (firstBlood) base.firstBlood = firstBlood;
        if (clutch) base.clutch = clutch;
      }

      return base;
    });

  const available = players.length > 0;
  const isIncomplete =
    !available ||
    match.metadata.is_completed === false ||
    players.length < 10 ||
    teams.length < 2 ||
    players.some((p) => !p.name || !p.tag);

  const startedAtParsed = new Date(match.metadata.started_at);
  const startedAt = Number.isNaN(startedAtParsed.getTime())
    ? null
    : startedAtParsed.toISOString();

  return {
    matchId: match.metadata.match_id,
    region,
    available,
    isIncomplete,
    mapName: match.metadata.map.name,
    startedAt,
    durationMs: match.metadata.game_length_in_ms ?? null,
    queueId: match.metadata.queue.id.toLowerCase(),
    queueName: match.metadata.queue.name ?? null,
    roundsPlayed,
    teams,
    players,
    rounds,
  };
}
