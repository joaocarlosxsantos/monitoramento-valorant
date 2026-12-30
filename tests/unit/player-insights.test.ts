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
  it('resolve funções oficiais (case-insensitive), inclui Miks/Hush/Veto e usa fallback unknown para agente futuro', () => {
    expect(getAgentRole('Jett')).toBe('duelist');
    expect(getAgentRole('Hush')).toBe('duelist');
    expect(getAgentRole('  oMeN  ')).toBe('controller');
    expect(getAgentRole('Miks')).toBe('controller');
    expect(getAgentRole('KAY/O')).toBe('initiator');
    expect(getAgentRole('kayo')).toBe('initiator');
    expect(getAgentRole('Killjoy')).toBe('sentinel');
    expect(getAgentRole('Veto')).toBe('sentinel');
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

  it('agrupa sessões com durationMs (<= 45 min pausa) e fallback startGap (<= 90 min), calcula tiltQueue e RR poupado com >= 20 por faixa', () => {
    const matches: MatchPlayerRecord[] = [];
    const events: MmrEvent[] = [];
    const now = new Date('2026-12-23T22:00:00.000Z');

    // 10 sessões de 4 partidas cada = 40 partidas (20 na faixa 1-2, 20 na faixa 3-4).
    // Partidas 1-2: vitórias fortes (+20 RR, ACS 240, K/D 1.8)
    // Partidas 3-4: derrotas com queda individual consistente (-20 RR, ACS 140, K/D 0.63)
    for (let s = 0; s < 10; s++) {
      const sessionBaseMs = now.getTime() - (9 - s) * 24 * 60 * 60 * 1000 - 3 * 60 * 60 * 1000;
      for (let g = 0; g < 4; g++) {
        const idx = s * 4 + g;
        // Sessão 0 usa fallback durationMs=0 com startGap=50min; demais usam durationMs=35min + pausa de 10min
        const useFallback = s === 0;
        const startedAt = new Date(
          sessionBaseMs + g * (useFallback ? 50 : 45) * 60 * 1000,
        ).toISOString();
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
    expect(res.analyzedMatchesCount).toBe(40);
    expect(res.sessionsCount).toBe(10);
    expect(res.rrCoverageCount).toBe(40);
    expect(res.currentSessionMatchesCount).toBe(4);
    expect(res.buckets.find((b) => b.range === '1-2')?.matchesCount).toBe(20);
    expect(res.buckets.find((b) => b.range === '3-4')?.matchesCount).toBe(20);
    expect(res.recommendedMaxMatchesPerSession).toBe(2);
    expect(res.estimatedRrSavedIfStopped).toBe(400); // 20 excess matches * -20 RR
    expect(res.verdict).toContain('Tendência de queda');
    expect(res.tiltQueue.afterLossQuickCount).toBe(10); // g=3 started <20min after g=2 loss in each session
    expect(res.tiltQueue.winRateAfterLossQuick).toBe(0);
    expect(res.tiltQueue.rrNetAfterLossQuick).toBe(-200);
  });

  it('achado #1: não dispara teto com < 20 jogos por faixa comparada nem em jogador sintético sem fadiga (50% WR)', () => {
    const now = new Date('2026-12-23T22:00:00.000Z');

    // Caso A: 16 partidas (8 por faixa) com queda forte -> amostra insuficiente por faixa
    const smallMatches: MatchPlayerRecord[] = [];
    for (let s = 0; s < 4; s++) {
      const sessionBaseMs = now.getTime() - (3 - s) * 24 * 60 * 60 * 1000 - 4 * 60 * 60 * 1000;
      for (let g = 0; g < 4; g++) {
        const idx = s * 4 + g;
        const isEarly = g < 2;
        smallMatches.push(
          makeMatch(idx, {
            matchId: `small-${idx}`,
            startedAt: new Date(sessionBaseMs + g * 45 * 60 * 1000).toISOString(),
            won: isEarly,
            kills: isEarly ? 22 : 10,
            deaths: isEarly ? 12 : 16,
            score: isEarly ? 4800 : 2800,
          }),
        );
      }
    }
    const smallRes = computeSessionFatigueInsight({ matches: smallMatches, mmrEvents: [], now });
    expect(smallRes.recommendedMaxMatchesPerSession).toBeNull();
    expect(smallRes.verdict).toContain('Amostra insuficiente');

    // Caso B: 12 sessões x 4 partidas = 48 partidas (24 por faixa), jogador sem fadiga (50% WR constante em todas as posições)
    const noFatigueMatches: MatchPlayerRecord[] = [];
    for (let s = 0; s < 12; s++) {
      const sessionBaseMs = now.getTime() - (11 - s) * 24 * 60 * 60 * 1000 - 4 * 60 * 60 * 1000;
      for (let g = 0; g < 4; g++) {
        const idx = s * 4 + g;
        const won = (s + g) % 2 === 0; // exatamente 50% WR em 1-2 e 50% WR em 3-4
        noFatigueMatches.push(
          makeMatch(idx, {
            matchId: `nf-${idx}`,
            startedAt: new Date(sessionBaseMs + g * 45 * 60 * 1000).toISOString(),
            won,
            kills: 16,
            deaths: 14,
            score: 4100,
          }),
        );
      }
    }
    const nfRes = computeSessionFatigueInsight({ matches: noFatigueMatches, mmrEvents: [], now });
    expect(nfRes.recommendedMaxMatchesPerSession).toBeNull();
    expect(nfRes.estimatedRrSavedIfStopped).toBeNull();
    expect(nfRes.verdict).toContain('permanece estável');
  });

  it('mitiga viés de sobrevivência: não recomenda teto baixo quando WR cai mas ACS/K/D/KAST permanecem estáveis', () => {
    const matches: MatchPlayerRecord[] = [];
    const now = new Date('2026-12-23T22:00:00.000Z');

    for (let s = 0; s < 10; s++) {
      const sessionBaseMs = now.getTime() - (9 - s) * 24 * 60 * 60 * 1000 - 4 * 60 * 60 * 1000;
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

  it('achados #2, #4, #8 e #10: não marca dreno com RR positivo, ordena drenos transitivamente com RR nulo e devolve verdict=null com < 5 jogos', () => {
    // #10: < 5 partidas -> poolConcentration.verdict === null
    const tiny = computePoolPlanInsight({
      matches: [makeMatch(0), makeMatch(1), makeMatch(2)],
      mmrEvents: [],
    });
    expect(tiny.poolConcentration.verdict).toBeNull();

    // #2: Lotus 2V-3D (40% WR) mas RR líquido +5 (+25 +25 -15 -15 -15) -> NÃO entra em rrDrains
    const matches: MatchPlayerRecord[] = [];
    const events: MmrEvent[] = [];
    const lotusDeltas = [25, 25, -15, -15, -15];
    for (let i = 0; i < 5; i++) {
      const m = makeMatch(i, {
        matchId: `lotus-pos-${i}`,
        mapName: 'Lotus',
        agentName: 'Omen',
        won: i < 2,
        kills: 10,
        deaths: 15,
        score: 2600,
      });
      matches.push(m);
      events.push(makeEvent(m.matchId, m.startedAt, lotusDeltas[i]!));
    }

    // #4: 4 mapas em dreno (um sem RR, e outros com -98, -20, -12). Independentemente da ordem, -98 e -20 devem ficar no top 2!
    const drainConfigs: Array<{ map: string; deltas: Array<number | null> }> = [
      { map: 'Icebox', deltas: [null, null, null] }, // RR nulo, WR 0%
      { map: 'Split', deltas: [-4, -4, -4] }, // -12 RR
      { map: 'Haven', deltas: [-7, -7, -6] }, // -20 RR
      { map: 'Breeze', deltas: [-33, -33, -32] }, // -98 RR
    ];
    let idx = 20;
    for (const cfg of drainConfigs) {
      for (const delta of cfg.deltas) {
        const m = makeMatch(idx++, {
          matchId: `drain-${cfg.map}-${idx}`,
          mapName: cfg.map,
          agentName: 'Reyna',
          won: false,
          kills: 8,
          deaths: 16,
          score: 2200,
        });
        matches.push(m);
        if (delta !== null) {
          events.push(makeEvent(m.matchId, m.startedAt, delta));
        }
      }
    }

    const res = computePoolPlanInsight({ matches, mmrEvents: events });
    expect(res.maps.rrDrains.some((m) => m.name === 'Lotus')).toBe(false);
    expect(res.maps.rrDrains.map((m) => m.name)).toEqual(['Breeze', 'Haven']);

    // Testa também a ordem reversa para garantir transitividade independente da ordem de entrada
    const resReversed = computePoolPlanInsight({
      matches: [...matches].reverse(),
      mmrEvents: [...events].reverse(),
    });
    expect(resReversed.maps.rrDrains.map((m) => m.name)).toEqual(['Breeze', 'Haven']);

    // #2 (RR null): mapa com WR baixo e sem RR fala em "WR baixo", nunca "perda de saldo"
    const nullOnly = computePoolPlanInsight({
      matches: matches.filter((m) => m.mapName === 'Icebox'),
      mmrEvents: [],
    });
    expect(nullOnly.maps.rrDrains[0]?.reasonPtBr).toContain('WR baixo');
    expect(nullOnly.maps.rrDrains[0]?.reasonPtBr).not.toContain('perda de saldo');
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

  it('achados #3, #5 e #12: devolve clutchClosing=null com < 3 clutches, reconhece Veto como sentinel e usa título Boa regularidade', () => {
    const matches = Array.from({ length: 10 }, (_, i) =>
      makeMatch(i, {
        matchId: `veto-${i}`,
        agentName: 'Veto',
        score: 4200, // ACS perfeitamente constante -> consistency 100
        damageDealt: 2400, // ADR 120 (neutro)
        damageReceived: 2400,
        roundStats: {
          roundsCount: 20,
          firstBloods: 1,
          firstDeaths: 1,
          kastRounds: 16, // 80% KAST
          clutchesWon: 0,
          clutchesAttempted: i < 2 ? 1 : 0, // apenas 2 clutches no total (< 3)
          plants: 1,
          defuses: 1,
          weaponKills: { Vandal: 14 },
        },
      }),
    );

    const diag = computePlaystyleDiagnosisInsight({ matches });
    expect(diag.primaryRole).toBe('sentinel');
    expect(diag.roleSharePct).toBe(100);
    expect(diag.pillars.clutchClosing).toBeNull();
    expect(diag.strengths.some((s) => s.title === 'Boa regularidade')).toBe(true);
    expect(diag.strengths.some((s) => s.title.includes('acima da média'))).toBe(false);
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

  it('achado #6: um único jogo no mapa ou agente não vira driver da semana (exige >= 2)', () => {
    const now = new Date('2026-12-23T18:00:00.000Z');
    const matches = [
      makeMatch(0, {
        matchId: 'single-1',
        startedAt: '2026-12-22T15:00:00.000Z',
        mapName: 'Lotus',
        agentName: 'Fade',
        won: true,
      }),
      makeMatch(1, {
        matchId: 'single-2',
        startedAt: '2026-12-21T15:00:00.000Z',
        mapName: 'Ascent',
        agentName: 'Jett',
        won: true,
      }),
      makeMatch(2, {
        matchId: 'single-3',
        startedAt: '2026-12-20T15:00:00.000Z',
        mapName: 'Bind',
        agentName: 'Omen',
        won: false,
      }),
    ];
    const events = [
      makeEvent('single-1', '2026-12-22T15:00:00.000Z', 25),
      makeEvent('single-2', '2026-12-21T15:00:00.000Z', 20),
      makeEvent('single-3', '2026-12-20T15:00:00.000Z', -25),
    ];

    const res = computeRecentDriversSummary({
      matches,
      mmrEvents: events,
      timezone: 'America/Sao_Paulo',
      now,
    });
    expect(res.matchesCount).toBe(3);
    expect(res.positiveDrivers.some((d) => d.category === 'map' || d.category === 'agent')).toBe(
      false,
    );
    expect(res.negativeDrivers.some((d) => d.category === 'map' || d.category === 'agent')).toBe(
      false,
    );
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
