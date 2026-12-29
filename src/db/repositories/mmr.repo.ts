import 'server-only';
import { and, desc, eq, gte, inArray } from 'drizzle-orm';
import type { MmrEvent } from '@/domain/types';
import { getDb } from '../index';
import { mmrEvents } from '../schema';

function mapRowToMmrEvent(row: typeof mmrEvents.$inferSelect): MmrEvent {
  return {
    matchId: row.matchId,
    playedAt: row.playedAt.toISOString(),
    seasonId: row.seasonId,
    seasonShort: row.seasonShort,
    mapId: row.mapId,
    mapName: row.mapName,
    tierId: row.tierId,
    tierName: row.tierName,
    rrAfter: row.rrAfter,
    eloAfter: row.eloAfter,
    rrDelta: row.rrDelta,
    refundedRr: row.refundedRr,
  };
}

export async function upsertMmrEvents(
  puuid: string,
  events: MmrEvent[],
  rawSource: string,
): Promise<void> {
  const db = getDb();
  if (!db || events.length === 0) return;

  await db
    .insert(mmrEvents)
    .values(
      events.map((ev) => ({
        puuid,
        matchId: ev.matchId,
        playedAt: new Date(ev.playedAt),
        seasonId: ev.seasonId,
        seasonShort: ev.seasonShort,
        mapId: ev.mapId,
        mapName: ev.mapName,
        tierId: ev.tierId,
        tierName: ev.tierName,
        rrAfter: ev.rrAfter,
        eloAfter: ev.eloAfter,
        rrDelta: ev.rrDelta,
        refundedRr: ev.refundedRr,
        rawSource,
      })),
    )
    .onConflictDoNothing({
      target: [mmrEvents.puuid, mmrEvents.matchId],
    });
}

export async function getRecentMmrEvents(puuid: string, limit = 30): Promise<MmrEvent[]> {
  const db = getDb();
  if (!db) return [];

  const rows = await db
    .select()
    .from(mmrEvents)
    .where(eq(mmrEvents.puuid, puuid))
    .orderBy(desc(mmrEvents.playedAt))
    .limit(limit);

  return rows.map(mapRowToMmrEvent);
}

/**
 * Fetches all MMR events for a player since a loose UTC cutoff (e.g. ~8 days ago).
 * Callers group by local calendar date with `toLocalDateKey` rather than fixed N*24h bounds.
 */
export async function getMmrEventsSince(puuid: string, since: Date): Promise<MmrEvent[]> {
  const db = getDb();
  if (!db) return [];

  const rows = await db
    .select()
    .from(mmrEvents)
    .where(and(eq(mmrEvents.puuid, puuid), gte(mmrEvents.playedAt, since)))
    .orderBy(desc(mmrEvents.playedAt));

  return rows.map(mapRowToMmrEvent);
}

/**
 * Fetches stored MMR events for a specific set of match IDs so remake reconciliation
 * (`isRemakeMatch`) does not depend on the UI pagination `limit`.
 */
export async function getMmrEventsByMatchIds(
  puuid: string,
  matchIds: string[],
): Promise<MmrEvent[]> {
  const db = getDb();
  if (!db || matchIds.length === 0) return [];

  const uniqueIds = Array.from(new Set(matchIds));
  const rows = await db
    .select()
    .from(mmrEvents)
    .where(and(eq(mmrEvents.puuid, puuid), inArray(mmrEvents.matchId, uniqueIds)))
    .orderBy(desc(mmrEvents.playedAt));

  return rows.map(mapRowToMmrEvent);
}
