import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';

(globalThis as unknown as { React: typeof React }).React = React;
import {
  DashboardLeftRail,
  DashboardQuickNavBar,
  LEFT_RAIL_NAV_ITEMS,
  QUICK_NAV_ITEMS,
  pickClosestSectionId,
  prefersReducedMotion,
} from '@/components/dashboard/dashboard-side-nav';
import {
  PartyStatsSection,
  getInitialPartyTab,
} from '@/components/dashboard/party-stats-section';
import { PersonalRecordsBlock } from '@/components/dashboard/personal-records-block';
import { RankProgressCard } from '@/components/dashboard/rank-progress-card';
import { RoundStatsSection } from '@/components/dashboard/round-stats-section';
import { TimePerformanceSection } from '@/components/dashboard/time-performance-section';
import { RecentAccountsList } from '@/components/search/recent-accounts-list';
import type {
  AccountProfile,
  PartyStatsSummary,
  PersonalRecordsSummary,
  RankSummary,
  RoundStatsSummary,
  TimePerformanceSummary,
  TodaySummary,
} from '@/domain/types';

const sampleAccount: AccountProfile = {
  puuid: 'puuid-test-1',
  gameName: 'Aspas',
  tagLine: 'BR1',
  region: 'br',
  platform: 'pc',
  accountLevel: 312,
  cardSmallUrl: null,
  cardWideUrl: null,
};

const sampleRank: RankSummary = {
  currentTierId: 21,
  currentTierName: 'Ascendente 1',
  currentRr: 64,
  currentElo: 1864,
  lastRrChange: 22,
  rrProgressPct: 64,
  rrToPromote: 36,
  atDemotionRisk: false,
  isTopTier: false,
  peakTierId: 24,
  peakTierName: 'Imortal 1',
  peakSeasonShort: 'e9a2',
};

const sampleToday: TodaySummary = {
  timezone: 'America/Sao_Paulo',
  localDate: '2026-12-29',
  matchesCount: 3,
  wins: 2,
  losses: 1,
  draws: 0,
  rrGained: 44,
  rrLost: 16,
  rrNet: 28,
  eloStartOfDay: 1836,
  eloEndOfDay: 1864,
  winRate: 66.7,
  kd: 1.32,
  kda: 1.75,
  acs: 256,
  hsPct: 29.4,
  adr: 164.2,
  damageDeltaPerRound: 18.5,
  streak: { type: 'win', count: 2 },
  partialStats: false,
  matches: [],
};

const samplePartyStats: PartyStatsSummary = {
  analyzedMatchesCount: 12,
  soloMatchesCount: 5,
  duos: [
    {
      category: 'duo',
      partySize: 2,
      members: [{ name: 'Less', tag: 'BR1' }],
      matchesCount: 5,
      wins: 4,
      losses: 1,
      draws: 0,
      winRate: 80,
      isSmallSample: false,
    },
  ],
  trios: [],
  squads: [
    {
      category: 'squad',
      partySize: 4,
      members: [
        { name: 'Less', tag: 'BR1' },
        { name: 'Cauanzin', tag: 'BR1' },
        { name: 'Tuyz', tag: 'BR1' },
      ],
      matchesCount: 2,
      wins: 1,
      losses: 1,
      draws: 0,
      winRate: 50,
      isSmallSample: true,
    },
  ],
};

const sampleTimePerformance: TimePerformanceSummary = {
  analyzedMatchesCount: 10,
  timezone: 'America/Sao_Paulo',
  periods: [
    {
      id: 'morning',
      label: 'Manhã',
      sublabel: '06h–11h',
      matchesCount: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      winRate: null,
      kd: null,
      acs: null,
      isSmallSample: false,
    },
    {
      id: 'night',
      label: 'Noite',
      sublabel: '18h–23h',
      matchesCount: 10,
      wins: 7,
      losses: 3,
      draws: 0,
      winRate: 70,
      kd: 1.28,
      acs: 245,
      isSmallSample: false,
    },
  ],
  weekdays: [
    {
      id: 'mon',
      label: 'Seg',
      sublabel: 'Segunda',
      matchesCount: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      winRate: null,
      kd: null,
      acs: null,
      isSmallSample: false,
    },
    {
      id: 'fri',
      label: 'Sex',
      sublabel: 'Sexta',
      matchesCount: 10,
      wins: 7,
      losses: 3,
      draws: 0,
      winRate: 70,
      kd: 1.28,
      acs: 245,
      isSmallSample: false,
    },
  ],
  bestPeriod: {
    id: 'night',
    label: 'Noite',
    sublabel: '18h–23h',
    matchesCount: 10,
    wins: 7,
    losses: 3,
    draws: 0,
    winRate: 70,
    kd: 1.28,
    acs: 245,
    isSmallSample: false,
  },
  worstPeriod: null,
  bestWeekday: {
    id: 'fri',
    label: 'Sex',
    sublabel: 'Sexta',
    matchesCount: 10,
    wins: 7,
    losses: 3,
    draws: 0,
    winRate: 70,
    kd: 1.28,
    acs: 245,
    isSmallSample: false,
  },
  worstWeekday: null,
};

const samplePersonalRecords: PersonalRecordsSummary = {
  analyzedMatchesCount: 15,
  timezone: 'America/Sao_Paulo',
  mostKills: {
    value: 34,
    matchId: 'm1',
    mapName: 'Ascent',
    agentName: 'Jett',
    playedAt: '2026-12-28T21:00:00.000Z',
    localDate: '2026-12-28',
  },
  highestAcs: {
    value: 352.4,
    matchId: 'm1',
    mapName: 'Ascent',
    agentName: 'Jett',
    playedAt: '2026-12-28T21:00:00.000Z',
    localDate: '2026-12-28',
  },
  highestHsPct: {
    value: 41.2,
    matchId: 'm2',
    mapName: 'Haven',
    agentName: 'Raze',
    playedAt: '2026-12-27T21:00:00.000Z',
    localDate: '2026-12-27',
  },
  longestWinStreak: {
    value: 5,
    matchId: 'm3',
    mapName: 'Bind',
    agentName: 'Jett',
    playedAt: '2026-12-26T21:00:00.000Z',
    localDate: '2026-12-26',
  },
};

const sampleRoundStats: RoundStatsSummary = {
  analyzedMatchesCount: 10,
  totalRounds: 210,
  kastPct: 74.5,
  firstBloods: 32,
  firstDeaths: 20,
  fkFdRatio: 1.6,
  firstBloodRatePct: 15.2,
  clutchesWon: 4,
  clutchesAttempted: 10,
  clutchWinRatePct: 40,
  plants: 14,
  defuses: 7,
  topWeapons: [{ weaponName: 'Vandal', kills: 120, sharePct: 62.5 }],
};

describe('RecentAccountsList', () => {
  it('returns empty markup in default grid mode when empty', () => {
    const html = renderToStaticMarkup(
      React.createElement(RecentAccountsList, { variant: 'grid', initialAccounts: [] }),
    );
    expect(html).toBe('');
  });

  it('renders tactical fallback in sidebar mode when empty (no fake accounts)', () => {
    const html = renderToStaticMarkup(
      React.createElement(RecentAccountsList, { variant: 'sidebar', initialAccounts: [] }),
    );
    expect(html).toContain('Acesso Rápido &amp; O que você vê');
    expect(html).toContain('Saldo líquido de RR no seu fuso IANA');
    expect(html).toContain('Elo atual, meta local e histórico de 7 dias');
    expect(html).not.toContain('Remover');
  });

  it('renders accounts list with accessible remove button in sidebar mode', () => {
    const html = renderToStaticMarkup(
      React.createElement(RecentAccountsList, {
        variant: 'sidebar',
        initialAccounts: [
          {
            region: 'br',
            name: 'Aspas',
            tag: 'BR1',
            lastTierId: 21,
            lastTierName: 'Ascendente 1',
            lastRr: 64,
            viewedAt: '2026-12-29T12:00:00.000Z',
          },
        ],
      }),
    );
    expect(html).toContain('Contas recentes (neste navegador)');
    expect(html).toContain('Aspas');
    expect(html).toContain('#BR1');
    expect(html).toContain('Ascendente 1 · 64 RR');
    expect(html).toContain('Remover Aspas#BR1 das contas recentes');
    expect(html).toContain('min-h-11 min-w-11');
  });
});

describe('DashboardLeftRail and DashboardQuickNavBar', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalWindow === undefined) {
      Reflect.deleteProperty(globalThis, 'window');
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
  });

  it('renders all 8 left rail anchor links, mini-status and sync cooldown', () => {
    const html = renderToStaticMarkup(
      React.createElement(DashboardLeftRail, {
        account: sampleAccount,
        rank: sampleRank,
        today: sampleToday,
        cooldownSec: 42,
        onSync: () => {},
      }),
    );

    expect(LEFT_RAIL_NAV_ITEMS).toHaveLength(8);
    expect(LEFT_RAIL_NAV_ITEMS.some((item) => item.id === 'insights')).toBe(true);
    for (const item of LEFT_RAIL_NAV_ITEMS) {
      expect(html).toContain(`href="#${item.id}"`);
      expect(html).toContain(item.label.replace('&', '&amp;'));
    }
    expect(html).toContain('aria-current="location"');
    expect(html).toContain('Aspas');
    expect(html).toContain('+28 RR');
    expect(html).toContain('2V-1D');
    expect(html).toContain('Aguarde 42s');
    expect(html).toContain('disabled=""');
  });

  it('renders all 9 quick nav links and today RR pill', () => {
    const html = renderToStaticMarkup(
      React.createElement(DashboardQuickNavBar, {
        today: sampleToday,
      }),
    );

    expect(QUICK_NAV_ITEMS).toHaveLength(9);
    expect(QUICK_NAV_ITEMS.some((item) => item.id === 'insights')).toBe(true);
    for (const item of QUICK_NAV_ITEMS) {
      expect(html).toContain(`href="#${item.id}"`);
      expect(html).toContain(item.shortLabel);
    }
    expect(html).toContain('Hoje:');
    expect(html).toContain('+28 RR');
    expect(html).toContain('aria-current="location"');
  });

  it('picks the closest visible section to sticky offset and breaks ties with preferredId', () => {
    expect(pickClosestSectionId([], 80)).toBeNull();
    expect(
      pickClosestSectionId(
        [
          { id: 'timeline-7d', top: -180 },
          { id: 'recordes', top: 82 },
          { id: 'historico', top: 420 },
        ],
        80,
      ),
    ).toBe('recordes');

    // When center and right-rail sections share the same vertical band, preferredId wins ties
    expect(
      pickClosestSectionId(
        [
          { id: 'historico', top: 80 },
          { id: 'duos', top: 80.5 },
        ],
        80,
        'duos',
      ),
    ).toBe('duos');
  });

  it('uses AA contrast #D62839 on enabled rail sync button', () => {
    const html = renderToStaticMarkup(
      React.createElement(DashboardLeftRail, {
        account: sampleAccount,
        rank: sampleRank,
        today: sampleToday,
        cooldownSec: 0,
        onSync: () => {},
      }),
    );
    expect(html).toContain('bg-[#D62839]');
    expect(html).toContain('min-h-9');
  });

  it('detects prefers-reduced-motion safely', () => {
    Reflect.deleteProperty(globalThis, 'window');
    expect(prefersReducedMotion()).toBe(false);

    Object.defineProperty(globalThis, 'window', {
      value: {
        matchMedia: (query: string) => ({
          matches: query === '(prefers-reduced-motion: reduce)',
        }),
      },
      configurable: true,
      writable: true,
    });
    expect(prefersReducedMotion()).toBe(true);
  });
});

describe('Sidebar variants for analytical dashboard blocks', () => {
  it('picks the first non-empty party tab and renders compact tabs in sidebar mode', () => {
    expect(getInitialPartyTab(samplePartyStats)).toBe('duos');
    expect(
      getInitialPartyTab({
        ...samplePartyStats,
        duos: [],
      }),
    ).toBe('squads');

    const html = renderToStaticMarkup(
      React.createElement(PartyStatsSection, {
        partyStats: samplePartyStats,
        variant: 'sidebar',
      }),
    );
    expect(html).toContain('role="tablist"');
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain('aria-controls="party-panel-duos"');
    expect(html).toContain('bg-[#D62839]');
    expect(html).toContain('Duos');
    expect(html).toContain('Trios');
    expect(html).toContain('Squads');
    expect(html).toContain('min-h-11');
  });

  it('renders compact Período/Dia toggle and accessible contrast in TimePerformanceSection sidebar mode', () => {
    const html = renderToStaticMarkup(
      React.createElement(TimePerformanceSection, {
        timePerformance: sampleTimePerformance,
        variant: 'sidebar',
      }),
    );
    expect(html).toContain('role="tablist"');
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain('aria-controls="time-perf-panel-period"');
    expect(html).toContain('bg-[#D62839]');
    expect(html).toContain('Período do Dia');
    expect(html).toContain('Dia da Semana');
    expect(html).toContain('text-slate-400">Sem partidas');
    expect(html).not.toContain('text-slate-500">Sem partidas');
  });

  it('applies 2-column grid in PersonalRecordsBlock and RoundStatsSection sidebar mode', () => {
    const recordsHtml = renderToStaticMarkup(
      React.createElement(PersonalRecordsBlock, {
        personalRecords: samplePersonalRecords,
        variant: 'sidebar',
      }),
    );
    expect(recordsHtml).toContain('xl:grid-cols-2');
    expect(recordsHtml).not.toContain('lg:grid-cols-4');

    const roundsHtml = renderToStaticMarkup(
      React.createElement(RoundStatsSection, {
        roundStats: sampleRoundStats,
        variant: 'sidebar',
      }),
    );
    expect(roundsHtml).toContain('xl:grid-cols-2');
    expect(roundsHtml).not.toContain('lg:grid-cols-4');
  });

  it('applies custom className to RankProgressCard', () => {
    const html = renderToStaticMarkup(
      React.createElement(RankProgressCard, {
        puuid: sampleAccount.puuid,
        rank: sampleRank,
        today: sampleToday,
        rrHistory: [],
        className: 'h-full',
      }),
    );
    expect(html).toContain('h-full');
  });
});
