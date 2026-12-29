import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountRow } from '@/db/schema';
import type { MatchPlayerRecord } from '@/domain/types';

const findAccountByLookupMock = vi.fn();
const touchAccountManualSyncAtMock = vi.fn();
const getRecentMmrEventsMock = vi.fn();
const getMmrEventsSinceMock = vi.fn();
const getRecentMatchPlayerStatsMock = vi.fn();
const getMatchPlayerStatsSinceMock = vi.fn();
const getCompetitiveMatchesWithPartyDataMock = vi.fn();
const getCompetitiveMatchesForAnalyticsMock = vi.fn();

vi.mock('@/db/repositories/accounts.repo', () => ({
  findAccountByLookup: (...args: unknown[]) => findAccountByLookupMock(...args),
  touchAccountManualSyncAt: (...args: unknown[]) => touchAccountManualSyncAtMock(...args),
  upsertAccount: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/db/repositories/mmr.repo', () => ({
  getRecentMmrEvents: (...args: unknown[]) => getRecentMmrEventsMock(...args),
  getMmrEventsSince: (...args: unknown[]) => getMmrEventsSinceMock(...args),
  getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
  upsertMmrEvents: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/db/repositories/matches.repo', () => ({
  getRecentMatchPlayerStats: (...args: unknown[]) => getRecentMatchPlayerStatsMock(...args),
  getMatchPlayerStatsSince: (...args: unknown[]) => getMatchPlayerStatsSinceMock(...args),
  getCompetitiveMatchesWithPartyData: (...args: unknown[]) =>
    getCompetitiveMatchesWithPartyDataMock(...args),
  getCompetitiveMatchesForAnalytics: (...args: unknown[]) =>
    getCompetitiveMatchesForAnalyticsMock(...args),
  getOldestCompetitiveMatchPlayedAt: vi.fn().mockResolvedValue(null),
  getLatestCompetitiveMatch: vi.fn().mockResolvedValue(null),
  upsertMatchesAndStats: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/db/repositories/snapshots.repo', () => ({
  upsertDailySnapshot: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/db/repositories/locks.repo', () => ({
  acquireDbSyncLock: vi.fn().mockResolvedValue(true),
  releaseDbSyncLock: vi.fn().mockResolvedValue(undefined),
  consumeDbRateLimit: vi.fn().mockResolvedValue(1),
  consumeDbHenrikQuota: vi.fn().mockResolvedValue({ allowed: true }),
  getDbProviderHealth: vi.fn().mockResolvedValue(null),
  upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
}));

import { getPlayerDashboard } from '@/services/player-dashboard.service';

function makeAccountRow(): AccountRow {
  const now = new Date();
  return {
    puuid: 'puuid-analytics-fb',
    region: 'br',
    platform: 'pc',
    gameName: 'AnalyticsUser',
    tagLine: 'BR1',
    normalizedName: 'analyticsuser',
    normalizedTag: 'br1',
    accountLevel: 80,
    cardSmallUrl: null,
    cardWideUrl: null,
    currentTierId: 15,
    currentTierName: 'Platinum 1',
    currentRr: 40,
    currentElo: 1540,
    lastRrChange: 15,
    peakTierId: 16,
    peakTierName: 'Platinum 2',
    peakSeasonShort: 'e9a3',
    lastSyncedAt: now,
    lastManualSyncAt: null,
    lastSyncStatus: 'ok',
    lastSyncError: null,
    createdAt: now,
    updatedAt: now,
  };
}

function makeMatch(id: string, mapName: string): MatchPlayerRecord {
  return {
    matchId: id,
    puuid: 'puuid-analytics-fb',
    region: 'br',
    platform: 'pc',
    queueId: 'competitive',
    queueName: 'Competitive',
    seasonId: null,
    mapId: null,
    mapName,
    startedAt: new Date().toISOString(),
    durationMs: 1800000,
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
    tierIdAtMatch: 15,
    kills: 20,
    deaths: 12,
    assists: 4,
    score: 4800,
    headshots: 10,
    bodyshots: 30,
    legshots: 5,
    damageDealt: 3200,
    damageReceived: 2100,
    roundsWon: 13,
    roundsLost: 7,
    partyMembers: null,
    roundStats: null,
  };
}

const savedHenrikKey = process.env.HENRIK_API_KEY;

describe('analyticsFallback flag on dashboard response', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.HENRIK_API_KEY = 'HDEV-test-key';
    findAccountByLookupMock.mockResolvedValue(makeAccountRow());
    getRecentMmrEventsMock.mockResolvedValue([]);
    getMmrEventsSinceMock.mockResolvedValue([]);
    getMatchPlayerStatsSinceMock.mockResolvedValue([]);
    getCompetitiveMatchesWithPartyDataMock.mockResolvedValue([]);
  });

  afterEach(() => {
    if (savedHenrikKey === undefined) {
      delete process.env.HENRIK_API_KEY;
    } else {
      process.env.HENRIK_API_KEY = savedHenrikKey;
    }
  });

  it('define analyticsFallback=true quando getCompetitiveMatchesForAnalytics falha e cai para exatamente limit partidas da janela (sem a 21ª de hasMore)', async () => {
    const now = new Date('2026-12-23T18:00:00.000Z');
    const windowMatches = Array.from({ length: 21 }, (_, idx) => ({
      ...makeMatch(`m-${idx}`, idx % 2 === 0 ? 'Ascent' : 'Bind'),
      // Coloca as 20 primeiras em 2026-12-22 e a 21ª (sonda de hasMore) em 2026-12-20
      // para garantir que computeDailyRrTimeline também use exatamente `limit` partidas.
      startedAt:
        idx < 20
          ? new Date(now.getTime() - (24 + idx * 0.1) * 60 * 60 * 1000).toISOString()
          : '2026-12-20T15:00:00.000Z',
    }));
    getRecentMatchPlayerStatsMock.mockResolvedValue(windowMatches);
    getCompetitiveMatchesForAnalyticsMock.mockRejectedValue(new Error('db timeout'));

    const { dto } = await getPlayerDashboard({
      region: 'br',
      name: 'AnalyticsUser',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
      allowRevalidate: false,
    });

    expect(dto.meta.analyticsFallback).toBe(true);
    expect(dto.maps.map((m) => m.mapName).sort()).toEqual(['Ascent', 'Bind']);
    expect(dto.bestAgentByMap.analyzedMatchesCount).toBe(20);
    expect(dto.personalRecords.analyzedMatchesCount).toBe(20);
    expect(dto.timePerformance.analyzedMatchesCount).toBe(20);
    expect(dto.matchesPagination.hasMore).toBe(true);
    // A 21ª partida (2026-12-20) não deve entrar na linha do tempo de RR no fallback
    expect(dto.rrTimeline.days.find((d) => d.localDate === '2026-12-20')?.matchesCount ?? 0).toBe(0);
  });

  it('define analyticsFallback=false quando getCompetitiveMatchesForAnalytics sucede', async () => {
    const windowMatches = [makeMatch('m-1', 'Ascent')];
    const analyticsMatches = [
      makeMatch('m-1', 'Ascent'),
      makeMatch('m-2', 'Haven'),
      makeMatch('m-3', 'Split'),
    ];
    getRecentMatchPlayerStatsMock.mockResolvedValue(windowMatches);
    getCompetitiveMatchesForAnalyticsMock.mockResolvedValue(analyticsMatches);

    const { dto } = await getPlayerDashboard({
      region: 'br',
      name: 'AnalyticsUser',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
      allowRevalidate: false,
    });

    expect(dto.meta.analyticsFallback).toBe(false);
    expect(dto.maps.map((m) => m.mapName).sort()).toEqual(['Ascent', 'Haven', 'Split']);
    expect(dto.bestAgentByMap.analyzedMatchesCount).toBe(3);
  });
});
