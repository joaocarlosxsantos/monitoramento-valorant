import 'server-only';
import { and, desc, eq } from 'drizzle-orm';
import type { MatchPlayerRecord, Platform, QueueFilter, Region } from '@/domain/types';
import { getDb } from '../index';
import { matches, matchPlayerStats } from '../schema';

export async function upsertMatchesAndStats(records: MatchPlayerRecord[]): Promise<void> {
  const db = getDb();
  if (!db || records.length === 0) return;

  await db
    .insert(matches)
    .values(
      records.map((r) => ({
        matchId: r.matchId,
        region: r.region,
        platform: r.platform,
        queueId: r.queueId,
        queueName: r.queueName,
        seasonId: r.seasonId,
        mapId: r.mapId,
        mapName: r.mapName,
        startedAt: new Date(r.startedAt),
        durationMs: r.durationMs,
        roundsPlayed: r.roundsPlayed,
        teamRedRounds: r.teamRedRounds,
        teamBlueRounds: r.teamBlueRounds,
        winningTeam: r.winningTeam,
        isCompleted: true,
      })),
    )
    .onConflictDoNothing({ target: matches.matchId });

  await db
    .insert(matchPlayerStats)
    .values(
      records.map((r) => ({
        matchId: r.matchId,
        puuid: r.puuid,
        team: r.team,
        won: r.won,
        isDraw: r.isDraw,
        isRemake: r.isRemake,
        agentId: r.agentId,
        agentName: r.agentName,
        agentIconUrl: r.agentIconUrl,
        tierIdAtMatch: r.tierIdAtMatch,
        kills: r.kills,
        deaths: r.deaths,
        assists: r.assists,
        score: r.score,
        headshots: r.headshots,
        bodyshots: r.bodyshots,
        legshots: r.legshots,
        damageDealt: r.damageDealt,
        damageReceived: r.damageReceived,
        roundsPlayed: r.roundsPlayed,
        roundsWon: r.roundsWon,
        roundsLost: r.roundsLost,
        playedAt: new Date(r.startedAt),
        queueId: r.queueId,
        mapName: r.mapName,
      })),
    )
    .onConflictDoNothing({ target: [matchPlayerStats.matchId, matchPlayerStats.puuid] });
}

export async function getRecentMatchPlayerStats(input: {
  puuid: string;
  region: Region;
  platform: Platform;
  queue: QueueFilter;
  limit: number;
}): Promise<MatchPlayerRecord[]> {
  const db = getDb();
  if (!db) return [];

  const condition =
    input.queue === 'competitive'
      ? and(eq(matchPlayerStats.puuid, input.puuid), eq(matchPlayerStats.queueId, 'competitive'))
      : eq(matchPlayerStats.puuid, input.puuid);

  const rows = await db
    .select()
    .from(matchPlayerStats)
    .where(condition)
    .orderBy(desc(matchPlayerStats.playedAt))
    .limit(input.limit);

  return rows.map((row) => ({
    matchId: row.matchId,
    puuid: row.puuid,
    region: input.region,
    platform: input.platform,
    queueId: row.queueId,
    queueName: null,
    seasonId: null,
    mapId: null,
    mapName: row.mapName,
    startedAt: row.playedAt.toISOString(),
    durationMs: 0,
    roundsPlayed: row.roundsPlayed,
    teamRedRounds: row.team === 'Red' ? row.roundsWon : row.roundsLost,
    teamBlueRounds: row.team === 'Blue' ? row.roundsWon : row.roundsLost,
    winningTeam: row.isDraw ? 'Draw' : row.won ? (row.team as 'Red' | 'Blue') : row.team === 'Red' ? 'Blue' : 'Red',
    team: row.team as 'Red' | 'Blue',
    won: row.won,
    isDraw: row.isDraw,
    isRemake: row.isRemake,
    agentId: row.agentId,
    agentName: row.agentName,
    agentIconUrl: row.agentIconUrl,
    tierIdAtMatch: row.tierIdAtMatch,
    kills: row.kills,
    deaths: row.deaths,
    assists: row.assists,
    score: row.score,
    headshots: row.headshots,
    bodyshots: row.bodyshots,
    legshots: row.legshots,
    damageDealt: row.damageDealt,
    damageReceived: row.damageReceived,
    roundsWon: row.roundsWon,
    roundsLost: row.roundsLost,
  }));
}
