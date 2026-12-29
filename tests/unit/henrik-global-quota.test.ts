import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountRow } from '@/db/schema';
import { ProviderError } from '@/providers/types';

const consumeDbRateLimitMock = vi.fn();
const getDbProviderHealthMock = vi.fn();
const upsertDbProviderHealthMock = vi.fn();
const acquireDbSyncLockMock = vi.fn();
const releaseDbSyncLockMock = vi.fn();

const findAccountByLookupMock = vi.fn();
const touchAccountManualSyncAtMock = vi.fn();
const upsertAccountMock = vi.fn();

const getRecentMmrEventsMock = vi.fn();
const getMmrEventsSinceMock = vi.fn();
const upsertMmrEventsMock = vi.fn();

const getRecentMatchPlayerStatsMock = vi.fn();
const getMatchPlayerStatsSinceMock = vi.fn();
const getCompetitiveMatchesWithPartyDataMock = vi.fn();
const getCompetitiveMatchesForAnalyticsMock = vi.fn();
const getOldestCompetitiveMatchPlayedAtMock = vi.fn();
const getLatestCompetitiveMatchMock = vi.fn();
const upsertMatchesAndStatsMock = vi.fn();

const upsertDailySnapshotMock = vi.fn();

vi.mock('@/db/repositories/locks.repo', () => ({
  consumeDbRateLimit: (...args: unknown[]) => consumeDbRateLimitMock(...args),
  getDbProviderHealth: (...args: unknown[]) => getDbProviderHealthMock(...args),
  upsertDbProviderHealth: (...args: unknown[]) => upsertDbProviderHealthMock(...args),
  acquireDbSyncLock: (...args: unknown[]) => acquireDbSyncLockMock(...args),
  releaseDbSyncLock: (...args: unknown[]) => releaseDbSyncLockMock(...args),
}));

vi.mock('@/db/repositories/accounts.repo', () => ({
  findAccountByLookup: (...args: unknown[]) => findAccountByLookupMock(...args),
  touchAccountManualSyncAt: (...args: unknown[]) => touchAccountManualSyncAtMock(...args),
  upsertAccount: (...args: unknown[]) => upsertAccountMock(...args),
}));

vi.mock('@/db/repositories/mmr.repo', () => ({
  getRecentMmrEvents: (...args: unknown[]) => getRecentMmrEventsMock(...args),
  getMmrEventsSince: (...args: unknown[]) => getMmrEventsSinceMock(...args),
  getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
  upsertMmrEvents: (...args: unknown[]) => upsertMmrEventsMock(...args),
}));

vi.mock('@/db/repositories/matches.repo', () => ({
  getRecentMatchPlayerStats: (...args: unknown[]) => getRecentMatchPlayerStatsMock(...args),
  getMatchPlayerStatsSince: (...args: unknown[]) => getMatchPlayerStatsSinceMock(...args),
  getCompetitiveMatchesWithPartyData: (...args: unknown[]) =>
    getCompetitiveMatchesWithPartyDataMock(...args),
  getCompetitiveMatchesForAnalytics: (...args: unknown[]) =>
    getCompetitiveMatchesForAnalyticsMock(...args),
  getOldestCompetitiveMatchPlayedAt: (...args: unknown[]) =>
    getOldestCompetitiveMatchPlayedAtMock(...args),
  getLatestCompetitiveMatch: (...args: unknown[]) => getLatestCompetitiveMatchMock(...args),
  upsertMatchesAndStats: (...args: unknown[]) => upsertMatchesAndStatsMock(...args),
}));

vi.mock('@/db/repositories/snapshots.repo', () => ({
  upsertDailySnapshot: (...args: unknown[]) => upsertDailySnapshotMock(...args),
}));

import { henrikFetchJson } from '@/providers/henrikdev/client';
import { HenrikDevProvider } from '@/providers/henrikdev/provider';
import { getCircuitStatus, resetCircuitBreakerForTests } from '@/services/circuit-breaker.service';
import {
  forceSyncPlayerDashboard,
  getPlayerDashboard,
  getPlayerWeeklyReport,
} from '@/services/player-dashboard.service';
import {
  backfillPlayerHistory,
  resetBackfillStateForTests,
} from '@/services/player-history.service';
import { syncPlayerAccount } from '@/services/player-sync.service';
import {
  consumeHenrikGlobalQuota,
  HENRIK_GLOBAL_NON_PROFILE_LIMIT_PER_MINUTE,
  HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE,
  HENRIK_PER_IP_RATE_LIMIT_PER_MINUTE,
  resetHenrikGlobalQuotaForTests,
  runWithHenrikQuotaContext,
} from '@/services/rate-limit.service';

const savedHenrikKey = process.env.HENRIK_API_KEY;
const originalFetch = globalThis.fetch;

function makeAccountRow(overrides: Partial<AccountRow> = {}): AccountRow {
  const now = new Date('2026-12-23T12:00:00.000Z');
  return {
    puuid: 'puuid-quota-1',
    region: 'br',
    platform: 'pc',
    gameName: 'QuotaPlayer',
    tagLine: 'BR1',
    normalizedName: 'quotaplayer',
    normalizedTag: 'br1',
    accountLevel: 120,
    cardSmallUrl: null,
    cardWideUrl: null,
    currentTierId: 18,
    currentTierName: 'Diamond 1',
    currentRr: 60,
    currentElo: 1860,
    lastRrChange: 18,
    peakTierId: 19,
    peakTierName: 'Diamond 2',
    peakSeasonShort: 'e9a3',
    lastSyncedAt: new Date(now.getTime() - 10 * 60 * 1000),
    lastManualSyncAt: null,
    lastSyncStatus: 'ok',
    lastSyncError: null,
    createdAt: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
    updatedAt: now,
    ...overrides,
  };
}

describe('HenrikDev global quota cap', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetHenrikGlobalQuotaForTests();
    resetCircuitBreakerForTests();
    resetBackfillStateForTests();
    process.env.HENRIK_API_KEY = 'HDEV-test-key';
    consumeDbRateLimitMock.mockResolvedValue(1);
    getDbProviderHealthMock.mockResolvedValue(null);
    upsertDbProviderHealthMock.mockResolvedValue(undefined);
    acquireDbSyncLockMock.mockResolvedValue(true);
    releaseDbSyncLockMock.mockResolvedValue(undefined);
    findAccountByLookupMock.mockResolvedValue(null);
    touchAccountManualSyncAtMock.mockResolvedValue(undefined);
    upsertAccountMock.mockResolvedValue(undefined);
    getRecentMmrEventsMock.mockResolvedValue([]);
    getMmrEventsSinceMock.mockResolvedValue([]);
    upsertMmrEventsMock.mockResolvedValue(undefined);
    getRecentMatchPlayerStatsMock.mockResolvedValue([]);
    getMatchPlayerStatsSinceMock.mockResolvedValue([]);
    getCompetitiveMatchesWithPartyDataMock.mockResolvedValue([]);
    getCompetitiveMatchesForAnalyticsMock.mockResolvedValue([]);
    getOldestCompetitiveMatchPlayedAtMock.mockResolvedValue(null);
    getLatestCompetitiveMatchMock.mockResolvedValue(null);
    upsertMatchesAndStatsMock.mockResolvedValue(undefined);
    upsertDailySnapshotMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    if (savedHenrikKey === undefined) {
      delete process.env.HENRIK_API_KEY;
    } else {
      process.env.HENRIK_API_KEY = savedHenrikKey;
    }
    globalThis.fetch = originalFetch;
    resetHenrikGlobalQuotaForTests();
  });

  it('reutiliza rate_limit_buckets via consumeDbRateLimit com chave global e bloqueia acima do teto', async () => {
    const nowMs = new Date('2026-12-23T12:00:15.000Z').getTime();
    const expectedEpoch = Math.floor(nowMs / 60_000);

    consumeDbRateLimitMock.mockResolvedValueOnce(HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE);
    const allowedRes = await consumeHenrikGlobalQuota({ nowMs });
    expect(allowedRes).toEqual({ allowed: true });
    expect(consumeDbRateLimitMock).toHaveBeenCalledWith(
      `rl:henrikdev:global:${expectedEpoch}`,
      new Date(expectedEpoch * 60_000),
      new Date((expectedEpoch + 1) * 60_000),
    );

    consumeDbRateLimitMock.mockResolvedValueOnce(HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE + 1);
    const blockedRes = await consumeHenrikGlobalQuota({ nowMs });
    expect(blockedRes).toEqual({ allowed: false, retryAfterSec: 45, scope: 'global' });
    expect(HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE * 2).toBeLessThanOrEqual(30);
  });

  it('um único IP não esgota o teto global para outros IPs (limite por IP bloqueia antes do bucket global)', async () => {
    // Usa contador em memória (DB = null) para testar buckets distintos por IP e global.
    consumeDbRateLimitMock.mockResolvedValue(null);
    const nowMs = new Date('2026-12-23T12:00:10.000Z').getTime();

    // IP A consome exatamente o teto por IP (8 chamadas)
    for (let i = 0; i < HENRIK_PER_IP_RATE_LIMIT_PER_MINUTE; i++) {
      const res = await consumeHenrikGlobalQuota({ nowMs, clientIp: '10.0.0.1', category: 'profile' });
      expect(res).toEqual({ allowed: true });
    }

    // Próximas 20 tentativas do IP A são barradas no escopo 'ip' sem gastar o bucket global
    for (let i = 0; i < 20; i++) {
      const blocked = await consumeHenrikGlobalQuota({ nowMs, clientIp: '10.0.0.1', category: 'profile' });
      expect(blocked).toEqual({ allowed: false, retryAfterSec: 50, scope: 'ip' });
    }

    // IP B ainda consegue fazer chamadas de perfil dentro da margem restante do teto global
    const otherIpRes = await consumeHenrikGlobalQuota({ nowMs, clientIp: '10.0.0.2', category: 'profile' });
    expect(otherIpRes).toEqual({ allowed: true });
  });

  it('reserva parte do teto global para perfil/sync bloqueando detail/history após o limite secundário', async () => {
    consumeDbRateLimitMock.mockResolvedValue(null);
    const nowMs = new Date('2026-12-23T12:00:20.000Z').getTime();

    // Dois IPs diferentes fazem chamadas de detalhe até atingir HENRIK_GLOBAL_NON_PROFILE_LIMIT_PER_MINUTE (8)
    for (let i = 0; i < HENRIK_GLOBAL_NON_PROFILE_LIMIT_PER_MINUTE; i++) {
      const ip = i < 4 ? '10.1.0.1' : '10.1.0.2';
      const res = await runWithHenrikQuotaContext({ clientIp: ip, category: 'detail' }, () =>
        consumeHenrikGlobalQuota({ nowMs }),
      );
      expect(res).toEqual({ allowed: true });
    }

    // Nova chamada 'detail' ou 'history' é recusada pelo teto secundário
    const blockedDetail = await runWithHenrikQuotaContext({ clientIp: '10.1.0.3', category: 'detail' }, () =>
      consumeHenrikGlobalQuota({ nowMs }),
    );
    expect(blockedDetail).toEqual({ allowed: false, retryAfterSec: 40, scope: 'global' });

    // Mas uma chamada de 'profile' de outro IP ainda passa na reserva!
    const allowedProfile = await runWithHenrikQuotaContext({ clientIp: '10.1.0.3', category: 'profile' }, () =>
      consumeHenrikGlobalQuota({ nowMs }),
    );
    expect(allowedProfile).toEqual({ allowed: true });
  });

  it('recusa do teto na 2ª página de backfill retorna reachedEnd=false e não abre circuit breaker', async () => {
    findAccountByLookupMock.mockResolvedValue(makeAccountRow());
    const provider = new HenrikDevProvider();

    // 1ª subpágina (10 partidas) passa; 2ª subpágina é recusada pelo teto local
    let quotaCalls = 0;
    consumeDbRateLimitMock.mockImplementation(async () => {
      quotaCalls += 1;
      return quotaCalls === 1 ? 1 : HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE + 1;
    });

    const tenMatchesPayload = {
      status: 200,
      data: Array.from({ length: 10 }, (_, idx) => ({
        metadata: {
          match_id: `hist-m-${idx}`,
          map: { id: 'map-1', name: 'Ascent' },
          queue: { id: 'competitive', name: 'Competitive' },
          started_at: new Date(Date.UTC(2026, 11, 20, 12, idx)).toISOString(),
          game_length_in_ms: 1800000,
          season: { id: 's1', short: 'e9a3' },
        },
        teams: [
          { team_id: 'Red', won: true, rounds: { won: 13, lost: 7 } },
          { team_id: 'Blue', won: false, rounds: { won: 7, lost: 13 } },
        ],
        players: [
          {
            puuid: 'puuid-quota-1',
            name: 'QuotaPlayer',
            tag: 'BR1',
            team_id: 'Red',
            agent: { id: 'jett', name: 'Jett' },
            tier: { id: 18, name: 'Diamond 1' },
            stats: {
              score: 4000,
              kills: 18,
              deaths: 12,
              assists: 4,
              headshots: 10,
              bodyshots: 25,
              legshots: 5,
              damage: { dealt: 2600, received: 1900 },
            },
          },
        ],
      })),
    };

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(tenMatchesPayload), { status: 200 }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await backfillPlayerHistory({
      provider,
      region: 'br',
      name: 'QuotaPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      start: 20,
      limit: 40,
    });

    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.backfill.fetchedCount).toBe(10);
      expect(result.backfill.reachedEnd).toBe(false);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(upsertDbProviderHealthMock).not.toHaveBeenCalled();
    expect((await getCircuitStatus('henrikdev')).isOpen).toBe(false);
  });

  it('recusa do teto na 2ª página de sync grava status partial, não grava snapshot e não abre circuit breaker', async () => {
    const provider = {
      name: 'henrikdev' as const,
      getAccountByRiotId: vi.fn(),
      getAccountByPuuid: vi.fn(),
      getCurrentMmr: vi.fn().mockResolvedValue({
        currentTierId: 18,
        currentTierName: 'Diamond 1',
        currentRr: 60,
        currentElo: 1860,
        lastRrChange: 18,
        peakTierId: 19,
        peakTierName: 'Diamond 2',
        peakSeasonShort: 'e9a3',
      }),
      getMmrHistory: vi.fn().mockResolvedValue([]),
      getRecentMatches: vi.fn().mockImplementation(async (input: { onPartialPageError?: (err: unknown) => void }) => {
        input.onPartialPageError?.(
          new ProviderError('LOCAL_QUOTA_EXCEEDED', 'Cota global temporária da HenrikDev API atingida.', {
            statusCode: 429,
            retryAfterSec: 30,
          }),
        );
        return [];
      }),
    };

    const syncRes = await syncPlayerAccount({
      provider,
      region: 'br',
      platform: 'pc',
      name: 'QuotaPlayer',
      tag: 'BR1',
      knownAccount: {
        puuid: 'puuid-quota-1',
        region: 'br',
        platform: 'pc',
        gameName: 'QuotaPlayer',
        tagLine: 'BR1',
        accountLevel: 120,
        cardSmallUrl: null,
        cardWideUrl: null,
      },
      timezone: 'America/Sao_Paulo',
      isManualSync: false,
    });

    expect(syncRes.status).toBe('synced');
    expect(syncRes.isPartial).toBe(true);
    expect(upsertAccountMock).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'partial' }),
    );
    expect(upsertDailySnapshotMock).not.toHaveBeenCalled();
    expect(upsertDbProviderHealthMock).not.toHaveBeenCalled();
    expect((await getCircuitStatus('henrikdev')).isOpen).toBe(false);
  });

  it('bloqueia fetch real na HenrikDev ao estourar teto global e lança LOCAL_QUOTA_EXCEEDED com retryAfterSec', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    consumeDbRateLimitMock.mockResolvedValue(HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE + 1);

    await expect(henrikFetchJson('/valorant/v1/account/Foo/BR1')).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof ProviderError &&
        err.code === 'LOCAL_QUOTA_EXCEEDED' &&
        err.statusCode === 429 &&
        typeof err.retryAfterSec === 'number' &&
        err.retryAfterSec >= 1 &&
        err.retryAfterSec <= 60
      );
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('segue sem bloquear quando consumeDbRateLimit falha com erro de banco', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: 200, data: { ok: true } }), { status: 200 }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    consumeDbRateLimitMock.mockRejectedValue(new Error('postgres connection refused'));

    const res = await henrikFetchJson('/valorant/v1/account/FailOpen/BR1');
    expect(res).toEqual({ status: 200, data: { ok: true } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('cold miss sem cache retorna 429 com retryAfterSec e NÃO abre o circuit breaker', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    consumeDbRateLimitMock.mockResolvedValue(HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE + 5);

    await expect(
      getPlayerDashboard({
        region: 'br',
        name: 'NoCacheUser',
        tag: 'BR1',
        timezone: 'America/Sao_Paulo',
        queue: 'competitive',
        limit: 20,
      }),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      statusCode: 429,
      retryAfterSec: expect.any(Number),
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(upsertDbProviderHealthMock).not.toHaveBeenCalled();
    const circuit = await getCircuitStatus('henrikdev');
    expect(circuit.isOpen).toBe(false);
  });

  it('sync manual com conta no banco serve cache-fallback ao estourar teto global e NÃO abre o circuit breaker', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    consumeDbRateLimitMock.mockResolvedValue(HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE + 2);
    findAccountByLookupMock.mockResolvedValue(makeAccountRow());

    const result = await forceSyncPlayerDashboard({
      region: 'br',
      name: 'QuotaPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      limit: 20,
    });

    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.dto.meta.dataSource).toBe('cache-fallback');
      expect(result.dto.meta.syncStatus).toBe('stale');
      expect(result.dto.account.gameName).toBe('QuotaPlayer');
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(upsertDbProviderHealthMock).not.toHaveBeenCalled();
    const circuit = await getCircuitStatus('henrikdev');
    expect(circuit.isOpen).toBe(false);
  });

  it('MCP weekly report serve dados salvos (stale) ao estourar teto global e NÃO abre o circuit breaker', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    consumeDbRateLimitMock.mockResolvedValue(HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE + 3);
    findAccountByLookupMock.mockResolvedValue(
      makeAccountRow({
        puuid: 'puuid-quota-mcp',
        gameName: 'McpQuota',
        normalizedName: 'mcpquota',
      }),
    );

    const report = await getPlayerWeeklyReport({
      region: 'br',
      name: 'McpQuota',
      tag: 'BR1',
      now: new Date('2026-12-23T12:00:00.000Z'),
    });

    expect(report.stale).toBe(true);
    expect(report.staleReason).toContain('temporariamente limitada');
    expect(report.account.name).toBe('McpQuota');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(upsertDbProviderHealthMock).not.toHaveBeenCalled();
    const circuit = await getCircuitStatus('henrikdev');
    expect(circuit.isOpen).toBe(false);
  });
});
