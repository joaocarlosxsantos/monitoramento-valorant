import 'server-only';
import type { MatchPlayerRecord, TodaySummary } from '@/domain/types';
import { getDb } from '../index';
import { dailySnapshots } from '../schema';

export async function upsertDailySnapshot(input: {
  puuid: string;
  summary: TodaySummary;
  todayMatches: MatchPlayerRecord[];
  tierEndId: number | null;
  rrEnd: number | null;
}): Promise<void> {
  const db = getDb();
  if (!db) return;

  const valid = input.todayMatches.filter((m) => !m.isRemake);
  const kills = valid.reduce((s, m) => s + m.kills, 0);
  const deaths = valid.reduce((s, m) => s + m.deaths, 0);
  const assists = valid.reduce((s, m) => s + m.assists, 0);
  const scoreTotal = valid.reduce((s, m) => s + m.score, 0);
  const damageDealtTotal = valid.reduce((s, m) => s + m.damageDealt, 0);
  const roundsTotal = valid.reduce((s, m) => s + m.roundsPlayed, 0);
  const headshots = valid.reduce((s, m) => s + m.headshots, 0);
  const bodyshots = valid.reduce((s, m) => s + m.bodyshots, 0);
  const legshots = valid.reduce((s, m) => s + m.legshots, 0);

  const values = {
    puuid: input.puuid,
    timezone: input.summary.timezone,
    localDate: input.summary.localDate,
    matchesCount: input.summary.matchesCount,
    wins: input.summary.wins,
    losses: input.summary.losses,
    draws: input.summary.draws,
    rrGained: input.summary.rrGained,
    rrLost: input.summary.rrLost,
    rrNet: input.summary.rrNet,
    eloStart: input.summary.eloStartOfDay,
    eloEnd: input.summary.eloEndOfDay,
    tierEndId: input.tierEndId,
    rrEnd: input.rrEnd,
    kills,
    deaths,
    assists,
    scoreTotal,
    damageDealtTotal,
    roundsTotal,
    headshots,
    bodyshots,
    legshots,
    computedAt: new Date(),
  };

  await db
    .insert(dailySnapshots)
    .values(values)
    .onConflictDoUpdate({
      target: [dailySnapshots.puuid, dailySnapshots.timezone, dailySnapshots.localDate],
      set: {
        matchesCount: values.matchesCount,
        wins: values.wins,
        losses: values.losses,
        draws: values.draws,
        rrGained: values.rrGained,
        rrLost: values.rrLost,
        rrNet: values.rrNet,
        eloStart: values.eloStart,
        eloEnd: values.eloEnd,
        tierEndId: values.tierEndId,
        rrEnd: values.rrEnd,
        kills: values.kills,
        deaths: values.deaths,
        assists: values.assists,
        scoreTotal: values.scoreTotal,
        damageDealtTotal: values.damageDealtTotal,
        roundsTotal: values.roundsTotal,
        headshots: values.headshots,
        bodyshots: values.bodyshots,
        legshots: values.legshots,
        computedAt: values.computedAt,
      },
    });
}
