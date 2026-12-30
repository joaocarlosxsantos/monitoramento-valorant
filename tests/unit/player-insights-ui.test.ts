import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

(globalThis as unknown as { React: typeof React }).React = React;

import {
  ConsistencyImpactPanel,
  PlayerInsightsSection,
  PlaystyleDiagnosisPanel,
  SessionFatiguePanel,
} from '@/components/dashboard/player-insights-section';
import { PoolPlanBanner } from '@/components/dashboard/pool-plan-banner';
import { RrDailyTimelineCard } from '@/components/dashboard/rr-daily-timeline';
import type {
  ConsistencyImpactInsight,
  PlayerInsightsSummary,
  PlaystyleDiagnosisInsight,
  PoolPlanInsight,
  RecentDriversSummary,
  RrDailyTimeline,
  SessionFatigueInsight,
} from '@/domain/types';

const sampleTimeline: RrDailyTimeline = {
  timezone: 'America/Sao_Paulo',
  days: [
    { localDate: '2026-12-24', isToday: false, rrNet: 18, matchesCount: 2 },
    { localDate: '2026-12-25', isToday: false, rrNet: -14, matchesCount: 1 },
    { localDate: '2026-12-26', isToday: false, rrNet: null, matchesCount: 0 },
    { localDate: '2026-12-27', isToday: false, rrNet: 24, matchesCount: 2 },
    { localDate: '2026-12-28', isToday: false, rrNet: -20, matchesCount: 2 },
    { localDate: '2026-12-29', isToday: false, rrNet: 32, matchesCount: 3 },
    { localDate: '2026-12-30', isToday: true, rrNet: 16, matchesCount: 2 },
  ],
  totalRrNet: 56,
  totalMatchesCount: 12,
};

const populatedRecentDrivers: RecentDriversSummary = {
  windowLabel: 'Últimos 7 dias + hoje',
  matchesCount: 12,
  rrNet: 56,
  positiveDrivers: [
    {
      category: 'map',
      summaryPtBr: '+42 RR na Lotus (3V-0D de Fade)',
      impactRr: 42,
    },
    {
      category: 'combat',
      summaryPtBr: 'KAST subiu +6,1pp vs sua média (74,2%)',
      impactRr: null,
    },
  ],
  negativeDrivers: [
    {
      category: 'time',
      summaryPtBr: '-34 RR jogando após 00h (0V-2D)',
      impactRr: -34,
    },
  ],
};

const populatedPlaystyle: PlaystyleDiagnosisInsight = {
  analyzedMatchesCount: 32,
  roundStatsMatchesCount: 28,
  primaryRole: 'controller',
  roleSharePct: 62.5,
  pillars: {
    opening: 48,
    combatImpact: 76,
    kastDiscipline: 61,
    clutchClosing: 72,
    consistency: 68,
  },
  strengths: [
    {
      code: 'STRONG_COMBAT_IMPACT',
      title: 'Impacto sólido em combate',
      evidence: 'ADR 154 (+12 dano líquido/round) e K/D 1.18 mantêm pressão constante.',
    },
  ],
  focusAreas: [
    {
      code: 'HIGH_FIRST_DEATHS_SUPPORT',
      title: 'First Deaths elevadas como Controlador',
      evidence: 'Você morre primeiro em 14,2% dos rounds (FK/FD 0.64).',
      actionTip: 'Jogue na 2ª linha de contato para manter smokes vivas no mid-round.',
    },
  ],
};

const populatedSessionFatigue: SessionFatigueInsight = {
  analyzedMatchesCount: 48,
  sessionsCount: 12,
  rrCoverageCount: 42,
  currentSessionMatchesCount: 4,
  buckets: [
    {
      range: '1-2',
      matchesCount: 22,
      winRate: 63.6,
      kd: 1.24,
      acs: 238,
      rrNet: 86,
      rrKnownMatchesCount: 20,
      isSmallSample: false,
    },
    {
      range: '3-4',
      matchesCount: 20,
      winRate: 45,
      kd: 1.01,
      acs: 204,
      rrNet: -18,
      rrKnownMatchesCount: 18,
      isSmallSample: false,
    },
    {
      range: '5+',
      matchesCount: 6,
      winRate: 33.3,
      kd: 0.86,
      acs: 182,
      rrNet: -48,
      rrKnownMatchesCount: 4,
      isSmallSample: false,
    },
  ],
  tiltQueue: {
    afterLossQuickCount: 7,
    winRateAfterLossQuick: 28.6,
    rrNetAfterLossQuick: -46,
    rrKnownAfterLossQuickCount: 6,
    baselineWinRate: 58.5,
  },
  recommendedMaxMatchesPerSession: 3,
  estimatedRrSavedIfStopped: 54,
  verdict:
    'Tendência de queda a partir da 4ª partida seguida. Teto sugerido: até 3 jogos por sessão.',
};

const populatedConsistency: ConsistencyImpactInsight = {
  analyzedMatchesCount: 32,
  acsDistribution: {
    p20: 158,
    p50: 214,
    p80: 276,
    stdDev: 44.2,
    label: 'regular',
  },
  winVsLoss: {
    winsCount: 18,
    lossesCount: 14,
    acsInWins: 236,
    acsInLosses: 184,
    kdInWins: 1.32,
    kdInLosses: 0.91,
    kastInWins: 76.4,
    kastInLosses: 64.1,
    diagnosisPtBr:
      'Nas derrotas seu ACS cai 52 pts — quando o jogo começa mal, vale desacelerar e jogar junto do time.',
  },
  closeMatches: {
    matchesCount: 9,
    wins: 3,
    losses: 6,
    draws: 0,
    winRate: 33.3,
    isSmallSample: false,
  },
};

const populatedPoolPlan: PoolPlanInsight = {
  analyzedMatchesCount: 40,
  rrCoverageCount: 34,
  poolConcentration: {
    uniqueAgentsLast20: 7,
    top2AgentsSharePct: 45,
    verdict: 'disperso',
  },
  maps: {
    pillars: [
      {
        name: 'Lotus',
        bestPair: 'Fade',
        matchesCount: 6,
        wins: 5,
        losses: 1,
        draws: 0,
        winRate: 83.3,
        acs: 224,
        kd: 1.28,
        rrNet: 58,
        rrKnownMatchesCount: 5,
        classification: 'pillar',
        reasonPtBr: 'Ponto forte com +58 RR (5V-1D). Melhor combo com Fade.',
        isSmallSample: false,
      },
    ],
    needsAdjustment: [
      {
        name: 'Ascent',
        bestPair: 'Omen',
        matchesCount: 6,
        wins: 2,
        losses: 4,
        draws: 0,
        winRate: 33.3,
        acs: 232,
        kd: 1.15,
        rrNet: -14,
        rrKnownMatchesCount: 6,
        classification: 'needs_adjustment',
        reasonPtBr: 'Bom impacto individual (ACS 232, K/D 1.15), mas WR de 33.3%.',
        isSmallSample: false,
      },
    ],
    rrDrains: [
      {
        name: 'Breeze',
        bestPair: null,
        matchesCount: 4,
        wins: 1,
        losses: 3,
        draws: 0,
        winRate: 25,
        acs: 168,
        kd: 0.81,
        rrNet: -52,
        rrKnownMatchesCount: 4,
        classification: 'rr_drain',
        reasonPtBr: 'Sinal inicial: Maior perda de saldo (-52 RR, 1V-3D) — revise agente ou posicionamento neste mapa.',
        isSmallSample: true,
      },
    ],
  },
  agents: {
    pillars: [
      {
        name: 'Omen',
        bestPair: 'Lotus',
        matchesCount: 12,
        wins: 8,
        losses: 4,
        draws: 0,
        winRate: 66.7,
        acs: 228,
        kd: 1.22,
        rrNet: 64,
        rrKnownMatchesCount: 10,
        classification: 'pillar',
        reasonPtBr: 'Ponto forte com +64 RR (8V-4D). Destaque no mapa Lotus.',
        isSmallSample: false,
      },
    ],
    needsAdjustment: [],
    rrDrains: [
      {
        name: 'Reyna',
        bestPair: null,
        matchesCount: 5,
        wins: 1,
        losses: 4,
        draws: 0,
        winRate: 20,
        acs: 175,
        kd: 0.84,
        rrNet: -48,
        rrKnownMatchesCount: 5,
        classification: 'rr_drain',
        reasonPtBr: 'Desempenho negativo (-48 RR, 1V-4D) — evite ou reduza este agente na fila competitiva.',
        isSmallSample: false,
      },
    ],
  },
};

const populatedInsights: PlayerInsightsSummary = {
  sessionFatigue: populatedSessionFatigue,
  poolPlan: populatedPoolPlan,
  playstyleDiagnosis: populatedPlaystyle,
  consistencyImpact: populatedConsistency,
  recentDrivers: populatedRecentDrivers,
};

describe('RrDailyTimelineCard with #5 Fatores da Semana (recentDrivers)', () => {
  it('renders positive and negative weekly driver chips cleanly', () => {
    const html = renderToStaticMarkup(
      React.createElement(RrDailyTimelineCard, {
        timeline: sampleTimeline,
        recentDrivers: populatedRecentDrivers,
      }),
    );

    expect(html).toContain('O que moveu seus últimos 7 dias');
    expect(html).toContain('+42 RR na Lotus (3V-0D de Fade)');
    expect(html).toContain('KAST subiu +6,1pp vs sua média (74,2%)');
    expect(html).toContain('-34 RR jogando após 00h (0V-2D)');
  });

  it('renders discreet small-sample message when matchesCount < 3', () => {
    const html = renderToStaticMarkup(
      React.createElement(RrDailyTimelineCard, {
        timeline: sampleTimeline,
        recentDrivers: {
          windowLabel: 'Últimos 7 dias + hoje',
          matchesCount: 2,
          rrNet: 12,
          positiveDrivers: [],
          negativeDrivers: [],
        },
      }),
    );

    expect(html).toContain('Poucas partidas nos últimos 7 dias para identificar fatores consistentes.');
  });
});

describe('PlayerInsightsSection (#3 Coach, #1 Sessão/Fadiga, #4 Consistência)', () => {
  it('renders populated Coach diagnosis with role badge, 5 pillars, strengths and focus areas', () => {
    const html = renderToStaticMarkup(
      React.createElement(PlayerInsightsSection, {
        insights: populatedInsights,
        initialTab: 'coach',
      }),
    );

    expect(html).toContain('Coach &amp; Insights Acionáveis');
    expect(html).toContain('bg-[#D62839]');
    expect(html).toContain('whitespace-nowrap');
    expect(html).toContain('aria-controls="insights-panel-coach"');
    expect(html).not.toContain('aria-controls="insights-panel-session"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain('Função: Controlador');
    expect(html).toContain('Abertura (Duelos)');
    expect(html).toContain('76/100');
    expect(html).toContain('Pontos Fortes');
    expect(html).toContain('Impacto sólido em combate');
    expect(html).toContain('Onde Focar Agora');
    expect(html).toContain('Jogue na 2ª linha de contato para manter smokes vivas no mid-round.');
    expect(html).not.toContain('NaN');
  });

  it('handles clutchClosing: null gracefully without showing NaN or 0/100', () => {
    const html = renderToStaticMarkup(
      React.createElement(PlaystyleDiagnosisPanel, {
        diagnosis: {
          ...populatedPlaystyle,
          pillars: {
            ...populatedPlaystyle.pillars,
            clutchClosing: null,
          },
        },
      }),
    );

    expect(html).toContain('Fechamento &amp; Clutch');
    expect(html).toContain('Amostra insuficiente');
    expect(html).not.toContain('NaN');
  });

  it('renders insufficient sample state for Coach diagnosis when analyzedMatchesCount < 10', () => {
    const html = renderToStaticMarkup(
      React.createElement(PlaystyleDiagnosisPanel, {
        diagnosis: {
          analyzedMatchesCount: 4,
          roundStatsMatchesCount: 4,
          primaryRole: 'duelist',
          roleSharePct: 75,
          pillars: {
            opening: null,
            combatImpact: null,
            kastDiscipline: null,
            clutchClosing: null,
            consistency: null,
          },
          strengths: [],
          focusAreas: [],
        },
      }),
    );

    expect(html).toContain('Amostra insuficiente para o diagnóstico completo por função');
    expect(html).toContain('Função parcial: Duelista');
  });

  it('renders populated Session Fatigue tab with active session, 3 buckets, RR coverage and Tilt Queue', () => {
    const html = renderToStaticMarkup(
      React.createElement(PlayerInsightsSection, {
        insights: populatedInsights,
        initialTab: 'session',
      }),
    );

    expect(html).toContain('Sessão ativa: 4 partidas');
    expect(html).toContain('Teto sugerido: até 3 jogos');
    expect(html).toContain('+54 RR preserváveis');
    expect(html).toContain('1ª–2ª partida');
    expect(html).toContain('3ª–4ª partida');
    expect(html).toContain('5ª+ partida');
    expect(html).toContain('Cobertura RR: 20/22');
    expect(html).toContain('Fila no Tilt (&lt; 20 min após derrota)');
    expect(html).toContain('-46 RR');
    expect(html).toContain('RR em 6/7');
  });

  it('renders Session Fatigue empty/small-sample states cleanly', () => {
    const html = renderToStaticMarkup(
      React.createElement(SessionFatiguePanel, {
        fatigue: {
          analyzedMatchesCount: 6,
          sessionsCount: 2,
          rrCoverageCount: 3,
          currentSessionMatchesCount: 0,
          buckets: [
            {
              range: '1-2',
              matchesCount: 4,
              winRate: 50,
              kd: 1.05,
              acs: 200,
              rrNet: null,
              rrKnownMatchesCount: 0,
              isSmallSample: true,
            },
            {
              range: '3-4',
              matchesCount: 2,
              winRate: 50,
              kd: 1.0,
              acs: 195,
              rrNet: null,
              rrKnownMatchesCount: 0,
              isSmallSample: true,
            },
            {
              range: '5+',
              matchesCount: 0,
              winRate: null,
              kd: null,
              acs: null,
              rrNet: null,
              rrKnownMatchesCount: 0,
              isSmallSample: false,
            },
          ],
          tiltQueue: {
            afterLossQuickCount: 0,
            winRateAfterLossQuick: null,
            rrNetAfterLossQuick: null,
            rrKnownAfterLossQuickCount: 0,
            baselineWinRate: 50,
          },
          recommendedMaxMatchesPerSession: null,
          estimatedRrSavedIfStopped: null,
          verdict: null,
        },
      }),
    );

    expect(html).toContain('Amostra insuficiente para detectar fadiga de sessão');
    expect(html).toContain('Sem jogos nesta faixa.');
    expect(html).toContain('Nenhuma partida puxada em menos de 20 minutos após derrota');
    expect(html).not.toContain('NaN');
  });

  it('renders populated Consistency & Close Matches tab cleanly', () => {
    const html = renderToStaticMarkup(
      React.createElement(PlayerInsightsSection, {
        insights: populatedInsights,
        initialTab: 'consistency',
      }),
    );

    expect(html).toContain('Piso · Mediana · Teto (ACS)');
    expect(html).toContain('Regular');
    expect(html).toContain('158');
    expect(html).toContain('214');
    expect(html).toContain('276');
    expect(html).toContain('Jogos Apertados (13-10 / 13-11 / OT)');
    expect(html).toContain('Vitórias vs. Derrotas');
    expect(html).toContain('Nas derrotas seu ACS cai 52 pts');
  });

  it('renders insufficient sample state for ConsistencyImpactPanel', () => {
    const html = renderToStaticMarkup(
      React.createElement(ConsistencyImpactPanel, {
        consistency: {
          analyzedMatchesCount: 5,
          acsDistribution: { p20: null, p50: null, p80: null, stdDev: null, label: null },
          winVsLoss: {
            winsCount: 3,
            lossesCount: 2,
            acsInWins: null,
            acsInLosses: null,
            kdInWins: null,
            kdInLosses: null,
            kastInWins: null,
            kastInLosses: null,
            diagnosisPtBr: null,
          },
          closeMatches: {
            matchesCount: 0,
            wins: 0,
            losses: 0,
            draws: 0,
            winRate: null,
            isSmallSample: true,
          },
        },
      }),
    );

    expect(html).toContain('Amostra insuficiente para análise de consistência e fechamento');
    expect(html).not.toContain('NaN');
  });
});

describe('PoolPlanBanner (#2 Plano de Pool)', () => {
  it('renders maps pool plan with Pillars, Needs Adjustment, RR Drains and partial RR coverage', () => {
    const html = renderToStaticMarkup(
      React.createElement(PoolPlanBanner, {
        poolPlan: populatedPoolPlan,
        scope: 'maps',
      }),
    );

    expect(html).toContain('Plano de Pool · Mapas');
    expect(html).toContain('Pilares');
    expect(html).toContain('Lotus');
    expect(html).toContain('+58 RR');
    expect(html).toContain('RR em 5/6');
    expect(html).toContain('Em Ajuste');
    expect(html).toContain('Ascent');
    expect(html).toContain('Drenos de RR');
    expect(html).toContain('Breeze');
    expect(html).toContain('sinal inicial');
    // Pool concentration badge is only for agents tab
    expect(html).not.toContain('Pool disperso');
  });

  it('renders agents pool plan with poolConcentration badge when verdict !== null', () => {
    const html = renderToStaticMarkup(
      React.createElement(PoolPlanBanner, {
        poolPlan: populatedPoolPlan,
        scope: 'agents',
      }),
    );

    expect(html).toContain('Plano de Pool · Agentes');
    expect(html).toContain('Pool disperso');
    expect(html).toContain('7 agentes nos últimos 20 jogos');
    expect(html).toContain('Omen');
    expect(html).toContain('Reyna');
  });

  it('omits poolConcentration badge when verdict is null and distinguishes insufficient sample vs balanced pool', () => {
    const insufficientPlan: PoolPlanInsight = {
      analyzedMatchesCount: 2,
      rrCoverageCount: 1,
      poolConcentration: {
        uniqueAgentsLast20: 2,
        top2AgentsSharePct: 100,
        verdict: null,
      },
      maps: { pillars: [], needsAdjustment: [], rrDrains: [] },
      agents: { pillars: [], needsAdjustment: [], rrDrains: [] },
    };

    const insufficientHtml = renderToStaticMarkup(
      React.createElement(PoolPlanBanner, {
        poolPlan: insufficientPlan,
        scope: 'agents',
      }),
    );

    expect(insufficientHtml).toContain('Amostra insuficiente para classificar pilares ou drenos de RR');
    expect(insufficientHtml).not.toContain('Pool focado');
    expect(insufficientHtml).not.toContain('Pool equilibrado');
    expect(insufficientHtml).not.toContain('Pool disperso');

    const balancedPlan: PoolPlanInsight = {
      ...insufficientPlan,
      analyzedMatchesCount: 12,
      rrCoverageCount: 10,
    };

    const balancedHtml = renderToStaticMarkup(
      React.createElement(PoolPlanBanner, {
        poolPlan: balancedPlan,
        scope: 'maps',
      }),
    );

    expect(balancedHtml).toContain(
      'Sem destaques extremos na amostra atual (desempenho equilibrado entre os mapas).',
    );
    expect(balancedHtml).not.toContain('Amostra insuficiente');
  });
});
