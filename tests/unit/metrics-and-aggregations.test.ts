import { describe, expect, it } from 'vitest';
import { aggregateByAgent, aggregateByMap } from '@/domain/aggregations';
import { computeCombatMetrics } from '@/domain/metrics';
import { buildRankSummary } from '@/domain/ranks';
import type { MatchPlayerRecord } from '@/domain/types';

function makeRecord(overrides: Partial<MatchPlayerRecord> = {}): MatchPlayerRecord {
  return {
    matchId: 'm-1',
    puuid: 'p-1',
    region: 'br',
    platform: 'pc',
    queueId: 'competitive',
    queueName: 'Competitivo',
    seasonId: null,
    mapId: null,
    mapName: 'Ascent',
    startedAt: '2026-12-22T15:00:00.000Z',
    durationMs: 2000000,
    roundsPlayed: 20,
    teamRedRounds: 13,
    teamBlueRounds: 7,
    winningTeam: 'Red',
    team: 'Red',
    won: true,
    isDraw: false,
    isRemake: false,
    agentId: null,
    agentName: 'Jett',
    agentIconUrl: null,
    tierIdAtMatch: 22,
    kills: 20,
    deaths: 10,
    assists: 4,
    score: 4000,
    headshots: 10,
    bodyshots: 30,
    legshots: 10,
    damageDealt: 3000,
    damageReceived: 2000,
    roundsWon: 13,
    roundsLost: 7,
    partyMembers: null,
    roundStats: null,
    ...overrides,
  };
}

describe('computeCombatMetrics', () => {
  it('calcula medias ponderadas reais (ACS, ADR, HS%, K/D, DDΔ)', () => {
    const m1 = makeRecord({
      matchId: 'm-1',
      roundsPlayed: 10,
      score: 3000, // 300 ACS
      damageDealt: 2000, // 200 ADR
      damageReceived: 1000,
      kills: 15,
      deaths: 5,
      assists: 2,
      headshots: 20,
      bodyshots: 20,
      legshots: 0, // 50% HS
    });
    const m2 = makeRecord({
      matchId: 'm-2',
      roundsPlayed: 30,
      score: 6000, // 200 ACS
      damageDealt: 3000, // 100 ADR
      damageReceived: 3600,
      kills: 15,
      deaths: 15,
      assists: 8,
      headshots: 10,
      bodyshots: 50,
      legshots: 0, // 16.7% HS
    });

    const metrics = computeCombatMetrics([m1, m2]);
    // Weighted ACS: 9000 / 40 = 225.0 (naive average would be 250)
    expect(metrics.acs).toBe(225);
    // Weighted ADR: 5000 / 40 = 125.0
    expect(metrics.adr).toBe(125);
    // Weighted DDΔ: (5000 - 4600) / 40 = +10.0
    expect(metrics.damageDeltaPerRound).toBe(10);
    // Weighted HS%: 30 / 100 = 30.0%
    expect(metrics.hsPct).toBe(30);
    // K/D: 30 / 20 = 1.5
    expect(metrics.kd).toBe(1.5);
  });

  it('protege contra divisao por zero quando lista vazia ou 0 deaths/shots', () => {
    const empty = computeCombatMetrics([]);
    expect(empty.kd).toBeNull();
    expect(empty.acs).toBeNull();
    expect(empty.hsPct).toBeNull();
    expect(empty.winRate).toBeNull();

    const zeroDeaths = computeCombatMetrics([
      makeRecord({ kills: 12, deaths: 0, headshots: 0, bodyshots: 0, legshots: 0 }),
    ]);
    expect(zeroDeaths.kd).toBe(12);
    expect(zeroDeaths.hsPct).toBeNull();
  });
});

describe('buildRankSummary', () => {
  it('calcula rrToPromote e risco de rebaixamento em tiers normais', () => {
    const asc = buildRankSummary({
      currentTierId: 22,
      currentTierName: 'Ascendant 2',
      currentRr: 68,
      currentElo: 1968,
      lastRrChange: 21,
      peakTierId: 24,
      peakTierName: 'Immortal 1',
      peakSeasonShort: 'e9a2',
    });
    expect(asc.rrProgressPct).toBe(68);
    expect(asc.rrToPromote).toBe(32);
    expect(asc.atDemotionRisk).toBe(false);
    expect(asc.isTopTier).toBe(false);

    const risk = buildRankSummary({
      currentTierId: 18,
      currentTierName: 'Diamond 1',
      currentRr: 0,
      currentElo: 1500,
      lastRrChange: -18,
      peakTierId: null,
      peakTierName: null,
      peakSeasonShort: null,
    });
    expect(risk.atDemotionRisk).toBe(true);
    expect(risk.rrToPromote).toBe(100);
  });

  it('trata Immortal/Radiant sem teto de 100 RR', () => {
    const imm = buildRankSummary({
      currentTierId: 25,
      currentTierName: 'Immortal 2',
      currentRr: 245,
      currentElo: 2345,
      lastRrChange: 15,
      peakTierId: 27,
      peakTierName: 'Radiant',
      peakSeasonShort: 'e9a3',
    });
    expect(imm.isTopTier).toBe(true);
    expect(imm.rrProgressPct).toBe(100);
    expect(imm.rrToPromote).toBeNull();
    expect(imm.atDemotionRisk).toBe(false);
  });
});

describe('aggregateByAgent and aggregateByMap', () => {
  it('agrupa e ordena por quantidade de partidas e winrate', () => {
    const records = [
      makeRecord({ matchId: '1', agentName: 'Jett', mapName: 'Ascent', won: true }),
      makeRecord({ matchId: '2', agentName: 'Jett', mapName: 'Bind', won: false }),
      makeRecord({ matchId: '3', agentName: 'Omen', mapName: 'Ascent', won: true }),
    ];

    const agents = aggregateByAgent(records);
    expect(agents[0]?.agentName).toBe('Jett');
    expect(agents[0]?.matchesCount).toBe(2);
    expect(agents[0]?.winRate).toBe(50);
    expect(agents[1]?.agentName).toBe('Omen');
    expect(agents[1]?.winRate).toBe(100);

    const maps = aggregateByMap(records);
    expect(maps[0]?.mapName).toBe('Ascent');
    expect(maps[0]?.matchesCount).toBe(2);
    expect(maps[0]?.winRate).toBe(100);
  });
});
