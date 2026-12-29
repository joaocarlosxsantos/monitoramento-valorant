import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTimePerformanceSummary } from '@/domain/time-performance';
import { toLocalHour, toLocalWeekday } from '@/domain/timezone';
import type { MatchPlayerRecord, MmrEvent } from '@/domain/types';

const mocks = vi.hoisted(() => ({
  findAccountByLookup: vi.fn(),
  touchAccountManualSyncAt: vi.fn(),
  upsertAccount: vi.fn(),
  getRecentMatchPlayerStats: vi.fn(),
  getMatchPlayerStatsSince: vi.fn(),
  getCompetitiveMatchesWithPartyData: vi.fn(),
  getCompetitiveMatchesForAnalytics: vi.fn(),
  upsertMatchesAndStats: vi.fn(),
  getRecentMmrEvents: vi.fn(),
  getMmrEventsSince: vi.fn(),
  upsertMmrEvents: vi.fn(),
  upsertDailySnapshot: vi.fn(),
  acquireDbSyncLock: vi.fn(),
  releaseDbSyncLock: vi.fn(),
  selectValorantProvider: vi.fn(),
}));

vi.mock('@/db/repositories/accounts.repo', () => ({
  findAccountByLookup: mocks.findAccountByLookup,
  touchAccountManualSyncAt: mocks.touchAccountManualSyncAt,
  upsertAccount: mocks.upsertAccount,
}));

vi.mock('@/db/repositories/matches.repo', () => ({
  getRecentMatchPlayerStats: mocks.getRecentMatchPlayerStats,
  getMatchPlayerStatsSince: mocks.getMatchPlayerStatsSince,
  getCompetitiveMatchesWithPartyData: mocks.getCompetitiveMatchesWithPartyData,
  getCompetitiveMatchesForAnalytics: mocks.getCompetitiveMatchesForAnalytics,
  upsertMatchesAndStats: mocks.upsertMatchesAndStats,
}));

vi.mock('@/db/repositories/mmr.repo', () => ({
  getRecentMmrEvents: mocks.getRecentMmrEvents,
  getMmrEventsSince: mocks.getMmrEventsSince,
  getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
  upsertMmrEvents: mocks.upsertMmrEvents,
}));

vi.mock('@/db/repositories/snapshots.repo', () => ({
  upsertDailySnapshot: mocks.upsertDailySnapshot,
}));

vi.mock('@/db/repositories/locks.repo', () => ({
  acquireDbSyncLock: mocks.acquireDbSyncLock,
  releaseDbSyncLock: mocks.releaseDbSyncLock,
  consumeDbHenrikQuota: vi.fn().mockResolvedValue({ allowed: true }),
  getDbProviderHealth: vi.fn().mockResolvedValue(null),
  upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/providers/factory', () => ({
  selectValorantProvider: mocks.selectValorantProvider,
}));

import { getPlayerDashboard } from '@/services/player-dashboard.service';

function makeMatch(
  id: string,
  startedAt: string,
  overrides: Partial<MatchPlayerRecord> = {},
): MatchPlayerRecord {
  const won = overrides.won ?? true;
  return {
    matchId: id,
    puuid: 'puuid-time-1',
    region: 'br',
    platform: 'pc',
    queueId: 'competitive',
    queueName: 'Competitivo',
    seasonId: 'e9a3',
    mapId: null,
    mapName: 'Ascent',
    startedAt,
    durationMs: 1_800_000,
    roundsPlayed: 20,
    teamRedRounds: won ? 13 : 7,
    teamBlueRounds: won ? 7 : 13,
    winningTeam: won ? 'Red' : 'Blue',
    team: 'Red',
    won,
    isDraw: false,
    isRemake: false,
    agentId: null,
    agentName: 'Jett',
    agentIconUrl: null,
    tierIdAtMatch: 22,
    kills: 20,
    deaths: 10,
    assists: 4,
    score: 4800,
    headshots: 14,
    bodyshots: 30,
    legshots: 6,
    damageDealt: 3200,
    damageReceived: 2100,
    roundsWon: won ? 13 : 7,
    roundsLost: won ? 7 : 13,
    partyMembers: null,
    roundStats: null,
    ...overrides,
  };
}

function makeMmrEvent(matchId: string, playedAt: string, rrDelta: number): MmrEvent {
  return {
    matchId,
    playedAt,
    seasonId: 'e9a3',
    seasonShort: 'e9a3',
    mapId: null,
    mapName: 'Ascent',
    tierId: 22,
    tierName: 'Ascendant 2',
    rrAfter: 50,
    eloAfter: 1950,
    rrDelta,
    refundedRr: 0,
  };
}

function makeDbAccount() {
  const now = new Date('2026-12-23T18:00:00.000Z');
  return {
    puuid: 'puuid-time-1',
    region: 'br',
    platform: 'pc',
    gameName: 'TimePlayer',
    tagLine: 'BR1',
    normalizedName: 'timeplayer',
    normalizedTag: 'br1',
    accountLevel: 140,
    cardSmallUrl: null,
    cardWideUrl: null,
    currentTierId: 22,
    currentTierName: 'Ascendant 2',
    currentRr: 60,
    currentElo: 1960,
    lastRrChange: 20,
    peakTierId: 23,
    peakTierName: 'Ascendant 3',
    peakSeasonShort: 'e9a2',
    lastSyncedAt: now,
    lastManualSyncAt: null,
    lastSyncStatus: 'ok',
    lastSyncError: null,
    createdAt: now,
    updatedAt: now,
  };
}

describe('timezone helpers (toLocalHour & toLocalWeekday)', () => {
  it('converte 01:30 UTC para 22:30 do dia anterior em America/Sao_Paulo', () => {
    // 2026-12-23 is Wednesday in UTC; in America/Sao_Paulo (UTC-3) 01:30 UTC is 22:30 Tuesday (2026-12-22)
    const iso = '2026-12-23T01:30:00.000Z';
    expect(toLocalHour(iso, 'America/Sao_Paulo')).toBe(22);
    expect(toLocalWeekday(iso, 'America/Sao_Paulo')).toBe(2); // Tuesday
    expect(toLocalHour(iso, 'UTC')).toBe(1);
    expect(toLocalWeekday(iso, 'UTC')).toBe(3); // Wednesday
  });

  it('normaliza meia-noite (00:xx) para hora 0', () => {
    // 03:15 UTC = 00:15 in America/Sao_Paulo (UTC-3)
    const iso = '2026-12-23T03:15:00.000Z';
    expect(toLocalHour(iso, 'America/Sao_Paulo')).toBe(0);
    expect(toLocalWeekday(iso, 'America/Sao_Paulo')).toBe(3); // Wednesday
    // 00:00 UTC in UTC
    expect(toLocalHour('2026-12-23T00:00:00.000Z', 'UTC')).toBe(0);
  });

  it('usa DEFAULT_TIMEZONE quando timezone inválido é informado', () => {
    const iso = '2026-12-23T01:30:00.000Z';
    expect(toLocalHour(iso, 'Invalid/Zone')).toBe(22);
    expect(toLocalWeekday(iso, 'Invalid/Zone')).toBe(2);
  });
});

describe('buildTimePerformanceSummary', () => {
  it('agrupa partidas no fuso local (mudando período e dia da semana)', () => {
    // 2026-12-23T01:30Z -> 22:30 Terça (Noite) em America/Sao_Paulo
    // 2026-12-23T03:10Z -> 00:10 Quarta (Madrugada) em America/Sao_Paulo
    const matches = [
      makeMatch('m1', '2026-12-23T01:30:00.000Z', { won: true, kills: 24, deaths: 12 }),
      makeMatch('m2', '2026-12-23T03:10:00.000Z', { won: false, kills: 10, deaths: 10 }),
    ];

    const summary = buildTimePerformanceSummary(matches, 'America/Sao_Paulo');
    expect(summary.timezone).toBe('America/Sao_Paulo');
    expect(summary.analyzedMatchesCount).toBe(2);

    const night = summary.periods.find((p) => p.id === 'night');
    const dawn = summary.periods.find((p) => p.id === 'dawn');
    expect(night?.matchesCount).toBe(1);
    expect(night?.wins).toBe(1);
    expect(night?.winRate).toBe(100);
    expect(night?.kd).toBe(2);
    expect(night?.isSmallSample).toBe(true);

    expect(dawn?.matchesCount).toBe(1);
    expect(dawn?.losses).toBe(1);
    expect(dawn?.winRate).toBe(0);
    expect(dawn?.kd).toBe(1);
    expect(dawn?.isSmallSample).toBe(true);

    // Weekdays ordered Mon -> Sun
    expect(summary.weekdays.map((w) => w.label)).toEqual([
      'Seg',
      'Ter',
      'Qua',
      'Qui',
      'Sex',
      'Sáb',
      'Dom',
    ]);
    const tue = summary.weekdays.find((w) => w.label === 'Ter');
    const wed = summary.weekdays.find((w) => w.label === 'Qua');
    expect(tue?.matchesCount).toBe(1);
    expect(tue?.wins).toBe(1);
    expect(wed?.matchesCount).toBe(1);
    expect(wed?.losses).toBe(1);
  });

  it('exclui remakes (incluindo via mmrEvents), partidas não-competitivas e deduplica matchId', () => {
    const matches = [
      makeMatch('comp-1', '2026-12-21T15:00:00.000Z', { won: true }), // Mon 12:00 SP -> Tarde
      makeMatch('comp-1', '2026-12-21T15:00:00.000Z', { won: true }), // duplicada
      makeMatch('unrated-1', '2026-12-21T16:00:00.000Z', { queueId: 'unrated', won: false }),
      makeMatch('remake-short', '2026-12-21T17:00:00.000Z', { roundsPlayed: 2, isRemake: true }),
      makeMatch('remake-5r-zero-rr', '2026-12-21T18:00:00.000Z', { roundsPlayed: 5, isRemake: false }),
      // 5 rounds mas com rrDelta != 0 (ex.: surrender), reconciliado como partida válida
      makeMatch('surrender-5r-with-rr', '2026-12-21T19:00:00.000Z', {
        roundsPlayed: 5,
        isRemake: true,
        won: false,
      }),
    ];
    const mmrEvents = [
      makeMmrEvent('remake-5r-zero-rr', '2026-12-21T18:00:00.000Z', 0),
      makeMmrEvent('surrender-5r-with-rr', '2026-12-21T19:00:00.000Z', -18),
    ];

    const summary = buildTimePerformanceSummary(matches, 'America/Sao_Paulo', mmrEvents);
    expect(summary.analyzedMatchesCount).toBe(2);
    const afternoon = summary.periods.find((p) => p.id === 'afternoon');
    expect(afternoon?.matchesCount).toBe(2);
    expect(afternoon?.wins).toBe(1);
    expect(afternoon?.losses).toBe(1);
    expect(afternoon?.winRate).toBe(50);
  });

  it('aplica regra de amostra mínima (>= 3 decididas) e não repete best === worst quando há apenas 1 bucket elegível', () => {
    // 3 partidas decididas à noite (Seg), 2 partidas decididas à tarde (Ter) -> só 1 período e 1 dia elegíveis
    const oneEligibleMatches = [
      makeMatch('n1', '2026-12-21T22:00:00.000Z', { won: true }), // Mon 19:00 SP
      makeMatch('n2', '2026-12-21T23:00:00.000Z', { won: true }), // Mon 20:00 SP
      makeMatch('n3', '2026-12-22T00:00:00.000Z', { won: false }), // Mon 21:00 SP
      makeMatch('a1', '2026-12-22T16:00:00.000Z', { won: false }), // Tue 13:00 SP
      makeMatch('a2', '2026-12-22T17:00:00.000Z', { won: false }), // Tue 14:00 SP
    ];

    const oneSummary = buildTimePerformanceSummary(oneEligibleMatches, 'America/Sao_Paulo');
    expect(oneSummary.bestPeriod?.id).toBe('night');
    expect(oneSummary.worstPeriod).toBeNull();
    expect(oneSummary.bestWeekday?.label).toBe('Seg');
    expect(oneSummary.worstWeekday).toBeNull();

    // Empates não contam como decididas: 2 vitórias + 1 empate = 2 decididas (< 3)
    const drawHeavy = [
      makeMatch('d1', '2026-12-21T22:00:00.000Z', { won: true }),
      makeMatch('d2', '2026-12-21T23:00:00.000Z', { won: true }),
      makeMatch('d3', '2026-12-22T00:00:00.000Z', { won: false, isDraw: true }),
    ];
    const drawSummary = buildTimePerformanceSummary(drawHeavy, 'America/Sao_Paulo');
    expect(drawSummary.bestPeriod).toBeNull();
    expect(drawSummary.worstPeriod).toBeNull();

    // 2 buckets elegíveis: Noite (66.7% WR) vs Manhã (33.3% WR)
    const twoEligibleMatches = [
      ...oneEligibleMatches.slice(0, 3), // Noite: 2W-1L (66.7%)
      makeMatch('m1', '2026-12-23T11:00:00.000Z', { won: true }), // Wed 08:00 SP
      makeMatch('m2', '2026-12-23T12:00:00.000Z', { won: false }), // Wed 09:00 SP
      makeMatch('m3', '2026-12-23T13:00:00.000Z', { won: false }), // Wed 10:00 SP
    ];
    const twoSummary = buildTimePerformanceSummary(twoEligibleMatches, 'America/Sao_Paulo');
    expect(twoSummary.bestPeriod?.id).toBe('night');
    expect(twoSummary.worstPeriod?.id).toBe('morning');
    expect(twoSummary.bestWeekday?.label).toBe('Seg');
    expect(twoSummary.worstWeekday?.label).toBe('Qua');
  });
});

describe('player-dashboard.service timePerformance integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.selectValorantProvider.mockReturnValue({ name: 'henrikdev' });
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount());
    mocks.getRecentMmrEvents.mockResolvedValue([]);
    mocks.getMmrEventsSince.mockResolvedValue([]);
    mocks.getMatchPlayerStatsSince.mockResolvedValue([]);
    mocks.getCompetitiveMatchesWithPartyData.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('timePerformance não muda ao paginar limit=20 vs limit=40', async () => {
    const analyticsDataset = Array.from({ length: 45 }, (_, i) =>
      makeMatch(`an-${i}`, `2026-12-21T${String(15 + (i % 6)).padStart(2, '0')}:00:00.000Z`, {
        won: i % 3 !== 0,
      }),
    );

    mocks.getCompetitiveMatchesForAnalytics.mockResolvedValue(analyticsDataset);
    mocks.getRecentMatchPlayerStats.mockImplementation(({ limit }: { limit: number }) =>
      Promise.resolve(analyticsDataset.slice(0, limit)),
    );

    const res20 = await getPlayerDashboard({
      region: 'br',
      name: 'TimePlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
    });

    const res40 = await getPlayerDashboard({
      region: 'br',
      name: 'TimePlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 40,
    });

    expect(mocks.getCompetitiveMatchesForAnalytics).toHaveBeenCalledWith({
      puuid: 'puuid-time-1',
      region: 'br',
      platform: 'pc',
      limit: 200,
    });
    expect(res20.dto.recentMatches).toHaveLength(20);
    expect(res40.dto.recentMatches).toHaveLength(40);
    expect(res20.dto.timePerformance.analyzedMatchesCount).toBe(45);
    expect(res40.dto.timePerformance).toEqual(res20.dto.timePerformance);
  });

  it('falha na query de analytics faz fallback seguro para matches carregados sem derrubar o dashboard', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const recentMatches = [
      makeMatch('rec-1', '2026-12-21T22:00:00.000Z', { won: true }),
      makeMatch('rec-2', '2026-12-21T23:00:00.000Z', { won: true }),
      makeMatch('rec-3', '2026-12-22T00:00:00.000Z', { won: false }),
    ];

    mocks.getRecentMatchPlayerStats.mockResolvedValue(recentMatches);
    mocks.getCompetitiveMatchesForAnalytics.mockRejectedValue(
      new Error('Failed query: sensitive SELECT FROM match_player_stats', {
        cause: Object.assign(new Error('timeout'), { code: '57014' }),
      }),
    );

    const res = await getPlayerDashboard({
      region: 'br',
      name: 'TimePlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
    });

    expect(res.dto.timePerformance.analyzedMatchesCount).toBe(3);
    expect(res.dto.timePerformance.bestPeriod?.id).toBe('night');
    const logs = warnSpy.mock.calls.map(([line]) => String(line));
    expect(logs.some((l) => l.includes('db_read_analytics_matches_failed'))).toBe(true);
    expect(logs.some((l) => l.includes('57014'))).toBe(true);
    expect(logs.some((l) => l.includes('sensitive SELECT'))).toBe(false);
  });
});
