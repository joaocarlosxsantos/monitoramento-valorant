import { describe, expect, it } from 'vitest';
import { getAgentRole } from '@/domain/agent-roles';
import {
  buildPlayerInsightsSummary,
  computeConsistencyImpactInsight,
  computePlaystyleDiagnosisInsight,
  computePoolPlanInsight,
  computeRecentDriversSummary,
  computeSessionFatigueInsight,
} from '@/domain/player-insights';
import type { MatchPlayerRecord, MmrEvent } from '@/domain/types';

function makeMatch(
  index: number,
  overrides: Partial<MatchPlayerRecord> = {},
): MatchPlayerRecord {
  const baseMs = new Date('2026-12-23T18:00:00.000Z').getTime();
  return {
    matchId: `match-${index}`,
    puuid: 'puuid-1',
    region: 'br',
    platform: 'pc',
    queueId: 'competitive',
    queueName: 'Competitive',
    seasonId: 'e9a3',
    mapId: null,
    mapName: 'Ascent',
    startedAt: new Date(baseMs - index * 3 * 60 * 60 * 1000).toISOString(),
    durationMs: 35 * 60 * 1000,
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
    tierIdAtMatch: 16,
    kills: 18,
    deaths: 12,
    assists: 5,
    score: 4400, // ACS 220
    headshots: 10,
    bodyshots: 30,
    legshots: 5,
    damageDealt: 3000, // ADR 150
    damageReceived: 2400,
    roundsWon: 13,
    roundsLost: 7,
    partyMembers: [],
    roundStats: {
      roundsCount: 20,
      firstBloods: 3,
      firstDeaths: 2,
      kastRounds: 15, // 75%
      clutchesWon: 1,
      clutchesAttempted: 2,
      plants: 1,
      defuses: 1,
      weaponKills: { Vandal: 14 },
    },
    ...overrides,
  };
}

function makeEvent(matchId: string, playedAt: string, rrDelta: number): MmrEvent {
  return {
    matchId,
    playedAt,
    seasonId: 'e9a3',
    seasonShort: 'e9a3',
    mapId: null,
    mapName: 'Ascent',
    tierId: 16,
    tierName: 'Platinum 2',
    rrAfter: 50,
    eloAfter: 1550,
    rrDelta,
    refundedRr: 0,
  };
}

describe('agent-roles', () => {
  it('resolve funções oficiais (case-insensitive) e usa fallback unknown para agente futuro', () => {
    expect(getAgentRole('Jett')).toBe('duelist');
    expect(getAgentRole('  oMeN  ')).toBe('controller');
    expect(getAgentRole('KAY/O')).toBe('initiator');
    expect(getAgentRole('kayo')).toBe('initiator');
    expect(getAgentRole('Killjoy')).toBe('sentinel');
    expect(getAgentRole('NovoAgenteRiot2027')).toBe('unknown');
    expect(getAgentRole('')).toBe('unknown');
    expect(getAgentRole(null)).toBe('unknown');
  });
});

describe('computeSessionFatigueInsight (#1)', () => {
  it('retorna verdict e teto nulos abaixo da amostra mínima (< 15 partidas ou < 4 sessões)', () => {
    const matches = Array.from({ length: 10 }, (_, i) => makeMatch(i));
    const res = computeSessionFatigueInsight({
      matches,
      mmrEvents: [],
      now: new Date('2026-12-23T19:00:00.000Z'),
    });

    expect(res.analyzedMatchesCount).toBe(10);
    expect(res.recommendedMaxMatchesPerSession).toBeNull();
    expect(res.estimatedRrSavedIfStopped).toBeNull();
    expect(res.verdict).toBeNull();
    // RR ausente nunca vira 0
    for (const bucket of res.buckets) {
      expect(bucket.rrNet).toBeNull();
      expect(bucket.rrKnownMatchesCount).toBe(0);
    }
  });

  it('agrupa sessões com durationMs (<= 45 min pausa) e fallback startGap (<= 90 min), calcula tiltQueue e RR poupado', () => {
    const matches: MatchPlayerRecord[] = [];
    const events: MmrEvent[] = [];
    const now = new Date('2026-12-23T22:00:00.000Z');

    // 4 sessões de 4 partidas cada = 16 partidas.
    // Partidas 1-2: vitórias fortes (+20 RR, ACS 240, K/D 1.6)
    // Partidas 3-4: derrotas com queda individual (-20 RR, ACS 140, K/D 0.65)
    for (let s = 0; s < 4; s++) {
      const sessionBaseMs = now.getTime() - (3 - s) * 24 * 60 * 60 * 1000 - 3 * 60 * 60 * 1000;
      for (let g = 0; g < 4; g++) {
        const idx = s * 4 + g;
        // Sessão 0 usa fallback durationMs=0 com startGap=50min; demais usam durationMs=35min + pausa de 10min
        const useFallback = s === 0;
        const startedAt = new Date(sessionBaseMs + g * (useFallback ? 50 : 45) * 60 * 1000).toISOString();
        const isEarly = g < 2;
        matches.push(
          makeMatch(idx, {
            matchId: `s${s}-g${g}`,
            startedAt,
            durationMs: useFallback ? 0 : 35 * 60 * 1000,
            won: isEarly,
            roundsWon: isEarly ? 13 : 6,
            roundsLost: isEarly ? 7 : 13,
            kills: isEarly ? 22 : 10,
            deaths: isEarly ? 12 : 16,
            score: isEarly ? 4800 : 2800,
            roundStats: {
              roundsCount: 20,
              firstBloods: isEarly ? 4 : 1,
              firstDeaths: isEarly ? 1 : 4,
              kastRounds: isEarly ? 16 : 11,
              clutchesWon: 0,
              clutchesAttempted: 0,
              plants: 0,
              defuses: 0,
              weaponKills: { Vandal: 10 },
            },
          }),
        );
        events.push(makeEvent(`s${s}-g${g}`, startedAt, isEarly ? 20 : -20));
      }
    }

    const res = computeSessionFatigueInsight({ matches, mmrEvents: events, now });
    expect(res.analyzedMatchesCount).toBe(16);
    expect(res.sessionsCount).toBe(4);
    expect(res.rrCoverageCount).toBe(16);
    expect(res.currentSessionMatchesCount).toBe(4);
    expect(res.buckets.find((b) => b.range === '1-2')?.matchesCount).toBe(8);
    expect(res.buckets.find((b) => b.range === '3-4')?.matchesCount).toBe(8);
    expect(res.recommendedMaxMatchesPerSession).toBe(2);
    expect(res.estimatedRrSavedIfStopped).toBe(160); // 8 excess matches * -20 RR
    expect(res.verdict).toContain('3ª partida');
    expect(res.tiltQueue.afterLossQuickCount).toBe(4); // g=3 started <20min after g=2 loss in each session
    expect(res.tiltQueue.winRateAfterLossQuick).toBe(0);
    expect(res.tiltQueue.rrNetAfterLossQuick).toBe(-80);
  });

  it('mitiga viés de sobrevivência: não recomenda teto baixo quando WR cai mas ACS/K/D/KAST permanecem estáveis', () => {
    const matches: MatchPlayerRecord[] = [];
    const now = new Date('2026-12-23T22:00:00.000Z');

    for (let s = 0; s < 4; s++) {
      const sessionBaseMs = now.getTime() - (3 - s) * 24 * 60 * 60 * 1000 - 4 * 60 * 60 * 1000;
      for (let g = 0; g < 4; g++) {
        const idx = s * 4 + g;
        const startedAt = new Date(sessionBaseMs + g * 45 * 60 * 1000).toISOString();
        const isEarly = g < 2;
        matches.push(
          makeMatch(idx, {
            matchId: `surv-${idx}`,
            startedAt,
            durationMs: 35 * 60 * 1000,
            won: isEarly, // WR cai de 100% para 0%
            // Mas desempenho individual idêntico!
            kills: 20,
            deaths: 12,
            score: 4600,
            roundStats: {
              roundsCount: 20,
              firstBloods: 3,
              firstDeaths: 2,
              kastRounds: 15,
              clutchesWon: 1,
              clutchesAttempted: 2,
              plants: 1,
              defuses: 1,
              weaponKills: { Vandal: 15 },
            },
          }),
        );
      }
    }

    const res = computeSessionFatigueInsight({ matches, mmrEvents: [], now });
    expect(res.recommendedMaxMatchesPerSession).toBeNull();
    expect(res.estimatedRrSavedIfStopped).toBeNull();
    expect(res.verdict).toContain('desempenho individual');
  });
});

describe('computePoolPlanInsight (#2)', () => {
  it('classifica pilares, em ajuste e drenos de RR sem jamais sugerir evitar mapa', () => {
    const matches: MatchPlayerRecord[] = [];
    const events: MmrEvent[] = [];

    // 4 vitórias na Lotus de Fade (+80 RR) -> pillar
    for (let i = 0; i < 4; i++) {
      const m = makeMatch(i, {
        matchId: `lotus-${i}`,
        mapName: 'Lotus',
        agentName: 'Fade',
        won: true,
        kills: 20,
        deaths: 12,
        score: 4500,
      });
      matches.push(m);
      events.push(makeEvent(m.matchId, m.startedAt, 20));
    }

    // 4 derrotas na Breeze de Reyna (-80 RR, K/D 0.6) -> rr_drain (tanto mapa quanto agente)
    for (let i = 0; i < 4; i++) {
      const m = makeMatch(10 + i, {
        matchId: `breeze-${i}`,
        mapName: 'Breeze',
        agentName: 'Reyna',
        won: false,
        kills: 9,
        deaths: 15,
        score: 2600,
      });
      matches.push(m);
      events.push(makeEvent(m.matchId, m.startedAt, -20));
    }

    // 4 jogos na Ascent (1V-3D, mas ACS 260 e K/D 1.35) -> needs_adjustment
    for (let i = 0; i < 4; i++) {
      const m = makeMatch(20 + i, {
        matchId: `ascent-${i}`,
        mapName: 'Ascent',
        agentName: 'Omen',
        won: i === 0,
        kills: 24,
        deaths: 16,
        score: 5200,
      });
      matches.push(m);
      // Sem eventos de RR na Ascent para testar rrNet === null (nunca 0)
    }

    const res = computePoolPlanInsight({ matches, mmrEvents: events });

    expect(res.analyzedMatchesCount).toBe(12);
    expect(res.rrCoverageCount).toBe(8);
    expect(res.poolConcentration.uniqueAgentsLast20).toBe(3);
    expect(res.poolConcentration.verdict).toBe('focado');

    expect(res.maps.pillars[0]?.name).toBe('Lotus');
    expect(res.maps.pillars[0]?.rrNet).toBe(80);
    expect(res.maps.pillars[0]?.bestPair).toBe('Fade');
    expect(res.maps.pillars[0]?.isSmallSample).toBe(true); // 4 < 5

    expect(res.maps.needsAdjustment[0]?.name).toBe('Ascent');
    expect(res.maps.needsAdjustment[0]?.rrNet).toBeNull();
    expect(res.maps.needsAdjustment[0]?.rrKnownMatchesCount).toBe(0);

    const breezeDrain = res.maps.rrDrains.find((m) => m.name === 'Breeze');
    expect(breezeDrain).toBeDefined();
    expect(breezeDrain?.rrNet).toBe(-80);
    // Regra crítica: nunca sugerir "evite jogar o mapa" / "evite o mapa"
    expect(breezeDrain?.reasonPtBr.toLowerCase()).not.toContain('evite');
    expect(breezeDrain?.reasonPtBr.toLowerCase()).toContain('revise');

    const reynaDrain = res.agents.rrDrains.find((a) => a.name === 'Reyna');
    expect(reynaDrain).toBeDefined();
    expect(reynaDrain?.reasonPtBr.toLowerCase()).toContain('evite');
  });
});

describe('computePlaystyleDiagnosisInsight (#3)', () => {
  it('calibra First Deaths pela função: penaliza Controlador com FD% > 12%, mas não Duelista com FK/FD >= 0.95', () => {
    const controllerMatches = Array.from({ length: 10 }, (_, i) =>
      makeMatch(i, {
        matchId: `ctrl-${i}`,
        agentName: 'Omen',
        roundStats: {
          roundsCount: 20,
          firstBloods: 2,
          firstDeaths: 3, // 15% FD
          kastRounds: 15,
          clutchesWon: 1,
          clutchesAttempted: 2,
          plants: 1,
          defuses: 1,
          weaponKills: { Vandal: 14 },
        },
      }),
    );

    const ctrlDiag = computePlaystyleDiagnosisInsight({ matches: controllerMatches });
    expect(ctrlDiag.primaryRole).toBe('controller');
    expect(ctrlDiag.focusAreas.some((f) => f.code === 'HIGH_FIRST_DEATH_SUPPORT')).toBe(true);

    const duelistMatches = Array.from({ length: 10 }, (_, i) =>
      makeMatch(i, {
        matchId: `duel-${i}`,
        agentName: 'Jett',
        roundStats: {
          roundsCount: 20,
          firstBloods: 3,
          firstDeaths: 3, // 15% FD, mas FK/FD = 1.0 (>= 0.95)
          kastRounds: 15,
          clutchesWon: 1,
          clutchesAttempted: 2,
          plants: 0,
          defuses: 0,
          weaponKills: { Vandal: 14 },
        },
      }),
    );

    const duelDiag = computePlaystyleDiagnosisInsight({ matches: duelistMatches });
    expect(duelDiag.primaryRole).toBe('duelist');
    expect(duelDiag.focusAreas.some((f) => f.code.includes('FIRST_DEATH') || f.code.includes('OPENING'))).toBe(
      false,
    );
  });

  it('trata agentes desconhecidos futuros com fallback flex sem quebrar', () => {
    const matches = Array.from({ length: 10 }, (_, i) =>
      makeMatch(i, { matchId: `unk-${i}`, agentName: 'FutureAgentX' }),
    );
    const diag = computePlaystyleDiagnosisInsight({ matches });
    expect(diag.primaryRole).toBe('flex');
    expect(diag.roleSharePct).toBe(0);
    expect(diag.pillars.combatImpact).not.toBeNull();
  });
});

describe('computeConsistencyImpactInsight (#4)', () => {
  it('calcula p20/p50/p80, diagnóstico calibrado V vs D e jogos apertados (<= 3 rounds ou OT)', () => {
    const matches: MatchPlayerRecord[] = [];
    // 5 vitórias (ACS 260) e 5 derrotas (ACS 180 -> queda de 80 pts >= 55)
    for (let i = 0; i < 5; i++) {
      matches.push(
        makeMatch(i, {
          matchId: `win-${i}`,
          won: true,
          roundsWon: 13,
          roundsLost: 11, // apertado (diff 2)
          roundsPlayed: 24,
          score: 24 * 260,
        }),
      );
    }
    for (let i = 0; i < 5; i++) {
      matches.push(
        makeMatch(10 + i, {
          matchId: `loss-${i}`,
          won: false,
          roundsWon: 12,
          roundsLost: 14, // OT (roundsPlayed 26 > 24)
          roundsPlayed: 26,
          score: 26 * 180,
        }),
      );
    }

    const res = computeConsistencyImpactInsight({ matches });
    expect(res.analyzedMatchesCount).toBe(10);
    expect(res.acsDistribution.p20).toBe(180);
    expect(res.acsDistribution.p50).toBe(220);
    expect(res.acsDistribution.p80).toBe(260);
    expect(res.acsDistribution.stdDev).toBe(40);
    expect(res.acsDistribution.label).toBe('regular');

    expect(res.winVsLoss.winsCount).toBe(5);
    expect(res.winVsLoss.lossesCount).toBe(5);
    expect(res.winVsLoss.diagnosisPtBr).toContain('despenca');

    expect(res.closeMatches.matchesCount).toBe(10);
    expect(res.closeMatches.wins).toBe(5);
    expect(res.closeMatches.losses).toBe(5);
    expect(res.closeMatches.winRate).toBe(50);
    expect(res.closeMatches.isSmallSample).toBe(false);
  });
});

describe('computeRecentDriversSummary (#5)', () => {
  it('retorna listas vazias abaixo de 3 partidas na janela e evita duplicar categorias quando >= 3', () => {
    const now = new Date('2026-12-23T18:00:00.000Z');
    const tooFew = computeRecentDriversSummary({
      matches: [makeMatch(0), makeMatch(1)],
      mmrEvents: [],
      timezone: 'America/Sao_Paulo',
      now,
    });
    expect(tooFew.matchesCount).toBe(2);
    expect(tooFew.positiveDrivers).toEqual([]);
    expect(tooFew.negativeDrivers).toEqual([]);

    // 6 partidas na janela: 3 vitórias (+60 RR Lotus/Fade/tarde/grupo) e 3 derrotas (-60 RR Breeze/Reyna/madrugada/solo)
    const matches: MatchPlayerRecord[] = [];
    const events: MmrEvent[] = [];
    for (let i = 0; i < 3; i++) {
      const ts = new Date(`2026-12-22T17:${10 + i}:00.000Z`).toISOString(); // 14h BRT (tarde)
      const m = makeMatch(i, {
        matchId: `pos-${i}`,
        startedAt: ts,
        mapName: 'Lotus',
        agentName: 'Fade',
        won: true,
        partyMembers: [{ puuid: 'duo-1', name: 'Parceiro', tag: 'BR1' }],
      });
      matches.push(m);
      events.push(makeEvent(m.matchId, ts, 20));
    }
    for (let i = 0; i < 3; i++) {
      const ts = new Date(`2026-12-21T04:${10 + i}:00.000Z`).toISOString(); // 01h BRT (madrugada)
      const m = makeMatch(10 + i, {
        matchId: `neg-${i}`,
        startedAt: ts,
        mapName: 'Breeze',
        agentName: 'Reyna',
        won: false,
        partyMembers: [],
      });
      matches.push(m);
      events.push(makeEvent(m.matchId, ts, -20));
    }

    const res = computeRecentDriversSummary({
      matches,
      mmrEvents: events,
      timezone: 'America/Sao_Paulo',
      now,
    });
    expect(res.matchesCount).toBe(6);
    expect(res.rrNet).toBe(0);
    expect(res.positiveDrivers.length).toBeLessThanOrEqual(2);
    expect(res.negativeDrivers.length).toBeLessThanOrEqual(2);
    expect(res.positiveDrivers.length).toBeGreaterThan(0);
    expect(res.negativeDrivers.length).toBeGreaterThan(0);

    const posCategories = new Set(res.positiveDrivers.map((d) => d.category));
    const negCategories = new Set(res.negativeDrivers.map((d) => d.category));
    expect(posCategories.size).toBe(res.positiveDrivers.length);
    expect(negCategories.size).toBe(res.negativeDrivers.length);
  });

  it('buildPlayerInsightsSummary agrega todos os 5 blocos de forma determinística', () => {
    const now = new Date('2026-12-23T18:00:00.000Z');
    const summary = buildPlayerInsightsSummary({
      matches: [makeMatch(0)],
      mmrEvents: [],
      timezone: 'America/Sao_Paulo',
      now,
    });
    expect(summary).toHaveProperty('sessionFatigue');
    expect(summary).toHaveProperty('poolPlan');
    expect(summary).toHaveProperty('playstyleDiagnosis');
    expect(summary).toHaveProperty('consistencyImpact');
    expect(summary).toHaveProperty('recentDrivers');
  });
});
