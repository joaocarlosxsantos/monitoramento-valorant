import { describe, expect, it } from 'vitest';
import type { AccountProfile, MatchPlayerRecord, MmrEvent, MmrSnapshot } from '@/domain/types';
import {
  buildWeeklyReport,
  WEEKLY_COMPARISON_MIN_MATCHES,
  WEEKLY_REPORT_MAX_MATCHES,
  WEEKLY_REPORT_TIMEZONE,
} from '@/domain/weekly-report';

const ACCOUNT: AccountProfile = {
  puuid: 'puuid-test-1',
  region: 'br',
  platform: 'pc',
  gameName: 'AstraPlayer',
  tagLine: 'BR1',
  accountLevel: 120,
  cardSmallUrl: null,
  cardWideUrl: null,
};

const MMR: MmrSnapshot = {
  currentTierId: 16,
  currentTierName: 'Platinum 2',
  currentRr: 64,
  currentElo: 1564,
  lastRrChange: 18,
  peakTierId: 18,
  peakTierName: 'Diamond 1',
  peakSeasonShort: 'e9a3',
};

function makeMatch(
  matchId: string,
  startedAt: string,
  overrides: Partial<MatchPlayerRecord> = {},
): MatchPlayerRecord {
  return {
    matchId,
    puuid: ACCOUNT.puuid,
    region: 'br',
    platform: 'pc',
    queueId: 'competitive',
    queueName: 'Competitive',
    seasonId: 'act-3',
    mapId: 'map-1',
    mapName: 'Ascent',
    startedAt,
    durationMs: 2_100_000,
    roundsPlayed: 20,
    teamRedRounds: 7,
    teamBlueRounds: 13,
    winningTeam: 'Blue',
    team: 'Blue',
    won: true,
    isDraw: false,
    isRemake: false,
    agentId: 'agent-astra',
    agentName: 'Astra',
    agentIconUrl: null,
    tierIdAtMatch: 16,
    kills: 20,
    deaths: 10,
    assists: 6,
    score: 4800, // 240 ACS over 20 rounds
    headshots: 25,
    bodyshots: 65,
    legshots: 10, // 25% HS
    damageDealt: 3000, // 150 ADR over 20 rounds
    damageReceived: 2000,
    roundsWon: 13,
    roundsLost: 7,
    partyMembers: null,
    roundStats: {
      roundsCount: 20,
      firstBloods: 3,
      firstDeaths: 2,
      kastRounds: 16, // 80% KAST
      clutchesWon: 1,
      clutchesAttempted: 2,
      plants: 2,
      defuses: 1,
      weaponKills: { Vandal: 14 },
    },
    ...overrides,
  };
}

function makeEvent(
  matchId: string,
  playedAt: string,
  eloAfter: number,
  rrDelta: number,
): MmrEvent {
  return {
    matchId,
    playedAt,
    seasonId: 'act-3',
    seasonShort: 'e9a3',
    mapId: 'map-1',
    mapName: 'Ascent',
    tierId: 16,
    tierName: 'Platinum 2',
    rrAfter: Math.max(0, eloAfter % 100),
    eloAfter,
    rrDelta,
    refundedRr: 0,
  };
}

describe('buildWeeklyReport', () => {
  // 2026-12-23 07:00 America/Sao_Paulo = 2026-12-23T10:00:00.000Z
  const nowMorningBrt = new Date('2026-12-23T10:00:00.000Z');

  it('respeita limites exatos de dia e janela em America/Sao_Paulo (7 dias completos + hoje parcial)', () => {
    const matches: MatchPlayerRecord[] = [
      // 2026-12-15 23:30 BRT -> janela anterior (2026-12-09..2026-12-15)
      makeMatch('prev-late', '2026-12-16T02:30:00.000Z'),
      // 2026-12-16 00:05 BRT -> primeiro dia da janela atual (2026-12-16..2026-12-22)
      makeMatch('curr-early', '2026-12-16T03:05:00.000Z'),
      // 2026-12-22 23:30 BRT -> último dia completo da janela atual
      makeMatch('curr-late', '2026-12-23T02:30:00.000Z'),
      // 2026-12-23 00:05 BRT -> hoje (parcial; entra em dailyRr e matches, fora da comparação)
      makeMatch('today-early', '2026-12-23T03:05:00.000Z'),
    ];
    const events: MmrEvent[] = [
      makeEvent('prev-late', '2026-12-16T02:30:00.000Z', 1500, 15),
      makeEvent('curr-early', '2026-12-16T03:05:00.000Z', 1520, 20),
      makeEvent('curr-late', '2026-12-23T02:30:00.000Z', 1505, -15),
      makeEvent('today-early', '2026-12-23T03:05:00.000Z', 1523, 18),
    ];

    const report = buildWeeklyReport({
      account: ACCOUNT,
      mmr: MMR,
      mmrEvents: events,
      matches,
      lastSyncedAt: nowMorningBrt,
      stale: false,
      staleReason: null,
      now: nowMorningBrt,
    });

    expect(report.timezone).toBe(WEEKLY_REPORT_TIMEZONE);
    expect(report.windows).toEqual({
      currentFull7Days: { startDate: '2026-12-16', endDate: '2026-12-22' },
      previousFull7Days: { startDate: '2026-12-09', endDate: '2026-12-15' },
      partialToday: '2026-12-23',
    });

    // 7 dias completos + 1 dia de hoje marcado como parcial
    expect(report.dailyRr.days).toHaveLength(8);
    expect(report.dailyRr.days[0]).toEqual({
      date: '2026-12-16',
      isToday: false,
      isPartial: false,
      rrNet: 20,
      matchesCount: 1,
    });
    expect(report.dailyRr.days[6]).toEqual({
      date: '2026-12-22',
      isToday: false,
      isPartial: false,
      rrNet: -15,
      matchesCount: 1,
    });
    expect(report.dailyRr.days[7]).toEqual({
      date: '2026-12-23',
      isToday: true,
      isPartial: true,
      rrNet: 18,
      matchesCount: 1,
    });
    expect(report.dailyRr.completedDaysTotalRrNet).toBe(5);
    expect(report.dailyRr.completedDaysMatchesCount).toBe(2);
    expect(report.dailyRr.totalRrNet).toBe(23);
    expect(report.dailyRr.totalMatchesCount).toBe(3);

    // matches contém apenas curr-early, curr-late e today-early (não prev-late)
    expect(report.matches.totalCount).toBe(3);
    expect(report.matches.items.map((m) => m.localDate)).toEqual([
      '2026-12-23',
      '2026-12-22',
      '2026-12-16',
    ]);
    expect(report.matches.items[0]?.isPartialDay).toBe(true);
    expect(report.matches.items[0]?.playedAtLocal).toBe('2026-12-23 00:05');
    expect(report.matches.items[1]?.isPartialDay).toBe(false);
    expect(report.matches.items[1]?.playedAtLocal).toBe('2026-12-22 23:30');

    // comparison conta apenas dias completos (today-early fora)
    expect(report.comparison.windows.current.matchesCount).toBe(2);
    expect(report.comparison.windows.previous.matchesCount).toBe(1);
  });

  it('retorna rrNet null quando não há eventos de RR (inclusive com partidas) e 0 somente quando saldo real é 0', () => {
    const matches: MatchPlayerRecord[] = [
      // 2026-12-17: 2 partidas com RR +20 e -20 -> saldo real 0
      makeMatch('zero-1', '2026-12-17T15:00:00.000Z'),
      makeMatch('zero-2', '2026-12-17T16:00:00.000Z', { won: false }),
      // 2026-12-18: partida competitiva sem evento de RR -> rrNet null
      makeMatch('no-rr-past', '2026-12-18T15:00:00.000Z'),
      // 2026-12-23 (hoje): partida competitiva sem evento de RR -> rrNet null (nunca 0)
      makeMatch('no-rr-today', '2026-12-23T06:00:00.000Z'),
    ];
    const events: MmrEvent[] = [
      makeEvent('zero-1', '2026-12-17T15:00:00.000Z', 1520, 20),
      makeEvent('zero-2', '2026-12-17T16:00:00.000Z', 1500, -20),
    ];

    const report = buildWeeklyReport({
      account: ACCOUNT,
      mmr: MMR,
      mmrEvents: events,
      matches,
      lastSyncedAt: nowMorningBrt,
      stale: false,
      staleReason: null,
      now: nowMorningBrt,
    });

    const day17 = report.dailyRr.days.find((d) => d.date === '2026-12-17');
    const day18 = report.dailyRr.days.find((d) => d.date === '2026-12-18');
    const day19 = report.dailyRr.days.find((d) => d.date === '2026-12-19');
    const today = report.dailyRr.days.find((d) => d.date === '2026-12-23');

    expect(day17?.rrNet).toBe(0);
    expect(day17?.matchesCount).toBe(2);
    expect(day18?.rrNet).toBeNull();
    expect(day18?.matchesCount).toBe(1);
    expect(day19?.rrNet).toBeNull();
    expect(day19?.matchesCount).toBe(0);
    expect(today?.rrNet).toBeNull();
    expect(today?.matchesCount).toBe(1);
    expect(today?.isPartial).toBe(true);
  });

  it('marca amostra insuficiente quando qualquer janela tem menos de 3 partidas válidas (excluindo remakes)', () => {
    const matches: MatchPlayerRecord[] = [
      // Janela anterior: 3 partidas válidas
      makeMatch('p1', '2026-12-10T18:00:00.000Z'),
      makeMatch('p2', '2026-12-11T18:00:00.000Z'),
      makeMatch('p3', '2026-12-12T18:00:00.000Z'),
      // Janela atual: 2 válidas + 1 remake (4 rounds sem rrDelta -> remake pela regra única)
      makeMatch('c1', '2026-12-18T18:00:00.000Z'),
      makeMatch('c2', '2026-12-19T18:00:00.000Z'),
      makeMatch('c3-remake', '2026-12-20T18:00:00.000Z', {
        roundsPlayed: 4,
        roundsWon: 2,
        roundsLost: 2,
        isRemake: false,
      }),
    ];

    const report = buildWeeklyReport({
      account: ACCOUNT,
      mmr: MMR,
      mmrEvents: [],
      matches,
      lastSyncedAt: nowMorningBrt,
      stale: false,
      staleReason: null,
      now: nowMorningBrt,
    });

    expect(report.comparison.minMatchesPerWindow).toBe(WEEKLY_COMPARISON_MIN_MATCHES);
    expect(report.comparison.windows.previous.matchesCount).toBe(3);
    expect(report.comparison.windows.current.matchesCount).toBe(2);
    expect(report.comparison.sufficientSample).toBe(false);

    for (const metric of Object.values(report.comparison.metrics)) {
      expect(metric.classification).toBe('amostra insuficiente');
    }

    // Remake aparece em matches com result = 'remake'
    const remakeItem = report.matches.items.find((m) => m.localDate === '2026-12-20');
    expect(remakeItem?.result).toBe('remake');
    expect(remakeItem?.isRemake).toBe(true);
  });

  it('classifica melhorou, piorou e estavel corretamente quando ambas as janelas têm >= 3 partidas', () => {
    const previousMatches: MatchPlayerRecord[] = [
      // Prev: 1W/2L (33.3% WR), K/D 1.00 (15/15), ACS 200 (4000/20), ADR 130 (2600/20), HS 25%, KAST 75% (15/20)
      makeMatch('p1', '2026-12-10T18:00:00.000Z', {
        won: true,
        kills: 15,
        deaths: 15,
        score: 4000,
        damageDealt: 2600,
        headshots: 25,
        bodyshots: 65,
        legshots: 10,
        roundStats: {
          roundsCount: 20,
          firstBloods: 2,
          firstDeaths: 2,
          kastRounds: 15,
          clutchesWon: 0,
          clutchesAttempted: 1,
          plants: 1,
          defuses: 0,
          weaponKills: {},
        },
      }),
      makeMatch('p2', '2026-12-11T18:00:00.000Z', {
        won: false,
        kills: 15,
        deaths: 15,
        score: 4000,
        damageDealt: 2600,
        headshots: 25,
        bodyshots: 65,
        legshots: 10,
        roundStats: {
          roundsCount: 20,
          firstBloods: 2,
          firstDeaths: 2,
          kastRounds: 15,
          clutchesWon: 0,
          clutchesAttempted: 1,
          plants: 1,
          defuses: 0,
          weaponKills: {},
        },
      }),
      makeMatch('p3', '2026-12-12T18:00:00.000Z', {
        won: false,
        kills: 15,
        deaths: 15,
        score: 4000,
        damageDealt: 2600,
        headshots: 25,
        bodyshots: 65,
        legshots: 10,
        roundStats: {
          roundsCount: 20,
          firstBloods: 2,
          firstDeaths: 2,
          kastRounds: 15,
          clutchesWon: 0,
          clutchesAttempted: 1,
          plants: 1,
          defuses: 0,
          weaponKills: {},
        },
      }),
    ];

    const currentMatches: MatchPlayerRecord[] = [
      // Curr: 3W/0L (100% WR -> melhorou), K/D 1.50 (18/12 -> melhorou),
      // ACS 204 (4080/20 -> +4 -> estavel), ADR 110 (2200/20 -> -20 -> piorou),
      // HS 26% (+1 -> estavel), KAST 65% (13/20 -> -10 -> piorou)
      makeMatch('c1', '2026-12-18T18:00:00.000Z', {
        won: true,
        kills: 18,
        deaths: 12,
        score: 4080,
        damageDealt: 2200,
        headshots: 26,
        bodyshots: 64,
        legshots: 10,
        roundStats: {
          roundsCount: 20,
          firstBloods: 2,
          firstDeaths: 2,
          kastRounds: 13,
          clutchesWon: 1,
          clutchesAttempted: 1,
          plants: 1,
          defuses: 1,
          weaponKills: {},
        },
      }),
      makeMatch('c2', '2026-12-19T18:00:00.000Z', {
        won: true,
        kills: 18,
        deaths: 12,
        score: 4080,
        damageDealt: 2200,
        headshots: 26,
        bodyshots: 64,
        legshots: 10,
        roundStats: {
          roundsCount: 20,
          firstBloods: 2,
          firstDeaths: 2,
          kastRounds: 13,
          clutchesWon: 1,
          clutchesAttempted: 1,
          plants: 1,
          defuses: 1,
          weaponKills: {},
        },
      }),
      makeMatch('c3', '2026-12-20T18:00:00.000Z', {
        won: true,
        kills: 18,
        deaths: 12,
        score: 4080,
        damageDealt: 2200,
        headshots: 26,
        bodyshots: 64,
        legshots: 10,
        roundStats: {
          roundsCount: 20,
          firstBloods: 2,
          firstDeaths: 2,
          kastRounds: 13,
          clutchesWon: 1,
          clutchesAttempted: 1,
          plants: 1,
          defuses: 1,
          weaponKills: {},
        },
      }),
    ];

    const report = buildWeeklyReport({
      account: ACCOUNT,
      mmr: MMR,
      mmrEvents: [],
      matches: [...previousMatches, ...currentMatches],
      lastSyncedAt: nowMorningBrt,
      stale: false,
      staleReason: null,
      oldestStoredMatchAt: new Date('2026-12-08T18:00:00.000Z'),
      now: nowMorningBrt,
    });

    expect(report.comparison.coverage).toEqual({
      previousWindowCovered: true,
      hasHistoryGap: false,
      gapReason: null,
      oldestStoredMatchDate: '2026-12-08',
      requiredStartDate: '2026-12-09',
    });
    expect(report.comparison.sufficientSample).toBe(true);
    expect(report.comparison.insufficientSampleReason).toBeNull();
    expect(report.comparison.metrics.winRate).toEqual({
      current: 100,
      previous: 33.3,
      delta: 66.7,
      classification: 'melhorou',
    });
    expect(report.comparison.metrics.kd).toEqual({
      current: 1.5,
      previous: 1,
      delta: 0.5,
      classification: 'melhorou',
    });
    expect(report.comparison.metrics.acs).toEqual({
      current: 204,
      previous: 200,
      delta: 4,
      classification: 'estavel',
    });
    expect(report.comparison.metrics.adr).toEqual({
      current: 110,
      previous: 130,
      delta: -20,
      classification: 'piorou',
    });
    expect(report.comparison.metrics.hsPct).toEqual({
      current: 26,
      previous: 25,
      delta: 1,
      classification: 'estavel',
    });
    expect(report.comparison.metrics.kastPct).toEqual({
      current: 65,
      previous: 75,
      delta: -10,
      classification: 'piorou',
    });
  });

  it('marca apenas kastPct como amostra insuficiente quando faltam roundStats em uma das janelas', () => {
    const matches: MatchPlayerRecord[] = [
      makeMatch('p1', '2026-12-10T18:00:00.000Z', { roundStats: null }),
      makeMatch('p2', '2026-12-11T18:00:00.000Z', { roundStats: null }),
      makeMatch('p3', '2026-12-12T18:00:00.000Z'),
      makeMatch('c1', '2026-12-18T18:00:00.000Z'),
      makeMatch('c2', '2026-12-19T18:00:00.000Z'),
      makeMatch('c3', '2026-12-20T18:00:00.000Z'),
    ];

    const report = buildWeeklyReport({
      account: ACCOUNT,
      mmr: MMR,
      mmrEvents: [],
      matches,
      lastSyncedAt: nowMorningBrt,
      stale: false,
      staleReason: null,
      accountTrackedSince: new Date('2026-12-01T00:00:00.000Z'),
      now: nowMorningBrt,
    });

    expect(report.comparison.sufficientSample).toBe(true);
    expect(report.comparison.windows.previous.roundStatsMatchesCount).toBe(1);
    expect(report.comparison.metrics.kastPct.classification).toBe('amostra insuficiente');
    expect(report.comparison.metrics.kd.classification).toBe('estavel');
  });

  it('marca amostra insuficiente com motivo quando o histórico salvo não alcança o início da janela anterior', () => {
    // Cenário típico de conta nova / sem banco (teto de 20 partidas): 17 na semana atual + 3 apenas em 13-15/12
    const matches: MatchPlayerRecord[] = [
      makeMatch('p1', '2026-12-13T18:00:00.000Z', { won: false, kills: 10, deaths: 15 }),
      makeMatch('p2', '2026-12-14T18:00:00.000Z', { won: false, kills: 10, deaths: 15 }),
      makeMatch('p3', '2026-12-15T18:00:00.000Z', { won: false, kills: 10, deaths: 15 }),
    ];
    for (let i = 0; i < 17; i++) {
      const day = 16 + (i % 7);
      const hour = 12 + Math.floor(i / 7);
      matches.push(
        makeMatch(
          `c-${i}`,
          `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`,
          { won: true, kills: 25, deaths: 10 },
        ),
      );
    }

    const report = buildWeeklyReport({
      account: ACCOUNT,
      mmr: MMR,
      mmrEvents: [],
      matches,
      lastSyncedAt: nowMorningBrt,
      stale: false,
      staleReason: null,
      now: nowMorningBrt,
    });

    expect(report.comparison.windows.current.matchesCount).toBe(17);
    expect(report.comparison.windows.previous.matchesCount).toBe(3);
    expect(report.comparison.coverage).toEqual({
      previousWindowCovered: false,
      hasHistoryGap: false,
      gapReason: null,
      oldestStoredMatchDate: '2026-12-13',
      requiredStartDate: '2026-12-09',
    });
    expect(report.comparison.sufficientSample).toBe(false);
    expect(report.comparison.insufficientSampleReason).toContain('janela anterior');
    for (const metric of Object.values(report.comparison.metrics)) {
      expect(metric.classification).toBe('amostra insuficiente');
    }
  });

  it('marca amostra insuficiente com motivo quando há lacuna no meio do histórico mesmo com janela anterior coberta', () => {
    const matches: MatchPlayerRecord[] = [
      makeMatch('p1', '2026-12-10T18:00:00.000Z'),
      makeMatch('p2', '2026-12-11T18:00:00.000Z'),
      makeMatch('p3', '2026-12-12T18:00:00.000Z'),
      makeMatch('c1', '2026-12-20T18:00:00.000Z'),
      makeMatch('c2', '2026-12-21T18:00:00.000Z'),
      makeMatch('c3', '2026-12-22T18:00:00.000Z'),
    ];
    const gapReason =
      'Janela incompleta: falha na API externa ao completar partidas desde a última sincronização.';

    const report = buildWeeklyReport({
      account: ACCOUNT,
      mmr: MMR,
      mmrEvents: [],
      matches,
      lastSyncedAt: nowMorningBrt,
      stale: true,
      staleReason: gapReason,
      oldestStoredMatchAt: new Date('2026-12-01T18:00:00.000Z'),
      historyGapDetected: true,
      historyGapReason: gapReason,
      now: nowMorningBrt,
    });

    expect(report.comparison.coverage).toEqual({
      previousWindowCovered: true,
      hasHistoryGap: true,
      gapReason,
      oldestStoredMatchDate: '2026-12-01',
      requiredStartDate: '2026-12-09',
    });
    expect(report.comparison.sufficientSample).toBe(false);
    expect(report.comparison.insufficientSampleReason).toBe(gapReason);
    for (const metric of Object.values(report.comparison.metrics)) {
      expect(metric.classification).toBe('amostra insuficiente');
    }
  });

  it('corta matches em 40 e informa truncated = true quando há mais partidas na janela', () => {
    const matches: MatchPlayerRecord[] = [];
    for (let i = 0; i < 45; i++) {
      const day = 16 + (i % 7);
      const hour = 10 + Math.floor(i / 7);
      matches.push(
        makeMatch(`m-${i}`, `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`),
      );
    }

    const report = buildWeeklyReport({
      account: ACCOUNT,
      mmr: MMR,
      mmrEvents: [],
      matches,
      lastSyncedAt: nowMorningBrt,
      stale: false,
      staleReason: null,
      now: nowMorningBrt,
    });

    expect(report.matches.totalCount).toBe(45);
    expect(report.matches.returnedCount).toBe(WEEKLY_REPORT_MAX_MATCHES);
    expect(report.matches.maxItems).toBe(WEEKLY_REPORT_MAX_MATCHES);
    expect(report.matches.truncated).toBe(true);
    expect(report.matches.items).toHaveLength(40);
  });
});
