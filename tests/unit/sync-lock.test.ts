import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/app/api/player/[region]/[name]/[tag]/route';
import '@/app/api/player/[region]/[name]/[tag]/sync/route';
import { ProviderError } from '@/providers/types';
import {
  buildSessionEntryKey,
  hasSessionEntered,
  markSessionEntered,
} from '@/components/dashboard/session-entry';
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

function makeDbAccount(overrides: Partial<{
  puuid: string;
  gameName: string;
  tagLine: string;
  lastSyncedAt: Date | null;
  lastManualSyncAt: Date | null;
}> = {}) {
  const now = new Date();
  return {
    puuid: overrides.puuid ?? 'puuid-lock-1',
    region: 'br',
    platform: 'pc',
    gameName: overrides.gameName ?? 'LockPlayer',
    tagLine: overrides.tagLine ?? 'BR1',
    normalizedName: (overrides.gameName ?? 'LockPlayer').toLowerCase(),
    normalizedTag: (overrides.tagLine ?? 'BR1').toLowerCase(),
    accountLevel: 120,
    cardSmallUrl: null,
    cardWideUrl: null,
    currentTierId: 22,
    currentTierName: 'Ascendant 2',
    currentRr: 55,
    currentElo: 1955,
    lastRrChange: 18,
    peakTierId: 23,
    peakTierName: 'Ascendant 3',
    peakSeasonShort: 'e9a2',
    lastSyncedAt: overrides.lastSyncedAt !== undefined ? overrides.lastSyncedAt : now,
    lastManualSyncAt: overrides.lastManualSyncAt !== undefined ? overrides.lastManualSyncAt : null,
    lastSyncStatus: 'ok',
    lastSyncError: null,
    createdAt: now,
    updatedAt: now,
  };
}

function makeWorkingProvider(puuid = 'puuid-cold-1', gameName = 'ColdPlayer', tagLine = 'BR1') {
  return {
    name: 'henrikdev' as const,
    getAccountByRiotId: vi.fn().mockResolvedValue({
      puuid,
      region: 'br',
      platform: 'pc',
      gameName,
      tagLine,
      accountLevel: 80,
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
    getRecentMatches: vi.fn().mockResolvedValue([]),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-23T15:00:00.000Z'));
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
  vi.unstubAllEnvs();
});

describe('trava de F5 e cooldown manual de 60s', () => {
  it('usa 60s como default de SYNC_MANUAL_COOLDOWN_SECONDS', async () => {
    vi.stubEnv('SYNC_MANUAL_COOLDOWN_SECONDS', '');
    delete process.env.SYNC_MANUAL_COOLDOWN_SECONDS;
    const { getServerEnv } = await import('@/lib/env');
    expect(getServerEnv().SYNC_MANUAL_COOLDOWN_SECONDS).toBe(60);
  });

  it('primeira entrada stale (allowRevalidate: true) agenda revalidate; sem flag (F5) não agenda', async () => {
    const provider = makeWorkingProvider();
    mocks.selectValorantProvider.mockReturnValue(provider);

    const staleAt = new Date(Date.now() - 10 * 60 * 1000); // 10 min atrás (> TTL 240s)
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount({ lastSyncedAt: staleAt }));

    const { getPlayerDashboard } = await import('@/services/player-dashboard.service');

    // F5 (sem flag): lê DB stale e NÃO agenda revalidate
    const f5Res = await getPlayerDashboard({
      region: 'br',
      name: 'LockPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
    });
    expect(f5Res.dto.meta.syncStatus).toBe('stale');
    expect(f5Res.revalidate).toBeUndefined();

    // Primeira entrada (com flag): agenda revalidate
    const entryRes = await getPlayerDashboard({
      region: 'br',
      name: 'LockPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
      allowRevalidate: true,
    });
    expect(entryRes.dto.meta.syncStatus).toBe('stale');
    expect(entryRes.revalidate).toBeTypeOf('function');
  });

  it('primeira entrada com conta fresh respeita o TTL e não agenda revalidate', async () => {
    mocks.selectValorantProvider.mockReturnValue(makeWorkingProvider());
    const freshAt = new Date(Date.now() - 30 * 1000); // 30s atrás (< TTL 240s)
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount({ lastSyncedAt: freshAt }));

    const { getPlayerDashboard } = await import('@/services/player-dashboard.service');
    const res = await getPlayerDashboard({
      region: 'br',
      name: 'LockPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
      allowRevalidate: true,
    });

    expect(res.dto.meta.syncStatus).toBe('fresh');
    expect(res.revalidate).toBeUndefined();
  });

  it('cold miss sincroniza mesmo sem flag e F5 subsequente em memória stale não revalida', async () => {
    const provider = makeWorkingProvider('puuid-mem-1', 'MemPlayer', 'BR1');
    mocks.selectValorantProvider.mockReturnValue(provider);
    mocks.findAccountByLookup.mockResolvedValue(null);

    const { getPlayerDashboard } = await import('@/services/player-dashboard.service');

    // Cold miss sem flag: sincroniza normalmente
    const cold = await getPlayerDashboard({
      region: 'br',
      name: 'MemPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
    });
    expect(cold.dto.meta.dataSource).toBe('synced');
    expect(provider.getCurrentMmr).toHaveBeenCalledTimes(1);

    // Avança 5 min (> TTL 240s) -> cache em memória fica stale
    vi.advanceTimersByTime(5 * 60 * 1000);

    // F5 sem flag: devolve cache stale e não agenda revalidate
    const f5Stale = await getPlayerDashboard({
      region: 'br',
      name: 'MemPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
    });
    expect(f5Stale.dto.meta.syncStatus).toBe('stale');
    expect(f5Stale.revalidate).toBeUndefined();
    expect(provider.getCurrentMmr).toHaveBeenCalledTimes(1);

    // Primeira entrada com flag em memória stale: agenda revalidate
    const entryStale = await getPlayerDashboard({
      region: 'br',
      name: 'MemPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
      allowRevalidate: true,
    });
    expect(entryStale.dto.meta.syncStatus).toBe('stale');
    expect(entryStale.revalidate).toBeTypeOf('function');
  });

  it('segundo clique em < 60s devolve 429 com retryAfterSec e libera após 60s', async () => {
    delete process.env.SYNC_MANUAL_COOLDOWN_SECONDS;
    const provider = makeWorkingProvider('puuid-cd-1', 'CoolPlayer', 'BR1');
    mocks.selectValorantProvider.mockReturnValue(provider);
    mocks.findAccountByLookup.mockResolvedValue(
      makeDbAccount({ puuid: 'puuid-cd-1', gameName: 'CoolPlayer', tagLine: 'BR1', lastManualSyncAt: null }),
    );

    const { forceSyncPlayerDashboard } = await import('@/services/player-dashboard.service');

    const first = await forceSyncPlayerDashboard({
      region: 'br',
      name: 'CoolPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      limit: 20,
    });
    expect(first.status).toBe('ok');
    if (first.status === 'ok') {
      expect(first.dto.meta.nextManualSyncAt).not.toBeNull();
    }

    // 10s depois: ainda bloqueado (429 com retryAfterSec = 50)
    vi.advanceTimersByTime(10_000);
    await expect(
      forceSyncPlayerDashboard({
        region: 'br',
        name: 'CoolPlayer',
        tag: 'BR1',
        timezone: 'America/Sao_Paulo',
        limit: 20,
      }),
    ).rejects.toMatchObject({
      code: 'SYNC_COOLDOWN',
      statusCode: 429,
      retryAfterSec: 50,
    });

    // +50s (total 60s): liberado novamente
    vi.advanceTimersByTime(50_000);
    const second = await forceSyncPlayerDashboard({
      region: 'br',
      name: 'CoolPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      limit: 20,
    });
    expect(second.status).toBe('ok');
  });

  it('falha de sync manual também trava por 60s, persiste no banco e sobrevive a F5', async () => {
    delete process.env.SYNC_MANUAL_COOLDOWN_SECONDS;
    const failingProvider = {
      name: 'henrikdev' as const,
      getAccountByRiotId: vi.fn(),
      getCurrentMmr: vi.fn().mockRejectedValue(
        new ProviderError('UPSTREAM_UNAVAILABLE', 'HenrikDev fora', { statusCode: 503 }),
      ),
      getMmrHistory: vi.fn().mockRejectedValue(
        new ProviderError('UPSTREAM_UNAVAILABLE', 'HenrikDev fora', { statusCode: 503 }),
      ),
      getRecentMatches: vi.fn().mockRejectedValue(
        new ProviderError('UPSTREAM_UNAVAILABLE', 'HenrikDev fora', { statusCode: 503 }),
      ),
    };
    mocks.selectValorantProvider.mockReturnValue(failingProvider);

    const dbRow = makeDbAccount({
      puuid: 'puuid-fail-1',
      gameName: 'FailPlayer',
      tagLine: 'BR1',
      lastManualSyncAt: null,
    });
    mocks.findAccountByLookup.mockResolvedValue(dbRow);

    const { forceSyncPlayerDashboard, getPlayerDashboard } = await import(
      '@/services/player-dashboard.service'
    );

    // 1. Tentativa manual falha -> devolve cache-fallback com nextManualSyncAt preenchido e persiste no banco
    const failedRes = await forceSyncPlayerDashboard({
      region: 'br',
      name: 'FailPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      limit: 20,
    });
    expect(failedRes.status).toBe('ok');
    if (failedRes.status === 'ok') {
      expect(failedRes.dto.meta.dataSource).toBe('cache-fallback');
      expect(failedRes.dto.meta.nextManualSyncAt).not.toBeNull();
    }
    expect(mocks.touchAccountManualSyncAt).toHaveBeenCalledTimes(1);
    const persistedAt = mocks.touchAccountManualSyncAt.mock.calls[0]?.[1] as Date;
    expect(persistedAt).toBeInstanceOf(Date);

    // 2. Segundo clique em < 60s -> 429 com retryAfterSec
    vi.advanceTimersByTime(15_000);
    await expect(
      forceSyncPlayerDashboard({
        region: 'br',
        name: 'FailPlayer',
        tag: 'BR1',
        timezone: 'America/Sao_Paulo',
        limit: 20,
      }),
    ).rejects.toMatchObject({
      code: 'SYNC_COOLDOWN',
      statusCode: 429,
      retryAfterSec: 45,
    });

    // 3. F5 (GET) lê lastManualSyncAt do banco e devolve nextManualSyncAt ativo
    mocks.findAccountByLookup.mockResolvedValue({ ...dbRow, lastManualSyncAt: persistedAt });
    const afterF5 = await getPlayerDashboard({
      region: 'br',
      name: 'FailPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
    });
    expect(afterF5.dto.meta.nextManualSyncAt).not.toBeNull();
  });

  it('cache em memória preserva nextManualSyncAt após sync manual e F5', async () => {
    delete process.env.SYNC_MANUAL_COOLDOWN_SECONDS;
    const provider = makeWorkingProvider('puuid-mem-cd', 'MemCool', 'BR1');
    mocks.selectValorantProvider.mockReturnValue(provider);
    mocks.findAccountByLookup.mockResolvedValue(null);

    const { forceSyncPlayerDashboard, getPlayerDashboard } = await import(
      '@/services/player-dashboard.service'
    );

    await forceSyncPlayerDashboard({
      region: 'br',
      name: 'MemCool',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      limit: 20,
    });

    vi.advanceTimersByTime(20_000);

    const afterF5 = await getPlayerDashboard({
      region: 'br',
      name: 'MemCool',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
    });
    expect(afterF5.dto.meta.nextManualSyncAt).not.toBeNull();
    const diffSec = Math.round(
      (new Date(afterF5.dto.meta.nextManualSyncAt!).getTime() - Date.now()) / 1000,
    );
    expect(diffSec).toBe(40);
  });

  it('helper session-entry normaliza chave e controla primeira entrada por jogador', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });

    const key = buildSessionEntryKey(' BR ', ' PlayerOne ', 'Tag1');
    expect(key).toBe('valpulse:entry:br:playerone:tag1');
    expect(hasSessionEntered(key)).toBe(false);
    markSessionEntered(key);
    expect(hasSessionEntered(key)).toBe(true);
    expect(hasSessionEntered(buildSessionEntryKey('br', 'Other', 'Tag1'))).toBe(false);
  });

  it('rota GET só agenda revalidate com ?entry=1 e rota POST devolve HTTP 429 + Retry-After no segundo clique', async () => {
    delete process.env.SYNC_MANUAL_COOLDOWN_SECONDS;
    const provider = makeWorkingProvider('puuid-route-1', 'RoutePlayer', 'BR1');
    mocks.selectValorantProvider.mockReturnValue(provider);

    const staleAt = new Date(Date.now() - 10 * 60 * 1000);
    const dbRow = makeDbAccount({
      puuid: 'puuid-route-1',
      gameName: 'RoutePlayer',
      tagLine: 'BR1',
      lastSyncedAt: staleAt,
      lastManualSyncAt: null,
    });
    mocks.findAccountByLookup.mockResolvedValue(dbRow);

    const { GET } = await import('@/app/api/player/[region]/[name]/[tag]/route');
    const { POST } = await import('@/app/api/player/[region]/[name]/[tag]/sync/route');
    const params = Promise.resolve({ region: 'br', name: 'RoutePlayer', tag: 'BR1' });

    // GET sem entry (F5) -> 200 OK, stale, não dispara provider
    const f5Resp = await GET(
      new Request('http://localhost/api/player/br/RoutePlayer/BR1?tz=America/Sao_Paulo'),
      { params },
    );
    expect(f5Resp.status).toBe(200);
    expect(provider.getCurrentMmr).not.toHaveBeenCalled();

    // GET com ?entry=invalid -> 400 VALIDATION_ERROR
    const badEntryResp = await GET(
      new Request('http://localhost/api/player/br/RoutePlayer/BR1?tz=America/Sao_Paulo&entry=true'),
      { params },
    );
    expect(badEntryResp.status).toBe(400);

    // POST 1 -> 200 OK com nextManualSyncAt
    const post1 = await POST(
      new Request('http://localhost/api/player/br/RoutePlayer/BR1/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tz: 'America/Sao_Paulo' }),
      }),
      { params },
    );
    expect(post1.status).toBe(200);
    const body1 = await post1.json();
    expect(body1.meta.nextManualSyncAt).not.toBeNull();

    // POST 2 em < 60s -> 429 com Retry-After e retryAfterSec
    vi.advanceTimersByTime(5_000);
    const post2 = await POST(
      new Request('http://localhost/api/player/br/RoutePlayer/BR1/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tz: 'America/Sao_Paulo' }),
      }),
      { params },
    );
    expect(post2.status).toBe(429);
    expect(post2.headers.get('Retry-After')).toBe('55');
    const body2 = await post2.json();
    expect(body2.error.code).toBe('SYNC_COOLDOWN');
    expect(body2.error.retryAfterSec).toBe(55);
  });
});
