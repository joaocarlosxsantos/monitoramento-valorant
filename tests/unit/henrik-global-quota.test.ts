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
import { getCircuitStatus } from '@/services/circuit-breaker.service';
import {
  forceSyncPlayerDashboard,
  getPlayerDashboard,
  getPlayerWeeklyReport,
} from '@/services/player-dashboard.service';
import {
  consumeHenrikGlobalQuota,
  HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE,
  resetHenrikGlobalQuotaForTests,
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
    expect(blockedRes).toEqual({ allowed: false, retryAfterSec: 45 });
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
