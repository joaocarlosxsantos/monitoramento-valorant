import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MatchPlayerRecord } from '@/domain/types';

const mocks = vi.hoisted(() => ({
  findAccountByLookup: vi.fn(),
  getRecentMatchPlayerStats: vi.fn(),
  getMatchPlayerStatsSince: vi.fn().mockResolvedValue([]),
  getCompetitiveMatchesWithPartyData: vi.fn(),
  getCompetitiveMatchesForAnalytics: vi.fn().mockResolvedValue([]),
  getRecentMmrEvents: vi.fn(),
  getMmrEventsSince: vi.fn(),
  selectValorantProvider: vi.fn(),
  upsertAccount: vi.fn(),
  upsertMmrEvents: vi.fn(),
  upsertMatchesAndStats: vi.fn(),
  upsertDailySnapshot: vi.fn(),
  acquireDbSyncLock: vi.fn(),
  releaseDbSyncLock: vi.fn(),
}));

vi.mock('@/db/repositories/accounts.repo', () => ({
  findAccountByLookup: mocks.findAccountByLookup,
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

function makeMatch(id: string, won: boolean, partyMembers: MatchPlayerRecord['partyMembers']): MatchPlayerRecord {
  return {
    matchId: id,
    puuid: 'puuid-main',
    region: 'br',
    platform: 'pc',
    queueId: 'competitive',
    queueName: 'Competitivo',
    seasonId: null,
    mapId: null,
    mapName: 'Ascent',
    startedAt: '2026-12-22T15:00:00.000Z',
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
    score: 4000,
    headshots: 10,
    bodyshots: 30,
    legshots: 10,
    damageDealt: 3000,
    damageReceived: 2000,
    roundsWon: won ? 13 : 7,
    roundsLost: won ? 7 : 13,
    partyMembers,
    roundStats: null,
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('player-dashboard.service partyStats paths', () => {
  it('caminho DB usa consulta dedicada de até 200 partidas (fora do recorte de input.limit)', async () => {
    mocks.selectValorantProvider.mockReturnValue({ name: 'henrikdev' });
    mocks.findAccountByLookup.mockResolvedValue({
      puuid: 'puuid-main',
      region: 'br',
      platform: 'pc',
      gameName: 'PlayerDB',
      tagLine: 'BR1',
      normalizedName: 'playerdb',
      normalizedTag: 'br1',
      accountLevel: 100,
      cardSmallUrl: null,
      cardWideUrl: null,
      currentTierId: 22,
      currentTierName: 'Ascendant 2',
      currentRr: 50,
      currentElo: 1950,
      lastRrChange: 20,
      peakTierId: 23,
      peakTierName: 'Ascendant 3',
      peakSeasonShort: 'e9a2',
      lastSyncedAt: new Date(),
      lastManualSyncAt: null,
      lastSyncStatus: 'ok',
      lastSyncError: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    mocks.getRecentMmrEvents.mockResolvedValue([]);
    mocks.getMmrEventsSince.mockResolvedValue([]);
    // Recorte recente só tem 1 partida solo
    mocks.getRecentMatchPlayerStats.mockResolvedValue([makeMatch('recent-1', true, [])]);
    // Consulta dedicada de party tem 3 partidas de duo (além do limit=1)
    mocks.getCompetitiveMatchesWithPartyData.mockResolvedValue([
      makeMatch('db-p-1', true, [{ puuid: 'secret-mate-puuid', name: 'Kaio', tag: 'BR1' }]),
      makeMatch('db-p-2', true, [{ puuid: 'secret-mate-puuid', name: 'Kaio', tag: 'BR1' }]),
      makeMatch('db-p-3', false, [{ puuid: 'secret-mate-puuid', name: 'Kaio', tag: 'BR1' }]),
    ]);

    const res = await getPlayerDashboard({
      region: 'br',
      name: 'PlayerDB',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 1,
    });

    expect(mocks.getCompetitiveMatchesWithPartyData).toHaveBeenCalledWith({
      puuid: 'puuid-main',
      region: 'br',
      platform: 'pc',
      limit: 200,
    });
    expect(res.dto.partyStats.analyzedMatchesCount).toBe(3);
    expect(res.dto.partyStats.duos).toHaveLength(1);
    expect(res.dto.partyStats.duos[0]?.matchesCount).toBe(3);
    expect(res.dto.partyStats.duos[0]?.isSmallSample).toBe(false);
    expect(JSON.stringify(res.dto)).not.toContain('secret-mate-puuid');
  });

  it('caminhos cold miss e cache em memória usam as partidas do provider sem expor puuid', async () => {
    mocks.findAccountByLookup.mockResolvedValue(null);
    mocks.acquireDbSyncLock.mockResolvedValue(true);
    mocks.releaseDbSyncLock.mockResolvedValue(undefined);
    mocks.upsertAccount.mockResolvedValue(undefined);
    mocks.upsertMmrEvents.mockResolvedValue(undefined);
    mocks.upsertMatchesAndStats.mockResolvedValue(undefined);
    mocks.upsertDailySnapshot.mockResolvedValue(undefined);
    mocks.getMmrEventsSince.mockResolvedValue([]);

    const providerMatches = [
      makeMatch('cold-1', true, [{ puuid: 'secret-cold-mate', name: 'Luna', tag: 'VAL' }]),
      makeMatch('cold-2', true, [{ puuid: 'secret-cold-mate', name: 'Luna', tag: 'VAL' }]),
      makeMatch('cold-3', true, []),
    ];

    const getAccountByRiotId = vi.fn().mockResolvedValue({
      puuid: 'puuid-cold',
      region: 'br',
      platform: 'pc',
      gameName: 'PlayerCold',
      tagLine: 'MEM1',
      accountLevel: 90,
      cardSmallUrl: null,
      cardWideUrl: null,
    });
    const getCurrentMmr = vi.fn().mockResolvedValue({
      currentTierId: 21,
      currentTierName: 'Ascendant 1',
      currentRr: 40,
      currentElo: 1840,
      lastRrChange: 18,
      peakTierId: null,
      peakTierName: null,
      peakSeasonShort: null,
    });
    const getMmrHistory = vi.fn().mockResolvedValue([]);
    const getRecentMatches = vi.fn().mockResolvedValue(providerMatches);

    mocks.selectValorantProvider.mockReturnValue({
      name: 'henrikdev',
      getAccountByRiotId,
      getCurrentMmr,
      getMmrHistory,
      getRecentMatches,
    });

    // 1. Cold miss
    const cold = await getPlayerDashboard({
      region: 'br',
      name: 'PlayerCold',
      tag: 'MEM1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 1,
    });

    expect(cold.dto.meta.dataSource).toBe('synced');
    expect(cold.dto.partyStats.analyzedMatchesCount).toBe(3);
    expect(cold.dto.partyStats.soloMatchesCount).toBe(1);
    expect(cold.dto.partyStats.duos).toHaveLength(1);
    expect(cold.dto.partyStats.duos[0]?.members).toEqual([{ name: 'Luna', tag: 'VAL' }]);
    expect(cold.dto.partyStats.duos[0]?.isSmallSample).toBe(true);
    expect(JSON.stringify(cold.dto)).not.toContain('secret-cold-mate');

    // 2. Cache em memória (não chama o provider novamente)
    const mem = await getPlayerDashboard({
      region: 'br',
      name: 'PlayerCold',
      tag: 'MEM1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 1,
    });

    expect(getRecentMatches).toHaveBeenCalledTimes(1);
    expect(mem.dto.meta.dataSource).toBe('db');
    expect(mem.dto.partyStats.analyzedMatchesCount).toBe(3);
    expect(mem.dto.partyStats.duos).toHaveLength(1);
    expect(JSON.stringify(mem.dto)).not.toContain('secret-cold-mate');
  });
});
