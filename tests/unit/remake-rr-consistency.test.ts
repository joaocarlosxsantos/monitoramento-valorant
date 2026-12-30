import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountRow } from '@/db/schema';
import { computeDailyRrTimeline } from '@/domain/rr-timeline';
import type { MatchPlayerRecord, MmrEvent } from '@/domain/types';

const findAccountByLookupMock = vi.fn();
const getRecentMmrEventsMock = vi.fn();
const getMmrEventsSinceMock = vi.fn();
const getMmrEventsByMatchIdsMock = vi.fn();
const getRecentMatchPlayerStatsMock = vi.fn();
const getMatchPlayerStatsSinceMock = vi.fn();
const getCompetitiveMatchesWithPartyDataMock = vi.fn();
const getCompetitiveMatchesForAnalyticsMock = vi.fn();

vi.mock('@/db/repositories/accounts.repo', () => ({
  findAccountByLookup: (...args: unknown[]) => findAccountByLookupMock(...args),
  touchAccountManualSyncAt: vi.fn().mockResolvedValue(undefined),
  upsertAccount: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/db/repositories/mmr.repo', () => ({
  getRecentMmrEvents: (...args: unknown[]) => getRecentMmrEventsMock(...args),
  getMmrEventsSince: (...args: unknown[]) => getMmrEventsSinceMock(...args),
  getMmrEventsByMatchIds: (...args: unknown[]) => getMmrEventsByMatchIdsMock(...args),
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

const savedHenrikKey = process.env.HENRIK_API_KEY;

function makeAccountRow(): AccountRow {
  const now = new Date('2026-12-23T18:00:00.000Z');
  return {
    puuid: 'puuid-remake-rr',
    region: 'br',
    platform: 'pc',
    gameName: 'SurrenderTest',
    tagLine: 'BR1',
    normalizedName: 'surrendertest',
    normalizedTag: 'br1',
    accountLevel: 100,
    cardSmallUrl: null,
    cardWideUrl: null,
    currentTierId: 18,
    currentTierName: 'Diamond 1',
    currentRr: 50,
    currentElo: 1850,
    lastRrChange: 20,
    peakTierId: 19,
    peakTierName: 'Diamond 2',
    peakSeasonShort: 'e9a3',
    lastSyncedAt: now,
    lastManualSyncAt: null,
    lastSyncStatus: 'ok',
    lastSyncError: null,
    createdAt: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000),
    updatedAt: now,
  };
}

function makeMatch(index: number, overrides: Partial<MatchPlayerRecord> = {}): MatchPlayerRecord {
  const baseMs = new Date('2026-12-23T17:00:00.000Z').getTime();
  const startedAt = new Date(baseMs - index * 3 * 60 * 60 * 1000).toISOString();
  return {
    matchId: `match-${index}`,
    puuid: 'puuid-remake-rr',
    region: 'br',
    platform: 'pc',
    queueId: 'competitive',
    queueName: 'Competitive',
    seasonId: 'season-1',
    mapId: null,
    mapName: index % 2 === 0 ? 'Ascent' : 'Bind',
    startedAt,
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
    tierIdAtMatch: 18,
    kills: 18,
    deaths: 12,
    assists: 4,
    score: 4200,
    headshots: 8,
    bodyshots: 24,
    legshots: 4,
    damageDealt: 2800,
    damageReceived: 2000,
    roundsWon: 13,
    roundsLost: 7,
    partyMembers: [{ puuid: 'duo-1', name: 'Duo', tag: 'BR1' }],
    roundStats: {
      roundsCount: 20,
      firstBloods: 2,
      firstDeaths: 1,
      kastRounds: 14,
      clutchesWon: 1,
      clutchesAttempted: 2,
      plants: 1,
      defuses: 1,
      weaponKills: { Vandal: 14 },
    },
    ...overrides,
  };
}

function makeMmrEvent(index: number, rrDelta: number): MmrEvent {
  const baseMs = new Date('2026-12-23T17:00:00.000Z').getTime();
  return {
    matchId: `match-${index}`,
    playedAt: new Date(baseMs - index * 3 * 60 * 60 * 1000).toISOString(),
    seasonId: 'season-1',
    seasonShort: 'e9a3',
    mapId: null,
    mapName: index % 2 === 0 ? 'Ascent' : 'Bind',
    tierId: 18,
    tierName: 'Diamond 1',
    rrAfter: 50,
    eloAfter: 1850,
    rrDelta,
    refundedRr: 0,
  };
}

describe('Remake reconciliation independence from limit (DB MMR lookup by matchIds)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.HENRIK_API_KEY = 'HDEV-test-key';
    findAccountByLookupMock.mockResolvedValue(makeAccountRow());
    getMmrEventsSinceMock.mockResolvedValue([]);
    getMatchPlayerStatsSinceMock.mockResolvedValue([]);
  });

  afterEach(() => {
    if (savedHenrikKey === undefined) {
      delete process.env.HENRIK_API_KEY;
    } else {
      process.env.HENRIK_API_KEY = savedHenrikKey;
    }
  });

  it('rendição válida de 5 rounds na posição #35 conta igualmente em limit=20 e limit=40 (45 partidas)', async () => {
    // 45 partidas: #35 é uma rendição válida de 5 rounds gravada inicialmente com isRemake=true
    // (pois o mapper ainda não conhece o rrDelta), mas tem evento de RR (-18) no banco.
    // #45 (extra) é um remake real de 2 rounds (sempre remake) e #46 é 4 rounds com rrDelta=0 (remake).
    const allMatches: MatchPlayerRecord[] = [];
    const allMmrEventsByMatchId = new Map<string, MmrEvent>();

    for (let i = 0; i < 45; i++) {
      if (i === 34) {
        allMatches.push(
          makeMatch(i, {
            roundsPlayed: 5,
            roundsWon: 1,
            roundsLost: 4,
            won: false,
            isRemake: true,
          }),
        );
        allMmrEventsByMatchId.set(`match-${i}`, makeMmrEvent(i, -18));
      } else {
        allMatches.push(makeMatch(i));
        allMmrEventsByMatchId.set(`match-${i}`, makeMmrEvent(i, 18));
      }
    }

    // Adiciona 1 remake verdadeiro de 3 rounds e 1 remake de 4 rounds com rrDelta=0
    allMatches.push(makeMatch(45, { roundsPlayed: 3, roundsWon: 2, roundsLost: 1, isRemake: true }));
    allMmrEventsByMatchId.set('match-45', makeMmrEvent(45, 0));
    allMatches.push(makeMatch(46, { roundsPlayed: 4, roundsWon: 2, roundsLost: 2, isRemake: true }));
    allMmrEventsByMatchId.set('match-46', makeMmrEvent(46, 0));

    const allEventsDesc = Array.from(allMmrEventsByMatchId.values());

    getRecentMmrEventsMock.mockImplementation(async (_puuid: string, limit: number) =>
      allEventsDesc.slice(0, limit),
    );
    getMmrEventsByMatchIdsMock.mockImplementation(async (_puuid: string, matchIds: string[]) =>
      matchIds
        .map((id) => allMmrEventsByMatchId.get(id))
        .filter((ev): ev is MmrEvent => ev !== undefined),
    );
    getRecentMatchPlayerStatsMock.mockImplementation(async ({ limit }: { limit: number }) =>
      allMatches.slice(0, limit),
    );
    getCompetitiveMatchesForAnalyticsMock.mockResolvedValue(allMatches);
    getCompetitiveMatchesWithPartyDataMock.mockResolvedValue(allMatches);

    const { dto: dto20 } = await getPlayerDashboard({
      region: 'br',
      name: 'SurrenderTest',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
      allowRevalidate: false,
    });

    const { dto: dto40 } = await getPlayerDashboard({
      region: 'br',
      name: 'SurrenderTest',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 40,
      allowRevalidate: false,
    });

    const totalMaps20 = dto20.maps.reduce((sum, m) => sum + m.matchesCount, 0);
    const totalMaps40 = dto40.maps.reduce((sum, m) => sum + m.matchesCount, 0);

    expect(totalMaps20).toBe(45);
    expect(totalMaps40).toBe(45);
    expect(dto20.bestAgentByMap.analyzedMatchesCount).toBe(45);
    expect(dto40.bestAgentByMap.analyzedMatchesCount).toBe(45);
    expect(dto20.personalRecords.analyzedMatchesCount).toBe(45);
    expect(dto40.personalRecords.analyzedMatchesCount).toBe(45);
    expect(dto20.timePerformance.analyzedMatchesCount).toBe(45);
    expect(dto40.timePerformance.analyzedMatchesCount).toBe(45);
    expect(dto20.roundStats.analyzedMatchesCount).toBe(45);
    expect(dto40.roundStats.analyzedMatchesCount).toBe(45);
    expect(dto20.partyStats.analyzedMatchesCount).toBe(45);
    expect(dto40.partyStats.analyzedMatchesCount).toBe(45);
    expect(getMmrEventsByMatchIdsMock).toHaveBeenCalledTimes(2);
    // Busca RR no banco para partidas analíticas ainda sem evento na janela recente (inclui rendição #34 e remakes #45/#46).
    const fetchedIds20 = (getMmrEventsByMatchIdsMock.mock.calls[0]?.[1] as string[]) ?? [];
    expect(fetchedIds20).toContain('match-34');
    expect(fetchedIds20).toContain('match-45');
    expect(fetchedIds20).toContain('match-46');
  });

  it('busca getMmrEventsByMatchIds para partidas analíticas sem RR na janela recente para cobertura dos insights', async () => {
    const normalMatches = Array.from({ length: 60 }, (_, idx) => makeMatch(idx, { roundsPlayed: 20 }));
    getRecentMmrEventsMock.mockResolvedValue([]);
    getRecentMatchPlayerStatsMock.mockResolvedValue(normalMatches.slice(0, 21));
    getCompetitiveMatchesForAnalyticsMock.mockResolvedValue(normalMatches);
    getCompetitiveMatchesWithPartyDataMock.mockResolvedValue(normalMatches);

    const { dto } = await getPlayerDashboard({
      region: 'br',
      name: 'SurrenderTest',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
      allowRevalidate: false,
    });

    expect(dto.bestAgentByMap.analyzedMatchesCount).toBe(60);
    expect(getMmrEventsByMatchIdsMock).toHaveBeenCalledTimes(1);
    const fetchedIds = (getMmrEventsByMatchIdsMock.mock.calls[0]?.[1] as string[]) ?? [];
    expect(fetchedIds).toHaveLength(60);
  });

  it('computeDailyRrTimeline usa isRemakeMatch e inclui rendição válida de 5 rounds com rrDelta != 0', () => {
    const yesterdayIso = '2026-12-22T18:00:00.000Z';
    const surrenderMatch = makeMatch(1, {
      matchId: 'surrender-5r',
      startedAt: yesterdayIso,
      roundsPlayed: 5,
      roundsWon: 1,
      roundsLost: 4,
      won: false,
      isRemake: true, // flag gravada antes de conhecer o rrDelta
    });
    const surrenderEvent: MmrEvent = {
      matchId: 'surrender-5r',
      playedAt: yesterdayIso,
      seasonId: 'season-1',
      seasonShort: 'e9a3',
      mapId: null,
      mapName: 'Ascent',
      tierId: 18,
      tierName: 'Diamond 1',
      rrAfter: 32,
      eloAfter: 1832,
      rrDelta: -18,
      refundedRr: 0,
    };

    const timeline = computeDailyRrTimeline({
      mmrEvents: [surrenderEvent],
      matches: [surrenderMatch],
      todaySummary: { localDate: '2026-12-23', rrNet: 0, matchesCount: 0 },
      timezone: 'America/Sao_Paulo',
      now: new Date('2026-12-23T18:00:00.000Z'),
    });

    const day = timeline.days.find((d) => d.localDate === '2026-12-22');
    expect(day?.matchesCount).toBe(1);
    expect(day?.rrNet).toBe(-18);
  });
});
