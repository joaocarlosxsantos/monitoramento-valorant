import 'server-only';
import { and, asc, desc, eq, gte, isNotNull, sql } from 'drizzle-orm';
import type {
  MatchPlayerRecord,
  MatchRoundStats,
  PartyMember,
  Platform,
  QueueFilter,
  Region,
} from '@/domain/types';
import { RegionSchema } from '@/domain/validators';
import { getDb } from '../index';
import { matches, matchPlayerStats, type MatchPlayerStatsRow } from '../schema';

export function dedupeMatchPlayerRecords(records: MatchPlayerRecord[]): MatchPlayerRecord[] {
  const byKey = new Map<string, MatchPlayerRecord>();
  for (const r of records) {
    const key = `${r.matchId}:${r.puuid}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, r);
    } else if (
      (existing.partyMembers === null && r.partyMembers !== null) ||
      (existing.roundStats === null && r.roundStats !== null)
    ) {
      byKey.set(key, {
        ...existing,
        partyMembers: existing.partyMembers ?? r.partyMembers,
        roundStats: existing.roundStats ?? r.roundStats,
      });
    }
  }
  return Array.from(byKey.values());
}

function toNonNegativeInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.trunc(value);
}

function normalizeRoundStatsRow(raw: unknown): MatchRoundStats | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const roundsCount = toNonNegativeInt(obj.roundsCount);
  const firstBloods = toNonNegativeInt(obj.firstBloods);
  const firstDeaths = toNonNegativeInt(obj.firstDeaths);
  const kastRounds = toNonNegativeInt(obj.kastRounds);
  const clutchesWon = toNonNegativeInt(obj.clutchesWon);
  const clutchesAttempted = toNonNegativeInt(obj.clutchesAttempted);
  const plants = toNonNegativeInt(obj.plants);
  const defuses = toNonNegativeInt(obj.defuses);

  if (
    roundsCount === null ||
    firstBloods === null ||
    firstDeaths === null ||
    kastRounds === null ||
    clutchesWon === null ||
    clutchesAttempted === null ||
    plants === null ||
    defuses === null
  ) {
    return null;
  }

  const weaponKills: Record<string, number> = {};
  if (typeof obj.weaponKills === 'object' && obj.weaponKills !== null && !Array.isArray(obj.weaponKills)) {
    for (const [k, v] of Object.entries(obj.weaponKills as Record<string, unknown>)) {
      const cleanKey = k.trim();
      const count = toNonNegativeInt(v);
      if (cleanKey.length > 0 && count !== null && count > 0) {
        weaponKills[cleanKey] = count;
      }
    }
  }

  return {
    roundsCount,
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

function normalizePartyMembersRow(raw: unknown): PartyMember[] | null {
  if (!Array.isArray(raw)) return null;
  return raw
    .filter(
      (item): item is { puuid: string; name?: unknown; tag?: unknown } =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as { puuid?: unknown }).puuid === 'string' &&
        (item as { puuid: string }).puuid.length > 0,
    )
    .map((item) => ({
      puuid: item.puuid,
      name: typeof item.name === 'string' ? item.name : '',
      tag: typeof item.tag === 'string' ? item.tag : '',
    }));
}

function mapStatsRowToRecord(
  row: MatchPlayerStatsRow,
  region: Region,
  platform: Platform,
  durationMs = 0,
): MatchPlayerRecord {
  const safeDurationMs =
    typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0
      ? Math.trunc(durationMs)
      : 0;
  return {
    matchId: row.matchId,
    puuid: row.puuid,
    region,
    platform,
    queueId: row.queueId,
    queueName: null,
    seasonId: null,
    mapId: null,
    mapName: row.mapName,
    startedAt: row.playedAt.toISOString(),
    durationMs: safeDurationMs,
    roundsPlayed: row.roundsPlayed,
    teamRedRounds: row.team === 'Red' ? row.roundsWon : row.roundsLost,
    teamBlueRounds: row.team === 'Blue' ? row.roundsWon : row.roundsLost,
    winningTeam: row.isDraw
      ? 'Draw'
      : row.won
        ? (row.team as 'Red' | 'Blue')
        : row.team === 'Red'
          ? 'Blue'
          : 'Red',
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
    partyMembers: normalizePartyMembersRow(row.partyMembers),
    roundStats: normalizeRoundStatsRow(row.roundStats),
  };
}

export async function upsertMatchesAndStats(records: MatchPlayerRecord[]): Promise<void> {
  const db = getDb();
  if (!db || records.length === 0) return;

  const deduped = dedupeMatchPlayerRecords(records);

  const uniqueMatches = Array.from(
    new Map(deduped.map((r) => [r.matchId, r])).values(),
  );

  await db
    .insert(matches)
    .values(
      uniqueMatches.map((r) => ({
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
      deduped.map((r) => ({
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
        partyMembers: r.partyMembers,
        roundStats: r.roundStats,
      })),
    )
    .onConflictDoUpdate({
      target: [matchPlayerStats.matchId, matchPlayerStats.puuid],
      set: {
        partyMembers: sql`COALESCE(${matchPlayerStats.partyMembers}, excluded.party_members)`,
        roundStats: sql`COALESCE(${matchPlayerStats.roundStats}, excluded.round_stats)`,
      },
    });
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

  return rows.map((row) => mapStatsRowToRecord(row, input.region, input.platform));
}

export async function getMatchPlayerStatsSince(input: {
  puuid: string;
  region: Region;
  platform: Platform;
  queue: QueueFilter;
  since: Date;
}): Promise<MatchPlayerRecord[]> {
  const db = getDb();
  if (!db) return [];

  const condition =
    input.queue === 'competitive'
      ? and(
          eq(matchPlayerStats.puuid, input.puuid),
          eq(matchPlayerStats.queueId, 'competitive'),
          gte(matchPlayerStats.playedAt, input.since),
        )
      : and(
          eq(matchPlayerStats.puuid, input.puuid),
          gte(matchPlayerStats.playedAt, input.since),
        );

  const rows = await db
    .select({
      stats: matchPlayerStats,
      durationMs: matches.durationMs,
    })
    .from(matchPlayerStats)
    .leftJoin(matches, eq(matchPlayerStats.matchId, matches.matchId))
    .where(condition)
    .orderBy(desc(matchPlayerStats.playedAt));

  return rows.map((row) =>
    mapStatsRowToRecord(row.stats, input.region, input.platform, row.durationMs ?? 0),
  );
}

export async function getCompetitiveMatchesWithPartyData(input: {
  puuid: string;
  region: Region;
  platform: Platform;
  limit?: number;
}): Promise<MatchPlayerRecord[]> {
  const db = getDb();
  if (!db) return [];

  const rows = await db
    .select()
    .from(matchPlayerStats)
    .where(
      and(
        eq(matchPlayerStats.puuid, input.puuid),
        eq(matchPlayerStats.queueId, 'competitive'),
        isNotNull(matchPlayerStats.partyMembers),
      ),
    )
    .orderBy(desc(matchPlayerStats.playedAt))
    .limit(input.limit ?? 200);

  return rows.map((row) => mapStatsRowToRecord(row, input.region, input.platform));
}

export async function getCompetitiveMatchesForAnalytics(input: {
  puuid: string;
  region: Region;
  platform: Platform;
  limit?: number;
}): Promise<MatchPlayerRecord[]> {
  const db = getDb();
  if (!db) return [];

  const rows = await db
    .select({
      stats: matchPlayerStats,
      durationMs: matches.durationMs,
    })
    .from(matchPlayerStats)
    .leftJoin(matches, eq(matchPlayerStats.matchId, matches.matchId))
    .where(
      and(
        eq(matchPlayerStats.puuid, input.puuid),
        eq(matchPlayerStats.queueId, 'competitive'),
      ),
    )
    .orderBy(desc(matchPlayerStats.playedAt))
    .limit(input.limit ?? 200);

  return rows.map((row) =>
    mapStatsRowToRecord(row.stats, input.region, input.platform, row.durationMs ?? 0),
  );
}

export async function getOldestCompetitiveMatchPlayedAt(puuid: string): Promise<Date | null> {
  const db = getDb();
  if (!db) return null;

  const rows = await db
    .select({ playedAt: matchPlayerStats.playedAt })
    .from(matchPlayerStats)
    .where(
      and(
        eq(matchPlayerStats.puuid, puuid),
        eq(matchPlayerStats.queueId, 'competitive'),
      ),
    )
    .orderBy(asc(matchPlayerStats.playedAt))
    .limit(1);

  return rows[0]?.playedAt ?? null;
}

export async function getLatestCompetitiveMatch(
  puuid: string,
): Promise<{ matchId: string; playedAt: Date } | null> {
  const db = getDb();
  if (!db) return null;

  const rows = await db
    .select({
      matchId: matchPlayerStats.matchId,
      playedAt: matchPlayerStats.playedAt,
    })
    .from(matchPlayerStats)
    .where(
      and(
        eq(matchPlayerStats.puuid, puuid),
        eq(matchPlayerStats.queueId, 'competitive'),
      ),
    )
    .orderBy(desc(matchPlayerStats.playedAt))
    .limit(1);

  return rows[0] ?? null;
}

export async function findMatchById(
  matchId: string,
): Promise<{ matchId: string; region: Region; mapName: string } | null> {
  const db = getDb();
  if (!db) return null;

  const rows = await db
    .select({
      matchId: matches.matchId,
      region: matches.region,
      mapName: matches.mapName,
    })
    .from(matches)
    .where(eq(matches.matchId, matchId))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  const parsedRegion = RegionSchema.safeParse(row.region.trim().toLowerCase());
  return {
    matchId: row.matchId,
    region: parsedRegion.success ? parsedRegion.data : 'br',
    mapName: row.mapName,
  };
}
