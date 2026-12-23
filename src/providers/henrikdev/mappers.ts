import { isRemakeMatch } from '@/domain/metrics';
import { extractMatchRoundStats } from '@/domain/round-stats';
import type {
  AccountProfile,
  MatchPlayerRecord,
  MmrEvent,
  MmrSnapshot,
  PartyMember,
  Platform,
  Region,
} from '@/domain/types';
import { isAllowedAssetUrl, RegionSchema } from '@/domain/validators';
import type {
  HenrikAccountPayload,
  HenrikMatchesV4Payload,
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
