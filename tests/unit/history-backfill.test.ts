import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/app/api/player/[region]/[name]/[tag]/history/route';
import type { MatchPlayerRecord } from '@/domain/types';
import { HistoryBackfillBodySchema } from '@/domain/validators';
import { resetCircuitBreakerForTests } from '@/services/circuit-breaker.service';
import { resetDashboardCachesForTests } from '@/services/player-dashboard.service';
import { resetBackfillStateForTests } from '@/services/player-history.service';
import { resetSyncStateForTests } from '@/services/player-sync.service';
import { resetRateLimitBucketsForTests } from '@/services/rate-limit.service';

const mocks = vi.hoisted(() => ({
  findAccountByLookup: vi.fn(),
  getRecentMatchPlayerStats: vi.fn(),
  getMatchPlayerStatsSince: vi.fn(),
  getCompetitiveMatchesWithPartyData: vi.fn(),
  getCompetitiveMatchesForAnalytics: vi.fn(),
  upsertMatchesAndStats: vi.fn(),
  getRecentMmrEvents: vi.fn(),
  getMmrEventsSince: vi.fn(),
  acquireDbSyncLock: vi.fn(),
  releaseDbSyncLock: vi.fn(),
  getDbProviderHealth: vi.fn(),
  upsertDbProviderHealth: vi.fn(),
  consumeDbRateLimit: vi.fn(),
  selectValorantProvider: vi.fn(),
}));

vi.mock('@/db/repositories/accounts.repo', () => ({
  findAccountByLookup: mocks.findAccountByLookup,
  touchAccountManualSyncAt: vi.fn().mockResolvedValue(undefined),
  upsertAccount: vi.fn().mockResolvedValue(undefined),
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
  upsertMmrEvents: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/db/repositories/snapshots.repo', () => ({
  upsertDailySnapshot: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/db/repositories/locks.repo', () => ({
  acquireDbSyncLock: mocks.acquireDbSyncLock,
  releaseDbSyncLock: mocks.releaseDbSyncLock,
  getDbProviderHealth: mocks.getDbProviderHealth,
  upsertDbProviderHealth: mocks.upsertDbProviderHealth,
  consumeDbRateLimit: mocks.consumeDbRateLimit,
  consumeDbHenrikQuota: vi.fn().mockResolvedValue({ allowed: true }),
}));

vi.mock('@/providers/factory', () => ({
  selectValorantProvider: mocks.selectValorantProvider,
}));

function makeDbAccount(overrides: Partial<{
  puuid: string;
  region: string;
  gameName: string;
  tagLine: string;
}> = {}) {
  const now = new Date();
  return {
    puuid: overrides.puuid ?? 'puuid-backfill-1',
    region: overrides.region ?? 'br',
    platform: 'pc',
    gameName: overrides.gameName ?? 'BackfillPlayer',
    tagLine: overrides.tagLine ?? 'BR1',
    normalizedName: (overrides.gameName ?? 'BackfillPlayer').toLowerCase(),
    normalizedTag: (overrides.tagLine ?? 'BR1').toLowerCase(),
    accountLevel: 140,
    cardSmallUrl: null,
    cardWideUrl: null,
    currentTierId: 22,
    currentTierName: 'Ascendant 2',
    currentRr: 65,
    currentElo: 1965,
    lastRrChange: 19,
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

function makeMatch(index: number, startedAtIso: string): MatchPlayerRecord {
  const won = index % 2 === 0;
  return {
    matchId: `match-bf-${index}`,
    puuid: 'puuid-backfill-1',
    region: 'br',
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
    kills: 18,
    deaths: 12,
    assists: 4,
    score: 4200,
    headshots: 14,
    bodyshots: 28,
    legshots: 4,
    damageDealt: 2900,
    damageReceived: 2100,
    roundsWon: won ? 13 : 7,
    roundsLost: won ? 7 : 13,
    partyMembers: [],
    roundStats: null,
  };
}

function makeProvider(recentMatchesImpl?: () => Promise<MatchPlayerRecord[]>) {
  return {
    name: 'henrikdev' as const,
    getAccountByRiotId: vi.fn(),
    getAccountByPuuid: vi.fn(),
    getCurrentMmr: vi.fn(),
    getMmrHistory: vi.fn(),
    getRecentMatches: vi.fn(recentMatchesImpl ?? (async () => [])),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-23T18:00:00.000Z'));
  resetDashboardCachesForTests();
  resetSyncStateForTests();
  resetBackfillStateForTests();
  resetRateLimitBucketsForTests();
  resetCircuitBreakerForTests();
  vi.clearAllMocks();
  mocks.getRecentMmrEvents.mockResolvedValue([]);
  mocks.getMmrEventsSince.mockResolvedValue([]);
  mocks.getRecentMatchPlayerStats.mockResolvedValue([]);
  mocks.getMatchPlayerStatsSince.mockResolvedValue([]);
  mocks.getCompetitiveMatchesWithPartyData.mockResolvedValue([]);
  mocks.getCompetitiveMatchesForAnalytics.mockResolvedValue([]);
  mocks.upsertMatchesAndStats.mockResolvedValue(undefined);
  mocks.acquireDbSyncLock.mockResolvedValue(true);
  mocks.releaseDbSyncLock.mockResolvedValue(undefined);
  mocks.getDbProviderHealth.mockResolvedValue(null);
  mocks.upsertDbProviderHealth.mockResolvedValue(undefined);
  mocks.consumeDbRateLimit.mockResolvedValue(1);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('HistoryBackfillBodySchema', () => {
  it('aplica defaults start=20 e limit=40 e aceita limites validos', () => {
    expect(HistoryBackfillBodySchema.parse(undefined)).toEqual({
      tz: 'America/Sao_Paulo',
      start: 20,
      limit: 40,
    });
    expect(HistoryBackfillBodySchema.parse({})).toEqual({
      tz: 'America/Sao_Paulo',
      start: 20,
      limit: 40,
    });
    expect(
      HistoryBackfillBodySchema.parse({ tz: 'America/Sao_Paulo', start: 0, limit: 5 }),
    ).toEqual({
      tz: 'America/Sao_Paulo',
      start: 0,
      limit: 5,
    });
    expect(HistoryBackfillBodySchema.parse({ start: 80, limit: 100 })).toEqual({
      tz: 'America/Sao_Paulo',
      start: 80,
      limit: 100,
    });
  });

  it('rejeita start negativo, > 80, nao inteiro e limit fora de 5..100', () => {
    expect(HistoryBackfillBodySchema.safeParse({ start: -1 }).success).toBe(false);
    expect(HistoryBackfillBodySchema.safeParse({ start: 81 }).success).toBe(false);
    expect(HistoryBackfillBodySchema.safeParse({ start: 20.5 }).success).toBe(false);
    expect(HistoryBackfillBodySchema.safeParse({ start: '20' }).success).toBe(false);
    expect(HistoryBackfillBodySchema.safeParse({ limit: 4 }).success).toBe(false);
    expect(HistoryBackfillBodySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(HistoryBackfillBodySchema.safeParse({ limit: 40.2 }).success).toBe(false);
    expect(HistoryBackfillBodySchema.safeParse({ tz: 'Invalid/Zone' }).success).toBe(false);
  });
});

describe('backfillPlayerHistory', () => {
  it('busca start=20, persiste via upsertMatchesAndStats e retorna dashboard atualizado + reachedEnd', async () => {
    const existing20 = Array.from({ length: 20 }, (_, i) =>
      makeMatch(i + 1, new Date(Date.now() - (i + 1) * 3 * 60 * 60 * 1000).toISOString()),
    );
    const older8 = Array.from({ length: 8 }, (_, i) =>
      makeMatch(21 + i, `2026-12-17T${String(20 - i).padStart(2, '0')}:00:00.000Z`),
    );

    const stored: MatchPlayerRecord[] = [...existing20];
    mocks.upsertMatchesAndStats.mockImplementation(async (records: MatchPlayerRecord[]) => {
      stored.push(...records);
    });
    mocks.getRecentMatchPlayerStats.mockImplementation(async ({ limit }: { limit: number }) =>
      stored.slice(0, limit),
    );

    const provider = makeProvider(async () => older8);
    mocks.selectValorantProvider.mockReturnValue(provider);
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount());

    const { backfillPlayerHistory } = await import('@/services/player-history.service');
    const result = await backfillPlayerHistory({
      provider,
      region: 'br',
      name: 'BackfillPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      start: 20,
      limit: 40,
    });

    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;

    expect(provider.getAccountByRiotId).not.toHaveBeenCalled();
    expect(provider.getRecentMatches).toHaveBeenCalledWith(
      expect.objectContaining({
        region: 'br',
        platform: 'pc',
        puuid: 'puuid-backfill-1',
        mode: 'competitive',
        size: 20,
        start: 20,
      }),
    );
    expect(mocks.upsertMatchesAndStats).toHaveBeenCalledWith(older8);
    expect(result.backfill).toEqual({
      fetchedCount: 8,
      start: 20,
      nextStart: 28,
      reachedEnd: true,
    });
    expect(result.dashboard.recentMatches).toHaveLength(28);
    expect(result.dashboard.recentMatches[27]?.localDate).toBe('2026-12-17');
    expect(result.dashboard.recentMatches[27]?.rrDelta).toBeNull();
  });

  it('marca reachedEnd=false quando API retorna pagina cheia de 20 partidas abaixo do teto', async () => {
    const fullPage20 = Array.from({ length: 20 }, (_, i) =>
      makeMatch(21 + i, new Date(Date.now() - (21 + i) * 3 * 60 * 60 * 1000).toISOString()),
    );
    const provider = makeProvider(async () => fullPage20);
    mocks.selectValorantProvider.mockReturnValue(provider);
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount());
    mocks.getRecentMatchPlayerStats.mockResolvedValue(fullPage20);

    const { backfillPlayerHistory } = await import('@/services/player-history.service');
    const result = await backfillPlayerHistory({
      provider,
      region: 'br',
      name: 'BackfillPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      start: 20,
      limit: 40,
    });

    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.backfill).toEqual({
        fetchedCount: 20,
        start: 20,
        nextStart: 40,
        reachedEnd: false,
      });
    }
  });

  it('retorna 404 quando conta nao existe no banco sem chamar getAccountByRiotId nem getRecentMatches', async () => {
    const provider = makeProvider();
    mocks.selectValorantProvider.mockReturnValue(provider);
    mocks.findAccountByLookup.mockResolvedValue(null);

    const { backfillPlayerHistory } = await import('@/services/player-history.service');
    await expect(
      backfillPlayerHistory({
        provider,
        region: 'br',
        name: 'MissingPlayer',
        tag: 'BR1',
        timezone: 'America/Sao_Paulo',
        start: 20,
        limit: 40,
      }),
    ).rejects.toMatchObject({
      code: 'PLAYER_NOT_FOUND',
      statusCode: 404,
    });

    expect(provider.getAccountByRiotId).not.toHaveBeenCalled();
    expect(provider.getRecentMatches).not.toHaveBeenCalled();
  });

  it('aplica cooldown de 30s por puuid apos sucesso e apos falha do provedor', async () => {
    const provider = makeProvider(async () => [
      makeMatch(21, '2026-12-18T15:00:00.000Z'),
    ]);
    mocks.selectValorantProvider.mockReturnValue(provider);
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount({ puuid: 'puuid-cd-bf' }));

    const { backfillPlayerHistory } = await import('@/services/player-history.service');

    // 1. Sucesso inicia cooldown de 30s
    const first = await backfillPlayerHistory({
      provider,
      region: 'br',
      name: 'BackfillPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      start: 20,
      limit: 40,
    });
    expect(first.status).toBe('ok');

    // 10s depois -> 429 com retryAfterSec=20
    vi.advanceTimersByTime(10_000);
    await expect(
      backfillPlayerHistory({
        provider,
        region: 'br',
        name: 'BackfillPlayer',
        tag: 'BR1',
        timezone: 'America/Sao_Paulo',
        start: 20,
        limit: 40,
      }),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      statusCode: 429,
      retryAfterSec: 20,
    });

    // +20s (total 30s): liberado; agora simula falha do provedor
    vi.advanceTimersByTime(20_000);
    const { ProviderError } = await import('@/providers/types');
    provider.getRecentMatches.mockRejectedValueOnce(
      new ProviderError('UPSTREAM_UNAVAILABLE', 'HenrikDev fora', { statusCode: 503 }),
    );
    await expect(
      backfillPlayerHistory({
        provider,
        region: 'br',
        name: 'BackfillPlayer',
        tag: 'BR1',
        timezone: 'America/Sao_Paulo',
        start: 20,
        limit: 40,
      }),
    ).rejects.toMatchObject({
      code: 'UPSTREAM_UNAVAILABLE',
      statusCode: 503,
    });

    // 5s apos a falha -> cooldown ativo (429 com retryAfterSec=25)
    vi.advanceTimersByTime(5_000);
    await expect(
      backfillPlayerHistory({
        provider,
        region: 'br',
        name: 'BackfillPlayer',
        tag: 'BR1',
        timezone: 'America/Sao_Paulo',
        start: 20,
        limit: 40,
      }),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      statusCode: 429,
      retryAfterSec: 25,
    });
  });

  it('retorna already_running quando ha lock concorrente em memoria ou no banco', async () => {
    let resolveMatches!: (value: MatchPlayerRecord[]) => void;
    const pendingMatches = new Promise<MatchPlayerRecord[]>((resolve) => {
      resolveMatches = resolve;
    });
    const provider = makeProvider(() => pendingMatches);
    mocks.selectValorantProvider.mockReturnValue(provider);
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount({ puuid: 'puuid-lock-bf' }));

    const { backfillPlayerHistory } = await import('@/services/player-history.service');

    const firstCall = backfillPlayerHistory({
      provider,
      region: 'br',
      name: 'BackfillPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      start: 20,
      limit: 40,
    });

    // Permite a primeira chamada chegar ate o provider
    await vi.advanceTimersByTimeAsync(0);

    const secondCall = await backfillPlayerHistory({
      provider,
      region: 'br',
      name: 'BackfillPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      start: 20,
      limit: 40,
    });
    expect(secondCall).toEqual({ status: 'already_running' });

    resolveMatches([]);
    const firstResult = await firstCall;
    expect(firstResult.status).toBe('ok');

    // Lock distribuido ocupado em outra instancia
    vi.advanceTimersByTime(31_000);
    mocks.acquireDbSyncLock.mockResolvedValueOnce(false);
    const thirdCall = await backfillPlayerHistory({
      provider,
      region: 'br',
      name: 'BackfillPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      start: 20,
      limit: 40,
    });
    expect(thirdCall).toEqual({ status: 'already_running' });
    expect(provider.getRecentMatches).toHaveBeenCalledTimes(1);
  });

  it('bloqueia chamada ao provedor quando circuit breaker esta aberto', async () => {
    const provider = makeProvider();
    mocks.selectValorantProvider.mockReturnValue(provider);
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount({ puuid: 'puuid-cb-bf' }));
    mocks.getDbProviderHealth.mockResolvedValue({
      providerName: 'henrikdev',
      consecutiveFailures: 3,
      openUntil: new Date(Date.now() + 45_000),
      lastStatusCode: 429,
    });

    const { backfillPlayerHistory } = await import('@/services/player-history.service');
    await expect(
      backfillPlayerHistory({
        provider,
        region: 'br',
        name: 'BackfillPlayer',
        tag: 'BR1',
        timezone: 'America/Sao_Paulo',
        start: 20,
        limit: 40,
      }),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      statusCode: 429,
      retryAfterSec: 45,
    });

    expect(provider.getRecentMatches).not.toHaveBeenCalled();
  });

  it('rota POST /history valida body, devolve 200, 202 e 429 com Retry-After e Cache-Control: no-store', async () => {
    const provider = makeProvider(async () => [makeMatch(21, '2026-12-17T18:00:00.000Z')]);
    mocks.selectValorantProvider.mockReturnValue(provider);
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount({ puuid: 'puuid-route-bf' }));

    const { POST } = await import('@/app/api/player/[region]/[name]/[tag]/history/route');
    const params = Promise.resolve({ region: 'br', name: 'BackfillPlayer', tag: 'BR1' });

    // Body invalido -> 400
    const badRes = await POST(
      new Request('http://localhost/api/player/br/BackfillPlayer/BR1/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ start: 81 }),
      }),
      { params },
    );
    expect(badRes.status).toBe(400);
    expect(badRes.headers.get('Cache-Control')).toBe('no-store');

    // Lock distribuido ocupado -> 202
    mocks.acquireDbSyncLock.mockResolvedValueOnce(false);
    const busyRes = await POST(
      new Request('http://localhost/api/player/br/BackfillPlayer/BR1/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tz: 'America/Sao_Paulo', start: 20, limit: 40 }),
      }),
      { params },
    );
    expect(busyRes.status).toBe(202);
    expect(busyRes.headers.get('Cache-Control')).toBe('no-store');

    // Sucesso -> 200
    const okRes = await POST(
      new Request('http://localhost/api/player/br/BackfillPlayer/BR1/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tz: 'America/Sao_Paulo', start: 20, limit: 40 }),
      }),
      { params },
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Cache-Control')).toBe('no-store');
    const okJson = await okRes.json();
    expect(okJson.backfill).toEqual({
      fetchedCount: 1,
      start: 20,
      nextStart: 21,
      reachedEnd: true,
    });

    // Segunda chamada imediata -> 429 com Retry-After
    vi.advanceTimersByTime(5_000);
    const cdRes = await POST(
      new Request('http://localhost/api/player/br/BackfillPlayer/BR1/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tz: 'America/Sao_Paulo', start: 20, limit: 40 }),
      }),
      { params },
    );
    expect(cdRes.status).toBe(429);
    expect(cdRes.headers.get('Retry-After')).toBe('25');
    expect(cdRes.headers.get('Cache-Control')).toBe('no-store');
  });
});
