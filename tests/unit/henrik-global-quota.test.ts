import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountRow } from '@/db/schema';
import { ProviderError } from '@/providers/types';

const consumeDbRateLimitMock = vi.fn();
const consumeDbHenrikQuotaMock = vi.fn();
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
  consumeDbHenrikQuota: (...args: unknown[]) => consumeDbHenrikQuotaMock(...args),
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
  HENRIK_PER_IP_NON_PROFILE_LIMIT_PER_MINUTE,
  HENRIK_PER_IP_RATE_LIMIT_PER_MINUTE,
  HENRIK_QUOTA_SUB_WINDOW_SECONDS,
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
    consumeDbHenrikQuotaMock.mockResolvedValue({ allowed: true });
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

  it('executa checagem de cota por IP + global numa única chamada ao banco (1 round-trip) com janela deslizante', async () => {
    const nowMs = new Date('2026-12-23T12:00:15.000Z').getTime();
    const expectedSubEpoch = Math.floor(nowMs / (HENRIK_QUOTA_SUB_WINDOW_SECONDS * 1000));

    consumeDbHenrikQuotaMock.mockResolvedValueOnce({ allowed: true });
    const allowedRes = await consumeHenrikGlobalQuota({
      nowMs,
      clientIp: '10.0.0.1',
      category: 'profile',
    });
    expect(allowedRes).toEqual({ allowed: true });
    expect(consumeDbHenrikQuotaMock).toHaveBeenCalledTimes(1);
    const callArg = consumeDbHenrikQuotaMock.mock.calls[0]?.[0] as {
      globalCurrentKey: string;
      globalActiveKeys: string[];
      globalMax: number;
      ipCurrentKey: string | null;
      ipActiveKeys: string[];
      perIpMax: number;
    };
    expect(callArg.globalCurrentKey).toBe(`rl:henrikdev:global:sw:${expectedSubEpoch}`);
    expect(callArg.globalActiveKeys).toHaveLength(7);
    expect(callArg.globalMax).toBe(HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE);
    expect(callArg.ipCurrentKey).toContain(`:sw:${expectedSubEpoch}`);
    expect(callArg.ipActiveKeys).toHaveLength(7);
    expect(callArg.perIpMax).toBe(HENRIK_PER_IP_RATE_LIMIT_PER_MINUTE);
    expect(HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE).toBeLessThanOrEqual(30);

    consumeDbHenrikQuotaMock.mockResolvedValueOnce({
      allowed: false,
      scope: 'global',
      retryAfterSec: 45,
    });
    const blockedRes = await consumeHenrikGlobalQuota({ nowMs });
    expect(blockedRes).toEqual({ allowed: false, retryAfterSec: 45, scope: 'global' });
  });

  it('chamada recusada não incrementa nenhum contador: 10 recusas de detail preservam toda a reserva de profile e não bloqueiam o próprio IP', async () => {
    consumeDbHenrikQuotaMock.mockResolvedValue(null);
    const nowMs = new Date('2026-12-23T12:00:20.000Z').getTime();

    // Dois IPs consomem o teto secundário global de detail (16 chamadas: 8 cada)
    for (let i = 0; i < HENRIK_GLOBAL_NON_PROFILE_LIMIT_PER_MINUTE; i++) {
      const ip = i < 8 ? '10.1.0.1' : '10.1.0.2';
      const res = await runWithHenrikQuotaContext({ clientIp: ip, category: 'detail' }, () =>
        consumeHenrikGlobalQuota({ nowMs }),
      );
      expect(res).toEqual({ allowed: true });
    }

    // IP C dispara 10 chamadas de 'detail' recusadas (6+ recusas) -> não devem incrementar nem global nem o bucket do IP C
    for (let i = 0; i < 10; i++) {
      const blockedDetail = await runWithHenrikQuotaContext(
        { clientIp: '10.1.0.3', category: 'detail' },
        () => consumeHenrikGlobalQuota({ nowMs }),
      );
      expect(blockedDetail).toMatchObject({ allowed: false, scope: 'global' });
    }

    // Toda a reserva de profile (26 - 16 = 10 slots) segue intacta, inclusive para o próprio IP C!
    const reservedSlots =
      HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE - HENRIK_GLOBAL_NON_PROFILE_LIMIT_PER_MINUTE;
    expect(reservedSlots).toBe(10);
    for (let i = 0; i < reservedSlots; i++) {
      const ip = i < 6 ? '10.1.0.3' : '10.1.0.4';
      const allowedProfile = await runWithHenrikQuotaContext(
        { clientIp: ip, category: 'profile' },
        () => consumeHenrikGlobalQuota({ nowMs }),
      );
      expect(allowedProfile).toEqual({ allowed: true });
    }

    // Apenas a chamada seguinte (27ª) é recusada no escopo global
    const overGlobal = await runWithHenrikQuotaContext(
      { clientIp: '10.1.0.4', category: 'profile' },
      () => consumeHenrikGlobalQuota({ nowMs }),
    );
    expect(overGlobal).toMatchObject({ allowed: false, scope: 'global' });
  });

  it('uso legítimo de 1 usuário passa sem bloqueio: 2 cold misses (12), MCP com lacuna (9), e 1 sync + 4 detalhes (9)', async () => {
    consumeDbHenrikQuotaMock.mockResolvedValue(null);
    const baseMs = new Date('2026-12-23T12:00:05.000Z').getTime();

    // Cenário 1: 2 cold misses no mesmo minuto (12 chamadas de profile)
    for (let i = 0; i < 12; i++) {
      const res = await consumeHenrikGlobalQuota({
        nowMs: baseMs + i * 100,
        clientIp: '10.2.0.1',
        category: 'profile',
      });
      expect(res).toEqual({ allowed: true });
    }

    resetHenrikGlobalQuotaForTests();

    // Cenário 2: relatório semanal do MCP com lacuna (5 sync + 4 gap backfill = 9 chamadas)
    for (let i = 0; i < 9; i++) {
      const res = await consumeHenrikGlobalQuota({
        nowMs: baseMs + i * 100,
        clientIp: '10.2.0.2',
        category: 'profile',
      });
      expect(res).toEqual({ allowed: true });
    }

    resetHenrikGlobalQuotaForTests();

    // Cenário 3: 1 sync (5 chamadas profile) ou 1 cold miss (6 chamadas profile) + 4 detalhes (4 detail) = 9-10 chamadas
    for (let i = 0; i < 6; i++) {
      const res = await consumeHenrikGlobalQuota({
        nowMs: baseMs + i * 100,
        clientIp: '10.2.0.3',
        category: 'profile',
      });
      expect(res).toEqual({ allowed: true });
    }
    for (let i = 0; i < 4; i++) {
      const res = await consumeHenrikGlobalQuota({
        nowMs: baseMs + 600 + i * 100,
        clientIp: '10.2.0.3',
        category: 'detail',
      });
      expect(res).toEqual({ allowed: true });
    }
    expect(HENRIK_PER_IP_NON_PROFILE_LIMIT_PER_MINUTE).toBe(10);
  });

  it('um único IP não esgota o teto global para outros IPs e a janela deslizante nunca ultrapassa 30 chamadas em 60s quaisquer', async () => {
    consumeDbHenrikQuotaMock.mockResolvedValue(null);
    // Borda crítica: :59s do minuto
    const at59s = new Date('2026-12-23T12:00:59.000Z').getTime();

    // IP A consome exatamente o teto por IP (15 chamadas)
    for (let i = 0; i < HENRIK_PER_IP_RATE_LIMIT_PER_MINUTE; i++) {
      const res = await consumeHenrikGlobalQuota({
        nowMs: at59s,
        clientIp: '10.0.0.1',
        category: 'profile',
      });
      expect(res).toEqual({ allowed: true });
    }

    // Próximas 10 tentativas do IP A são barradas no escopo 'ip' sem gastar o bucket global
    for (let i = 0; i < 10; i++) {
      const blocked = await consumeHenrikGlobalQuota({
        nowMs: at59s,
        clientIp: '10.0.0.1',
        category: 'profile',
      });
      expect(blocked).toMatchObject({ allowed: false, scope: 'ip' });
    }

    // IP B ainda consegue fazer 11 chamadas logo na virada do minuto (:01s)
    const remainingGlobal = HENRIK_GLOBAL_RATE_LIMIT_PER_MINUTE - HENRIK_PER_IP_RATE_LIMIT_PER_MINUTE;
    const atNextMinute01s = new Date('2026-12-23T12:01:01.000Z').getTime();
    for (let i = 0; i < remainingGlobal; i++) {
      const res = await consumeHenrikGlobalQuota({
        nowMs: atNextMinute01s,
        clientIp: '10.0.0.2',
        category: 'profile',
      });
      expect(res).toEqual({ allowed: true });
    }

    // Total real nos últimos 60s já chegou a 26 (14 + 12 <= 30); IP C é barrado mesmo após virada do minuto!
    const blockedAcrossBoundary = await consumeHenrikGlobalQuota({
      nowMs: atNextMinute01s + 5_000,
      clientIp: '10.0.0.3',
      category: 'profile',
    });
    expect(blockedAcrossBoundary).toMatchObject({ allowed: false, scope: 'global' });

    // Após 60s+ (quando o sub-bucket de :59s expira em 12:02:00), novas chamadas voltam a passar
    const afterSlidingWindow = new Date('2026-12-23T12:02:00.000Z').getTime();
    const recovered = await consumeHenrikGlobalQuota({
      nowMs: afterSlidingWindow,
      clientIp: '10.0.0.3',
      category: 'profile',
    });
    expect(recovered).toEqual({ allowed: true });
  });

  it('recusa do teto na 2ª página de backfill retorna reachedEnd=false e não abre circuit breaker', async () => {
    findAccountByLookupMock.mockResolvedValue(makeAccountRow());
    const provider = new HenrikDevProvider();

    // 1ª subpágina (10 partidas) passa; 2ª subpágina é recusada pelo teto local
    let quotaCalls = 0;
    consumeDbHenrikQuotaMock.mockImplementation(async () => {
      quotaCalls += 1;
      return quotaCalls === 1
        ? { allowed: true }
        : { allowed: false, scope: 'global', retryAfterSec: 30 };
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

  it('recusa do teto na 2ª página de sync grava status partial, pula stored-mmr, não grava snapshot e não abre circuit breaker', async () => {
    const getStoredMmrHistoryMock = vi.fn().mockResolvedValue([]);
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
      getStoredMmrHistory: getStoredMmrHistoryMock,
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
    expect(getStoredMmrHistoryMock).not.toHaveBeenCalled();
    expect(upsertAccountMock).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'partial' }),
    );
    expect(upsertDailySnapshotMock).not.toHaveBeenCalled();
    expect(upsertDbProviderHealthMock).not.toHaveBeenCalled();
    expect((await getCircuitStatus('henrikdev')).isOpen).toBe(false);
  });

  it('cold miss sem partidas por recusa de cota nunca grava conta no banco nem retorna fresh', async () => {
    const getStoredMmrHistoryMock = vi.fn().mockResolvedValue([]);
    const provider = {
      name: 'henrikdev' as const,
      getAccountByRiotId: vi.fn().mockResolvedValue({
        puuid: 'puuid-cold-empty',
        region: 'br' as const,
        platform: 'pc' as const,
        gameName: 'ColdEmpty',
        tagLine: 'BR1',
        accountLevel: 50,
        cardSmallUrl: null,
        cardWideUrl: null,
      }),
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
      getMmrHistory: vi.fn().mockRejectedValue(
        new ProviderError('LOCAL_QUOTA_EXCEEDED', 'Cota atingida.', {
          statusCode: 429,
          retryAfterSec: 25,
        }),
      ),
      getStoredMmrHistory: getStoredMmrHistoryMock,
      getRecentMatches: vi.fn().mockRejectedValue(
        new ProviderError('LOCAL_QUOTA_EXCEEDED', 'Cota atingida.', {
          statusCode: 429,
          retryAfterSec: 25,
        }),
      ),
    };

    await expect(
      syncPlayerAccount({
        provider,
        region: 'br',
        platform: 'pc',
        name: 'ColdEmpty',
        tag: 'BR1',
        timezone: 'America/Sao_Paulo',
        isManualSync: false,
      }),
    ).rejects.toMatchObject({
      code: 'LOCAL_QUOTA_EXCEEDED',
      statusCode: 429,
      retryAfterSec: 25,
    });

    expect(upsertAccountMock).not.toHaveBeenCalled();
    expect(getStoredMmrHistoryMock).not.toHaveBeenCalled();
    expect((await getCircuitStatus('henrikdev')).isOpen).toBe(false);
  });

  it('dashboard web trata lastSyncStatus === partial como dado incompleto (syncStatus stale + aviso em pt-BR)', async () => {
    findAccountByLookupMock.mockResolvedValue(
      makeAccountRow({
        lastSyncedAt: new Date(Date.now() - 10_000),
        lastSyncStatus: 'partial',
      }),
    );

    const { dto, revalidate } = await getPlayerDashboard({
      region: 'br',
      name: 'QuotaPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
      allowRevalidate: true,
    });

    expect(dto.meta.syncStatus).toBe('stale');
    expect(dto.meta.staleReason).toContain('Sincronização parcial');
    expect(dto.meta.staleReason).toContain('incompletos');
    expect(revalidate).toBeDefined();
  });

  it('forceSyncPlayerDashboard marca syncStatus stale com aviso pt-BR quando o sync é parcial por recusa de cota', async () => {
    findAccountByLookupMock.mockResolvedValue(
      makeAccountRow({
        puuid: 'puuid-force-partial',
        gameName: 'ForcePartial',
        normalizedName: 'forcepartial',
      }),
    );
    // 1=mmr, 2=mmr-history, 3=matches p1 passam; 4=matches p2 toma recusa de cota -> sync parcial e pula stored-mmr
    let quotaCalls = 0;
    consumeDbHenrikQuotaMock.mockImplementation(async () => {
      quotaCalls += 1;
      return quotaCalls <= 3
        ? { allowed: true }
        : { allowed: false, scope: 'global', retryAfterSec: 25 };
    });

    const tenMatchesPayload = {
      status: 200,
      data: Array.from({ length: 10 }, (_, idx) => ({
        metadata: {
          match_id: `force-p-${idx}`,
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
            puuid: 'puuid-force-partial',
            name: 'ForcePartial',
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

    const fetchMock = vi.fn().mockImplementation(async (inputUrl: unknown) => {
      const url = String(inputUrl);
      if (url.includes('/v3/by-puuid/mmr/')) {
        return new Response(
          JSON.stringify({
            status: 200,
            data: {
              current: {
                tier: { id: 18, name: 'Diamond 1' },
                rr: 60,
                last_change: 18,
                elo: 1860,
              },
              peak: {
                tier: { id: 19, name: 'Diamond 2' },
                season: { short: 'e9a3' },
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/v2/by-puuid/mmr-history/')) {
        return new Response(JSON.stringify({ status: 200, data: { history: [] } }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify(tenMatchesPayload), { status: 200 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await forceSyncPlayerDashboard({
      region: 'br',
      name: 'ForcePartial',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      limit: 20,
    });

    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.dto.meta.syncStatus).toBe('stale');
      expect(result.dto.meta.staleReason).toContain('Sincronização parcial');
    }
    // stored-mmr não deve ter sido chamado após recusa de cota na 2ª subpágina
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('stored-mmr-history'))).toBe(false);
    expect(quotaCalls).toBe(4);
  });

  it('bloqueia fetch real na HenrikDev ao estourar teto global e lança LOCAL_QUOTA_EXCEEDED com retryAfterSec', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    consumeDbHenrikQuotaMock.mockResolvedValue({
      allowed: false,
      scope: 'global',
      retryAfterSec: 35,
    });

    await expect(henrikFetchJson('/valorant/v1/account/Foo/BR1')).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof ProviderError &&
        err.code === 'LOCAL_QUOTA_EXCEEDED' &&
        err.statusCode === 429 &&
        typeof err.retryAfterSec === 'number' &&
        err.retryAfterSec >= 1 &&
        err.retryAfterSec <= 70
      );
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('erro do banco no contador cai para o contador em memória e continua aplicando o limite', async () => {
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ status: 200, data: { ok: true } }), { status: 200 }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    consumeDbHenrikQuotaMock.mockRejectedValue(new Error('postgres connection refused'));

    // Primeiras chamadas funcionam via fallback em memória até atingir o teto por IP
    for (let i = 0; i < HENRIK_PER_IP_RATE_LIMIT_PER_MINUTE; i++) {
      const res = await runWithHenrikQuotaContext(
        { clientIp: '10.9.9.9', category: 'profile' },
        () => henrikFetchJson('/valorant/v1/account/FallbackMem/BR1'),
      );
      expect(res).toEqual({ status: 200, data: { ok: true } });
    }
    expect(fetchMock).toHaveBeenCalledTimes(HENRIK_PER_IP_RATE_LIMIT_PER_MINUTE);

    // Próxima chamada do mesmo IP é barrada pelo fallback em memória (não faz fail-open infinito)
    await expect(
      runWithHenrikQuotaContext({ clientIp: '10.9.9.9', category: 'profile' }, () =>
        henrikFetchJson('/valorant/v1/account/FallbackMem/BR1'),
      ),
    ).rejects.toMatchObject({
      code: 'LOCAL_QUOTA_EXCEEDED',
      statusCode: 429,
    });
    expect(fetchMock).toHaveBeenCalledTimes(HENRIK_PER_IP_RATE_LIMIT_PER_MINUTE);
  });

  it('cold miss sem cache retorna 429 com retryAfterSec e NÃO abre o circuit breaker', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    consumeDbHenrikQuotaMock.mockResolvedValue({
      allowed: false,
      scope: 'global',
      retryAfterSec: 40,
    });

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
    consumeDbHenrikQuotaMock.mockResolvedValue({
      allowed: false,
      scope: 'global',
      retryAfterSec: 40,
    });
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
    consumeDbHenrikQuotaMock.mockResolvedValue({
      allowed: false,
      scope: 'global',
      retryAfterSec: 40,
    });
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
