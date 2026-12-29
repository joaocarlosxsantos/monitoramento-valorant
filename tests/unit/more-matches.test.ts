import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/app/api/player/[region]/[name]/[tag]/route';
import type { MatchPlayerRecord, MmrEvent } from '@/domain/types';
import {
  DEFAULT_MATCHES_LIMIT,
  MAX_MATCHES_LIMIT,
  PlayerQuerySchema,
  SyncRequestBodySchema,
} from '@/domain/validators';
import { resetCircuitBreakerForTests } from '@/services/circuit-breaker.service';
import { resetDashboardCachesForTests } from '@/services/player-dashboard.service';
import { resetSyncStateForTests } from '@/services/player-sync.service';
import { resetRateLimitBucketsForTests } from '@/services/rate-limit.service';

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

function makeDbAccount(overrides: Partial<{ lastSyncedAt: Date | null }> = {}) {
  const now = new Date();
  return {
    puuid: 'puuid-more-1',
    region: 'na',
    platform: 'pc',
    gameName: 'CAM Nagato',
    tagLine: '031',
    normalizedName: 'cam nagato',
    normalizedTag: '031',
    accountLevel: 150,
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
    lastSyncedAt: overrides.lastSyncedAt !== undefined ? overrides.lastSyncedAt : now,
    lastManualSyncAt: null,
    lastSyncStatus: 'ok',
    lastSyncError: null,
    createdAt: now,
    updatedAt: now,
  };
}

function makeMatch(index: number, startedAtIso: string, overrides?: Partial<MatchPlayerRecord>): MatchPlayerRecord {
  const won = index % 2 === 0;
  return {
    matchId: `match-${index}`,
    puuid: 'puuid-more-1',
    region: 'na',
    platform: 'pc',
    queueId: 'competitive',
    queueName: 'Competitivo',
    seasonId: 'e9a3',
    mapId: null,
    mapName: index % 2 === 0 ? 'Ascent' : 'Bind',
    startedAt: startedAtIso,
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
    agentName: index % 2 === 0 ? 'Jett' : 'Omen',
    agentIconUrl: null,
    tierIdAtMatch: 22,
    kills: 20,
    deaths: 10,
    assists: 5,
    score: 4500,
    headshots: 15,
    bodyshots: 30,
    legshots: 5,
    damageDealt: 3200,
    damageReceived: 2100,
    roundsWon: won ? 13 : 7,
    roundsLost: won ? 7 : 13,
    partyMembers: [],
    roundStats: null,
    ...overrides,
  };
}

function makeMmrEvent(index: number, playedAtIso: string, rrDelta: number, eloAfter: number): MmrEvent {
  return {
    matchId: `match-${index}`,
    playedAt: playedAtIso,
    seasonId: 'e9a3',
    seasonShort: 'e9a3',
    mapId: null,
    mapName: index % 2 === 0 ? 'Ascent' : 'Bind',
    tierId: 22,
    tierName: 'Ascendant 2',
    rrAfter: eloAfter % 100,
    eloAfter,
    rrDelta,
    refundedRr: 0,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-23T18:00:00.000Z'));
  resetDashboardCachesForTests();
  resetSyncStateForTests();
  resetRateLimitBucketsForTests();
  resetCircuitBreakerForTests();
  vi.clearAllMocks();
  mocks.getRecentMmrEvents.mockResolvedValue([]);
  mocks.getMmrEventsSince.mockResolvedValue([]);
  mocks.getRecentMatchPlayerStats.mockResolvedValue([]);
  mocks.getMatchPlayerStatsSince.mockResolvedValue([]);
  mocks.getCompetitiveMatchesWithPartyData.mockResolvedValue([]);
  mocks.getCompetitiveMatchesForAnalytics.mockResolvedValue([]);
  mocks.acquireDbSyncLock.mockResolvedValue(true);
  mocks.releaseDbSyncLock.mockResolvedValue(undefined);
  mocks.upsertAccount.mockResolvedValue(undefined);
  mocks.upsertMmrEvents.mockResolvedValue(undefined);
  mocks.upsertMatchesAndStats.mockResolvedValue(undefined);
  mocks.upsertDailySnapshot.mockResolvedValue(undefined);
  mocks.touchAccountManualSyncAt.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('validação zod de limit (teto seguro de 100)', () => {
  it('aceita default 20 e limites entre 5 e 100, rejeitando fora da faixa', () => {
    expect(PlayerQuerySchema.parse({}).limit).toBe(DEFAULT_MATCHES_LIMIT);
    expect(PlayerQuerySchema.parse({ limit: '40' }).limit).toBe(40);
    expect(PlayerQuerySchema.parse({ limit: String(MAX_MATCHES_LIMIT) }).limit).toBe(100);
    expect(SyncRequestBodySchema.parse({ limit: 100 }).limit).toBe(100);

    expect(PlayerQuerySchema.safeParse({ limit: '4' }).success).toBe(false);
    expect(PlayerQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(PlayerQuerySchema.safeParse({ limit: '-5' }).success).toBe(false);
    expect(PlayerQuerySchema.safeParse({ limit: 'abc' }).success).toBe(false);
    expect(PlayerQuerySchema.safeParse({ limit: '20.5' }).success).toBe(false);
    expect(SyncRequestBodySchema.safeParse({ limit: 101 }).success).toBe(false);
  });
});

describe('Carregar mais partidas (somente leitura do banco + trava PR #12)', () => {
  it('mostra 20 com hasMore=true quando banco tem 23, e carrega todas 23 com hasMore=false em limit=40 sem disparar sync', async () => {
    const provider = {
      name: 'henrikdev' as const,
      getAccountByRiotId: vi.fn(),
      getCurrentMmr: vi.fn(),
      getMmrHistory: vi.fn(),
      getRecentMatches: vi.fn(),
    };
    mocks.selectValorantProvider.mockReturnValue(provider);

    // Conta STALE (15 min atrás) para provar que Carregar mais nunca dispara sync
    const staleAt = new Date(Date.now() - 15 * 60 * 1000);
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount({ lastSyncedAt: staleAt }));

    const all23Matches = Array.from({ length: 23 }, (_, i) => {
      const ts = new Date(Date.now() - (i + 1) * 4 * 60 * 60 * 1000).toISOString();
      return makeMatch(i + 1, ts);
    });
    mocks.getRecentMatchPlayerStats.mockImplementation(async ({ limit }: { limit: number }) =>
      all23Matches.slice(0, limit),
    );

    const { getPlayerDashboard } = await import('@/services/player-dashboard.service');

    // Primeira página (limit=20, sem allowRevalidate)
    const page1 = await getPlayerDashboard({
      region: 'br',
      name: 'CAM Nagato',
      tag: '031',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
    });
    expect(page1.dto.recentMatches).toHaveLength(20);
    expect(page1.dto.matchesPagination).toEqual({
      limit: 20,
      maxLimit: 100,
      hasMore: true,
    });
    expect(page1.revalidate).toBeUndefined();

    // Carregar mais (limit=40, sem allowRevalidate)
    const page2 = await getPlayerDashboard({
      region: 'br',
      name: 'CAM Nagato',
      tag: '031',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 40,
    });
    expect(page2.dto.recentMatches).toHaveLength(23);
    expect(page2.dto.recentMatches[22]?.matchId).toBe('match-23');
    expect(page2.dto.matchesPagination).toEqual({
      limit: 40,
      maxLimit: 100,
      hasMore: false,
    });
    expect(page2.dto.overview.matchesCount).toBe(23);
    expect(page2.revalidate).toBeUndefined();
    expect(mocks.getRecentMmrEvents).toHaveBeenLastCalledWith('puuid-more-1', 40);
    expect(provider.getAccountByRiotId).not.toHaveBeenCalled();
    expect(provider.getCurrentMmr).not.toHaveBeenCalled();
    expect(provider.getRecentMatches).not.toHaveBeenCalled();
  });

  it('respeita o teto de 100 partidas (hasMore=false ao atingir 100 mesmo com 105 no banco)', async () => {
    mocks.selectValorantProvider.mockReturnValue({ name: 'henrikdev' });
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount());

    const all105 = Array.from({ length: 105 }, (_, i) =>
      makeMatch(i + 1, new Date(Date.now() - (i + 1) * 3 * 60 * 60 * 1000).toISOString()),
    );
    mocks.getRecentMatchPlayerStats.mockImplementation(async ({ limit }: { limit: number }) =>
      all105.slice(0, limit),
    );

    const { getPlayerDashboard } = await import('@/services/player-dashboard.service');
    const res = await getPlayerDashboard({
      region: 'br',
      name: 'CAM Nagato',
      tag: '031',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 100,
    });

    expect(res.dto.recentMatches).toHaveLength(100);
    expect(res.dto.matchesPagination).toEqual({
      limit: 100,
      maxLimit: 100,
      hasMore: false,
    });
  });

  it('caminho cache em memória stale com limit maior não dispara sync nem HenrikDev', async () => {
    const providerMatches = Array.from({ length: 25 }, (_, i) =>
      makeMatch(i + 1, new Date(Date.now() - (i + 1) * 3 * 60 * 60 * 1000).toISOString()),
    );
    const provider = {
      name: 'henrikdev' as const,
      getAccountByRiotId: vi.fn().mockResolvedValue({
        puuid: 'puuid-mem-more',
        region: 'br',
        platform: 'pc',
        gameName: 'MemMore',
        tagLine: 'BR1',
        accountLevel: 90,
        cardSmallUrl: null,
        cardWideUrl: null,
      }),
      getCurrentMmr: vi.fn().mockResolvedValue({
        currentTierId: 21,
        currentTierName: 'Ascendant 1',
        currentRr: 40,
        currentElo: 1840,
        lastRrChange: 15,
        peakTierId: null,
        peakTierName: null,
        peakSeasonShort: null,
      }),
      getMmrHistory: vi.fn().mockResolvedValue([]),
      getRecentMatches: vi.fn().mockResolvedValue(providerMatches),
    };
    mocks.selectValorantProvider.mockReturnValue(provider);
    mocks.findAccountByLookup.mockResolvedValue(null);

    const { getPlayerDashboard } = await import('@/services/player-dashboard.service');

    // Cold miss popula cache em memória
    const cold = await getPlayerDashboard({
      region: 'br',
      name: 'MemMore',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
    });
    expect(cold.dto.recentMatches).toHaveLength(20);
    expect(cold.dto.matchesPagination.hasMore).toBe(true);
    expect(provider.getRecentMatches).toHaveBeenCalledTimes(1);

    // Fica stale (> TTL 240s)
    vi.advanceTimersByTime(10 * 60 * 1000);

    // Carregar mais (sem allowRevalidate): lê da memória stale sem chamar HenrikDev
    const more = await getPlayerDashboard({
      region: 'br',
      name: 'MemMore',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 40,
    });
    expect(more.dto.meta.syncStatus).toBe('stale');
    expect(more.revalidate).toBeUndefined();
    expect(more.dto.recentMatches).toHaveLength(25);
    expect(more.dto.matchesPagination.hasMore).toBe(false);
    expect(provider.getRecentMatches).toHaveBeenCalledTimes(1);
    expect(provider.getCurrentMmr).toHaveBeenCalledTimes(1);
  });

  it('rota GET rejeita limit=101 com HTTP 400 e aceita limit=40 sem entry=1 sem chamar provider', async () => {
    const provider = {
      name: 'henrikdev' as const,
      getAccountByRiotId: vi.fn(),
      getCurrentMmr: vi.fn(),
      getMmrHistory: vi.fn(),
      getRecentMatches: vi.fn(),
    };
    mocks.selectValorantProvider.mockReturnValue(provider);
    mocks.findAccountByLookup.mockResolvedValue(
      makeDbAccount({ lastSyncedAt: new Date(Date.now() - 15 * 60 * 1000) }),
    );
    const all23 = Array.from({ length: 23 }, (_, i) =>
      makeMatch(i + 1, new Date(Date.now() - (i + 1) * 3 * 60 * 60 * 1000).toISOString()),
    );
    mocks.getRecentMatchPlayerStats.mockImplementation(async ({ limit }: { limit: number }) =>
      all23.slice(0, limit),
    );

    const { GET } = await import('@/app/api/player/[region]/[name]/[tag]/route');
    const params = Promise.resolve({ region: 'br', name: 'CAM%20Nagato', tag: '031' });

    const invalidResp = await GET(
      new Request('http://localhost/api/player/br/CAM%20Nagato/031?tz=America/Sao_Paulo&limit=101'),
      { params },
    );
    expect(invalidResp.status).toBe(400);

    const okResp = await GET(
      new Request('http://localhost/api/player/br/CAM%20Nagato/031?tz=America/Sao_Paulo&limit=40'),
      { params },
    );
    expect(okResp.status).toBe(200);
    const body = await okResp.json();
    expect(body.recentMatches).toHaveLength(23);
    expect(body.matchesPagination).toEqual({ limit: 40, maxLimit: 100, hasMore: false });
    expect(provider.getCurrentMmr).not.toHaveBeenCalled();
  });
});

describe('agregados com mais de 20 partidas no mesmo dia', () => {
  it('todaySummary e rrTimeline não ficam truncados em 20 quando há 25 partidas hoje', async () => {
    mocks.selectValorantProvider.mockReturnValue({ name: 'henrikdev' });
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount());

    // 25 partidas todas em 2026-12-23 em America/Sao_Paulo (entre 04:00 e 14:00 BRT)
    const today25Matches = Array.from({ length: 25 }, (_, i) => {
      const playedAt = new Date(Date.now() - (i + 1) * 20 * 60 * 1000).toISOString();
      return makeMatch(i + 1, playedAt);
    });
    const today25Events = today25Matches.map((m, i) => {
      const rrDelta = m.won ? 20 : -15;
      const eloAfter = 1960 - i * 5;
      return makeMmrEvent(i + 1, m.startedAt, rrDelta, eloAfter);
    });

    mocks.getRecentMatchPlayerStats.mockImplementation(async ({ limit }: { limit: number }) =>
      today25Matches.slice(0, limit),
    );
    mocks.getMatchPlayerStatsSince.mockResolvedValue(today25Matches);
    mocks.getRecentMmrEvents.mockResolvedValue(today25Events);
    mocks.getMmrEventsSince.mockResolvedValue(today25Events);

    const { getPlayerDashboard } = await import('@/services/player-dashboard.service');
    const res = await getPlayerDashboard({
      region: 'br',
      name: 'CAM Nagato',
      tag: '031',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
    });

    // Lista recente respeita limit=20 e sinaliza hasMore=true
    expect(res.dto.recentMatches).toHaveLength(20);
    expect(res.dto.matchesPagination.hasMore).toBe(true);

    // Resumo de hoje NÃO é truncado em 20: inclui todas as 25 partidas
    expect(res.dto.todaySummary.matchesCount).toBe(25);
    expect(res.dto.todaySummary.matches).toHaveLength(25);
    expect(res.dto.todaySummary.wins + res.dto.todaySummary.losses).toBe(25);
    expect(res.dto.todaySummary.partialStats).toBe(false);

    // Timeline diária também reflete todas as 25 partidas de hoje
    const todayTimelineEntry = res.dto.rrTimeline.days.find((d) => d.isToday);
    expect(todayTimelineEntry?.matchesCount).toBe(25);
    expect(todayTimelineEntry?.rrNet).toBe(res.dto.todaySummary.rrNet);
  });
});
