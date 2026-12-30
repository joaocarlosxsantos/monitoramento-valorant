import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/app/api/mcp/route';
import '@/providers/mock/provider';
import '@/server/mcp/server';
import type { AccountRow } from '@/db/schema';
import type { AccountProfile, MatchPlayerRecord, MmrEvent, MmrSnapshot } from '@/domain/types';
import { ProviderError, type ValorantDataProvider } from '@/providers/types';
import { resetCircuitBreakerForTests } from '@/services/circuit-breaker.service';
import { clearMatchDetailCacheForTests } from '@/services/match-detail.service';
import { resetDashboardCachesForTests } from '@/services/player-dashboard.service';
import { resetBackfillStateForTests } from '@/services/player-history.service';
import { resetSyncStateForTests } from '@/services/player-sync.service';
import { resetRateLimitBucketsForTests } from '@/services/rate-limit.service';

const mockOverrides = vi.hoisted(() => new Map<string, Record<string, unknown>>());

function overrideMock(modulePath: string, factory: () => Record<string, unknown>): void {
  mockOverrides.set(modulePath, factory());
}

function createDelegatingMock(
  modulePath: string,
  actual: Record<string, unknown>,
  exportNames: string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of exportNames) {
    out[name] = (...args: unknown[]) => {
      const ov = mockOverrides.get(modulePath);
      if (ov && name in ov && typeof ov[name] === 'function') {
        return (ov[name] as (...a: unknown[]) => unknown)(...args);
      }
      if (typeof actual[name] === 'function') {
        return (actual[name] as (...a: unknown[]) => unknown)(...args);
      }
      return undefined;
    };
  }
  return out;
}

vi.mock('@/providers/factory', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return createDelegatingMock('@/providers/factory', actual, ['selectValorantProvider']);
});

vi.mock('@/db/repositories/accounts.repo', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return createDelegatingMock('@/db/repositories/accounts.repo', actual, [
    'findAccountByLookup',
    'upsertAccount',
    'touchAccountManualSyncAt',
  ]);
});

vi.mock('@/db/repositories/matches.repo', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return createDelegatingMock('@/db/repositories/matches.repo', actual, [
    'getRecentMatchPlayerStats',
    'getMatchPlayerStatsSince',
    'getCompetitiveMatchesWithPartyData',
    'getCompetitiveMatchesForAnalytics',
    'getOldestCompetitiveMatchPlayedAt',
    'getLatestCompetitiveMatch',
    'upsertMatchesAndStats',
    'findMatchById',
  ]);
});

vi.mock('@/db/repositories/mmr.repo', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return createDelegatingMock('@/db/repositories/mmr.repo', actual, [
    'getRecentMmrEvents',
    'getMmrEventsSince',
    'getMmrEventsByMatchIds',
    'upsertMmrEvents',
  ]);
});

vi.mock('@/db/repositories/locks.repo', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return createDelegatingMock('@/db/repositories/locks.repo', actual, [
    'acquireDbSyncLock',
    'releaseDbSyncLock',
    'consumeDbRateLimit',
    'consumeDbHenrikQuota',
    'getDbProviderHealth',
    'upsertDbProviderHealth',
  ]);
});

vi.mock('@/db/repositories/snapshots.repo', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return createDelegatingMock('@/db/repositories/snapshots.repo', actual, [
    'upsertDailySnapshot',
  ]);
});

function resetMcpTestState(): void {
  mockOverrides.clear();
  clearMatchDetailCacheForTests();
  resetDashboardCachesForTests();
  resetSyncStateForTests();
  resetBackfillStateForTests();
  resetCircuitBreakerForTests();
  resetRateLimitBucketsForTests();
}

function makeDbAccountRow(overrides: Partial<AccountRow> = {}): AccountRow {
  return {
    puuid: 'puuid-astra-1',
    region: 'br',
    platform: 'pc',
    gameName: 'AstraPlayer',
    tagLine: 'BR1',
    normalizedName: 'astraplayer',
    normalizedTag: 'br1',
    accountLevel: 90,
    cardSmallUrl: null,
    cardWideUrl: null,
    currentTierId: 16,
    currentTierName: 'Platinum 2',
    currentRr: 42,
    currentElo: 1542,
    lastRrChange: 16,
    peakTierId: 18,
    peakTierName: 'Diamond 1',
    peakSeasonShort: 'e9a3',
    lastSyncedAt: new Date('2026-12-22T22:00:00.000Z'), // stale at 2026-12-23T10:00:00Z
    lastManualSyncAt: null,
    lastSyncStatus: 'ok',
    lastSyncError: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-22T22:00:00.000Z'),
    ...overrides,
  };
}

function makeAccountProfile(): AccountProfile {
  return {
    puuid: 'puuid-astra-1',
    region: 'br',
    platform: 'pc',
    gameName: 'AstraPlayer',
    tagLine: 'BR1',
    accountLevel: 90,
    cardSmallUrl: null,
    cardWideUrl: null,
  };
}

function makeMmrSnapshot(overrides: Partial<MmrSnapshot> = {}): MmrSnapshot {
  return {
    currentTierId: 16,
    currentTierName: 'Platinum 2',
    currentRr: 60,
    currentElo: 1560,
    lastRrChange: 18,
    peakTierId: 18,
    peakTierName: 'Diamond 1',
    peakSeasonShort: 'e9a3',
    ...overrides,
  };
}

function makeStoredMatch(matchId: string, startedAt: string): MatchPlayerRecord {
  return {
    matchId,
    puuid: 'puuid-astra-1',
    region: 'br',
    platform: 'pc',
    queueId: 'competitive',
    queueName: 'Competitive',
    seasonId: 'act-3',
    mapId: 'map-1',
    mapName: 'Bind',
    startedAt,
    durationMs: 2_000_000,
    roundsPlayed: 20,
    teamRedRounds: 7,
    teamBlueRounds: 13,
    winningTeam: 'Blue',
    team: 'Blue',
    won: true,
    isDraw: false,
    isRemake: false,
    agentId: 'agent-astra',
    agentName: 'Astra',
    agentIconUrl: null,
    tierIdAtMatch: 16,
    kills: 18,
    deaths: 12,
    assists: 7,
    score: 4600,
    headshots: 20,
    bodyshots: 55,
    legshots: 5,
    damageDealt: 2900,
    damageReceived: 2100,
    roundsWon: 13,
    roundsLost: 7,
    partyMembers: null,
    roundStats: null,
  };
}

function makeStoredEvent(matchId: string, playedAt: string, eloAfter: number, rrDelta: number): MmrEvent {
  return {
    matchId,
    playedAt,
    seasonId: 'act-3',
    seasonShort: 'e9a3',
    mapId: 'map-1',
    mapName: 'Bind',
    tierId: 16,
    tierName: 'Platinum 2',
    rrAfter: eloAfter % 100,
    eloAfter,
    rrDelta,
    refundedRr: 0,
  };
}

type RpcBody = {
  id: unknown;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
};

describe('MCP protocol & route handler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T10:00:00.000Z')); // 07:00 America/Sao_Paulo
    resetMcpTestState();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetMcpTestState();
  });

  it('responde initialize, notifications/*, ping, tools/list e erros JSON-RPC corretamente', async () => {
    const {
      MCP_CAPABILITIES,
      MCP_PROTOCOL_VERSION,
      MCP_SERVER_INFO,
      handleMcpJsonRpcRequest,
    } = await import('@/server/mcp/server');

    const init = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
    });
    expect(init.kind).toBe('response');
    if (init.kind === 'response') {
      const body = init.body as RpcBody;
      expect(body.result).toMatchObject({
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: MCP_CAPABILITIES,
        serverInfo: MCP_SERVER_INFO,
      });
    }

    const notif = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    expect(notif).toEqual({ kind: 'notification' });

    const ping = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'ping',
    });
    expect(ping.kind).toBe('response');
    if (ping.kind === 'response') {
      expect((ping.body as RpcBody).result).toEqual({});
    }

    const list = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/list',
    });
    expect(list.kind).toBe('response');
    if (list.kind === 'response') {
      const tools = (list.body as RpcBody).result?.tools as Array<{
        name: string;
        inputSchema: { properties?: Record<string, unknown>; required?: string[] };
        annotations: Record<string, unknown>;
      }>;
      expect(tools.map((t) => t.name)).toEqual([
        'valorant_weekly_report',
        'valorant_player_overview',
        'valorant_player_analytics',
        'valorant_player_insights',
        'valorant_match_history',
        'valorant_match_detail',
      ]);
      expect(tools[0]?.inputSchema.required).toEqual(['region', 'name', 'tag']);
      for (const t of tools) {
        expect(t.annotations).toEqual({
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        });
        expect(t.inputSchema.properties).toBeTruthy();
      }
    }

    const unknownMethod = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 4,
      method: 'resources/list',
    });
    expect(unknownMethod.kind).toBe('response');
    if (unknownMethod.kind === 'response') {
      expect((unknownMethod.body as RpcBody).error?.code).toBe(-32601);
    }

    const unknownTool = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'nao_existe', arguments: {} },
    });
    expect(unknownTool.kind).toBe('response');
    if (unknownTool.kind === 'response') {
      expect((unknownTool.body as RpcBody).error?.code).toBe(-32602);
    }

    const batchRejected = await handleMcpJsonRpcRequest([
      { jsonrpc: '2.0', id: 1, method: 'ping' },
    ]);
    expect(batchRejected.kind).toBe('response');
    if (batchRejected.kind === 'response') {
      expect((batchRejected.body as RpcBody).error?.code).toBe(-32600);
    }
  });

  it('rejeita argumentos inválidos com isError e mensagem clara', async () => {
    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');

    const badRegion = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'zz', name: 'AstraPlayer', tag: 'BR1' },
      },
    });
    expect(badRegion.kind).toBe('response');
    if (badRegion.kind === 'response') {
      const res = (badRegion.body as RpcBody).result as {
        isError: boolean;
        content: { text: string }[];
      };
      expect(res.isError).toBe(true);
      expect(res.content[0]?.text).toContain('region');
    }

    const badNameAndTag = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'a/b', tag: '!' },
      },
    });
    expect(badNameAndTag.kind).toBe('response');
    if (badNameAndTag.kind === 'response') {
      const res = (badNameAndTag.body as RpcBody).result as {
        isError: boolean;
        content: { text: string }[];
      };
      expect(res.isError).toBe(true);
      expect(res.content[0]?.text).toContain('name');
      expect(res.content[0]?.text).toContain('tag');
    }

    // Argumentos ausentes ou com tipo inválido devem responder em português (sem texto padrão do Zod em inglês)
    const missingArgs = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br' },
      },
    });
    expect(missingArgs.kind).toBe('response');
    if (missingArgs.kind === 'response') {
      const res = (missingArgs.body as RpcBody).result as {
        isError: boolean;
        content: { text: string }[];
      };
      expect(res.isError).toBe(true);
      expect(res.content[0]?.text).toContain('Campo obrigatório');
      expect(res.content[0]?.text).not.toContain('Invalid input');
      expect(res.content[0]?.text).not.toContain('received undefined');
    }

    const wrongTypeArgs = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 123, name: 'AstraPlayer', tag: 'BR1' },
      },
    });
    expect(wrongTypeArgs.kind).toBe('response');
    if (wrongTypeArgs.kind === 'response') {
      const res = (wrongTypeArgs.body as RpcBody).result as {
        isError: boolean;
        content: { text: string }[];
      };
      expect(res.isError).toBe(true);
      expect(res.content[0]?.text).toContain('texto válido');
      expect(res.content[0]?.text).not.toContain('Invalid input');
    }
  });

  it('aguarda sync quando dados salvos estão stale e devolve relatório atualizado', async () => {
    const storedAccount = makeDbAccountRow();
    const freshMmr = makeMmrSnapshot({ currentRr: 78, currentElo: 1578, lastRrChange: 18 });
    const freshMatch = makeStoredMatch('m-fresh', '2026-12-22T20:00:00.000Z');
    const freshEvent = makeStoredEvent('m-fresh', '2026-12-22T20:00:00.000Z', 1578, 18);

    const provider: ValorantDataProvider = {
      name: 'henrikdev',
      getAccountByRiotId: vi.fn().mockResolvedValue(makeAccountProfile()),
      getAccountByPuuid: vi.fn().mockResolvedValue(makeAccountProfile()),
      getCurrentMmr: vi.fn().mockResolvedValue(freshMmr),
      getMmrHistory: vi.fn().mockResolvedValue([freshEvent]),
      getRecentMatches: vi.fn().mockResolvedValue([freshMatch]),
      getStoredMmrHistory: vi.fn().mockResolvedValue([]),
    };

    overrideMock('@/providers/factory', () => ({ selectValorantProvider: () => provider }));
    overrideMock('@/db/repositories/accounts.repo', () => ({
      findAccountByLookup: vi.fn().mockResolvedValue(storedAccount),
      upsertAccount: vi.fn().mockResolvedValue(storedAccount),
      touchAccountManualSyncAt: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/matches.repo', () => ({
      getMatchPlayerStatsSince: vi.fn().mockResolvedValue([freshMatch]),
      getLatestCompetitiveMatch: vi.fn().mockResolvedValue(null),
      getOldestCompetitiveMatchPlayedAt: vi.fn().mockResolvedValue(new Date('2026-12-01T00:00:00.000Z')),
      upsertMatchesAndStats: vi.fn().mockResolvedValue(undefined),
      getRecentMatchPlayerStats: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesWithPartyData: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesForAnalytics: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/mmr.repo', () => ({
      getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
      getMmrEventsSince: vi.fn().mockResolvedValue([freshEvent]),
      upsertMmrEvents: vi.fn().mockResolvedValue(undefined),
      getRecentMmrEvents: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/locks.repo', () => ({
      acquireDbSyncLock: vi.fn().mockResolvedValue(true),
      releaseDbSyncLock: vi.fn().mockResolvedValue(undefined),
      consumeDbRateLimit: vi.fn().mockResolvedValue(null),
      getDbProviderHealth: vi.fn().mockResolvedValue(null),
      upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/snapshots.repo', () => ({
      upsertDailySnapshot: vi.fn().mockResolvedValue(undefined),
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');
    const res = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'BR', name: 'AstraPlayer', tag: 'BR1' },
      },
    });

    expect(provider.getCurrentMmr).toHaveBeenCalledTimes(1);
    expect(provider.getAccountByRiotId).not.toHaveBeenCalled(); // knownAccount reutilizado
    expect(res.kind).toBe('response');
    if (res.kind === 'response') {
      const toolResult = (res.body as RpcBody).result as {
        isError: boolean;
        content: { type: string; text: string }[];
        structuredContent: Record<string, unknown>;
      };
      expect(toolResult.isError).toBe(false);
      expect(JSON.parse(toolResult.content[0]!.text)).toEqual(toolResult.structuredContent);
      expect(toolResult.structuredContent.stale).toBe(false);
      expect(toolResult.structuredContent.staleReason).toBeNull();
      expect(toolResult.structuredContent.lastSyncedAt).toBe('2026-12-23T10:00:00.000Z');
      expect((toolResult.structuredContent.rank as { currentRr: number }).currentRr).toBe(78);
      expect(toolResult.structuredContent.drivers).toBeDefined();
      expect(
        (toolResult.structuredContent.drivers as { matchesCount: number }).matchesCount,
      ).toBe(1);
    }
  });

  it('quando sync falha com dados gravados, devolve stale: true com lastSyncedAt e motivo curto sem erro da ferramenta', async () => {
    const storedSyncedAt = new Date('2026-12-22T20:00:00.000Z');
    const storedAccount = makeDbAccountRow({ lastSyncedAt: storedSyncedAt });
    const storedMatch = makeStoredMatch('m-stored', '2026-12-22T18:00:00.000Z');
    const storedEvent = makeStoredEvent('m-stored', '2026-12-22T18:00:00.000Z', 1542, 16);

    const provider: ValorantDataProvider = {
      name: 'henrikdev',
      getAccountByRiotId: vi.fn().mockRejectedValue(
        new ProviderError('RATE_LIMITED', 'HenrikDev 429 upstream detail secret=abc', {
          statusCode: 429,
          retryAfterSec: 60,
        }),
      ),
      getAccountByPuuid: vi.fn(),
      getCurrentMmr: vi.fn().mockRejectedValue(
        new ProviderError('RATE_LIMITED', 'HenrikDev 429 upstream detail secret=abc', {
          statusCode: 429,
          retryAfterSec: 60,
        }),
      ),
      getMmrHistory: vi.fn().mockRejectedValue(
        new ProviderError('RATE_LIMITED', 'HenrikDev 429', { statusCode: 429 }),
      ),
      getRecentMatches: vi.fn().mockRejectedValue(
        new ProviderError('RATE_LIMITED', 'HenrikDev 429', { statusCode: 429 }),
      ),
    };

    const touchManualMock = vi.fn().mockResolvedValue(undefined);
    overrideMock('@/providers/factory', () => ({ selectValorantProvider: () => provider }));
    overrideMock('@/db/repositories/accounts.repo', () => ({
      findAccountByLookup: vi.fn().mockResolvedValue(storedAccount),
      upsertAccount: vi.fn().mockResolvedValue(storedAccount),
      touchAccountManualSyncAt: touchManualMock,
    }));
    overrideMock('@/db/repositories/matches.repo', () => ({
      getMatchPlayerStatsSince: vi.fn().mockResolvedValue([storedMatch]),
      getLatestCompetitiveMatch: vi.fn().mockResolvedValue(null),
      getOldestCompetitiveMatchPlayedAt: vi.fn().mockResolvedValue(new Date('2026-12-01T00:00:00.000Z')),
      upsertMatchesAndStats: vi.fn().mockResolvedValue(undefined),
      getRecentMatchPlayerStats: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesWithPartyData: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesForAnalytics: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/mmr.repo', () => ({
      getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
      getMmrEventsSince: vi.fn().mockResolvedValue([storedEvent]),
      upsertMmrEvents: vi.fn().mockResolvedValue(undefined),
      getRecentMmrEvents: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/locks.repo', () => ({
      acquireDbSyncLock: vi.fn().mockResolvedValue(true),
      releaseDbSyncLock: vi.fn().mockResolvedValue(undefined),
      consumeDbRateLimit: vi.fn().mockResolvedValue(null),
      getDbProviderHealth: vi.fn().mockResolvedValue(null),
      upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/snapshots.repo', () => ({
      upsertDailySnapshot: vi.fn().mockResolvedValue(undefined),
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');
    const first = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1' },
      },
    });

    expect(first.kind).toBe('response');
    if (first.kind === 'response') {
      const toolResult = (first.body as RpcBody).result as {
        isError: boolean;
        content: { text: string }[];
        structuredContent: Record<string, unknown>;
      };
      expect(toolResult.isError).toBe(false);
      expect(toolResult.structuredContent.stale).toBe(true);
      expect(toolResult.structuredContent.lastSyncedAt).toBe(storedSyncedAt.toISOString());
      expect(typeof toolResult.structuredContent.staleReason).toBe('string');
      expect(toolResult.content[0]?.text).not.toContain('secret=abc');
      expect((toolResult.structuredContent.matches as { totalCount: number }).totalCount).toBe(1);
    }

    // Segunda chamada imediata respeita cooldown próprio do MCP sem chamar upstream de novo
    // e não grava cooldown manual da conta que bloquearia o botão do site
    expect(touchManualMock).not.toHaveBeenCalled();
    const { getManualSyncCooldownRemaining } = await import('@/services/player-sync.service');
    expect(getManualSyncCooldownRemaining([storedAccount.puuid, 'astraplayer:br1'], null)).toBe(0);

    const callsBefore = vi.mocked(provider.getCurrentMmr).mock.calls.length;
    const second = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1' },
      },
    });
    expect(vi.mocked(provider.getCurrentMmr).mock.calls.length).toBe(callsBefore);
    expect(second.kind).toBe('response');
    if (second.kind === 'response') {
      const toolResult = (second.body as RpcBody).result as {
        isError: boolean;
        structuredContent: Record<string, unknown>;
      };
      expect(toolResult.isError).toBe(false);
      expect(toolResult.structuredContent.stale).toBe(true);
    }
  });

  it('sem dados gravados e sync falhando devolve isError curto sem vazar detalhes internos', async () => {
    const provider: ValorantDataProvider = {
      name: 'henrikdev',
      getAccountByRiotId: vi.fn().mockRejectedValue(
        new Error('postgresql://user:hunter2@internal.db/valpulse failed'),
      ),
      getAccountByPuuid: vi.fn(),
      getCurrentMmr: vi.fn(),
      getMmrHistory: vi.fn(),
      getRecentMatches: vi.fn(),
    };

    overrideMock('@/providers/factory', () => ({ selectValorantProvider: () => provider }));
    overrideMock('@/db/repositories/accounts.repo', () => ({
      findAccountByLookup: vi.fn().mockResolvedValue(null),
      upsertAccount: vi.fn(),
      touchAccountManualSyncAt: vi.fn(),
    }));
    overrideMock('@/db/repositories/locks.repo', () => ({
      acquireDbSyncLock: vi.fn().mockResolvedValue(true),
      releaseDbSyncLock: vi.fn().mockResolvedValue(undefined),
      consumeDbRateLimit: vi.fn().mockResolvedValue(null),
      getDbProviderHealth: vi.fn().mockResolvedValue(null),
      upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');
    const res = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'GhostPlayer', tag: 'NA1' },
      },
    });

    expect(res.kind).toBe('response');
    if (res.kind === 'response') {
      const toolResult = (res.body as RpcBody).result as {
        isError: boolean;
        content: { text: string }[];
      };
      expect(toolResult.isError).toBe(true);
      expect(toolResult.content[0]?.text).not.toContain('hunter2');
      expect(toolResult.content[0]?.text).not.toContain('postgresql://');
      expect(toolResult.content[0]?.text).not.toContain('internal.db');
    }
  });

  it('HTTP route /api/mcp: GET/DELETE -> 405, >16KB -> 413, JSON inválido -> 400, notification -> 202, rate limit -> 429', async () => {
    overrideMock('@/db/repositories/locks.repo', () => ({
      acquireDbSyncLock: vi.fn().mockResolvedValue(true),
      releaseDbSyncLock: vi.fn().mockResolvedValue(undefined),
      consumeDbRateLimit: vi.fn().mockResolvedValue(null),
      getDbProviderHealth: vi.fn().mockResolvedValue(null),
      upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
    }));

    const { DELETE, GET, POST } = await import('@/app/api/mcp/route');

    const getRes = await GET();
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get('allow')).toBe('POST');
    expect(getRes.headers.get('cache-control')).toBe('no-store');

    const delRes = await DELETE();
    expect(delRes.status).toBe(405);
    expect(delRes.headers.get('allow')).toBe('POST');

    const invalidJsonRes = await POST(
      new Request('http://localhost/api/mcp', {
        method: 'POST',
        headers: { 'x-real-ip': '10.0.0.1' },
        body: '{invalid-json',
      }),
    );
    expect(invalidJsonRes.status).toBe(400);
    expect((await invalidJsonRes.json()).error.code).toBe(-32700);

    const oversizedRes = await POST(
      new Request('http://localhost/api/mcp', {
        method: 'POST',
        headers: { 'x-real-ip': '10.0.0.2', 'content-length': '10' },
        body: 'x'.repeat(16 * 1024 + 1),
      }),
    );
    expect(oversizedRes.status).toBe(413);

    const notifRes = await POST(
      new Request('http://localhost/api/mcp', {
        method: 'POST',
        headers: { 'x-real-ip': '10.0.0.3' },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      }),
    );
    expect(notifRes.status).toBe(202);
    expect(notifRes.headers.get('cache-control')).toBe('no-store');

    // Rate limit 429 após 30 requisições do mesmo IP dentro da janela de 60s
    const ip = '10.0.0.99';
    for (let i = 0; i < 30; i++) {
      const okRes = await POST(
        new Request('http://localhost/api/mcp', {
          method: 'POST',
          headers: { 'x-real-ip': ip },
          body: JSON.stringify({ jsonrpc: '2.0', id: i, method: 'ping' }),
        }),
      );
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get('cache-control')).toBe('no-store');
    }

    const blockedRes = await POST(
      new Request('http://localhost/api/mcp', {
        method: 'POST',
        headers: { 'x-real-ip': ip },
        body: JSON.stringify({ jsonrpc: '2.0', id: 31, method: 'ping' }),
      }),
    );
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers.get('retry-after')).toBeTruthy();
    expect((await blockedRes.json()).error.code).toBe(-32029);
  });

  it('respeita TTL quando conta gravada está fresh e respeita lock quando sync já está em andamento', async () => {
    const freshAccount = makeDbAccountRow({
      lastSyncedAt: new Date('2026-12-23T09:58:00.000Z'), // 2 min atrás (< 240s TTL)
    });
    const storedMatch = makeStoredMatch('m-ttl', '2026-12-22T20:00:00.000Z');
    const storedEvent = makeStoredEvent('m-ttl', '2026-12-22T20:00:00.000Z', 1542, 16);

    const provider: ValorantDataProvider = {
      name: 'henrikdev',
      getAccountByRiotId: vi.fn(),
      getAccountByPuuid: vi.fn(),
      getCurrentMmr: vi.fn(),
      getMmrHistory: vi.fn(),
      getRecentMatches: vi.fn(),
    };

    const findMock = vi.fn().mockResolvedValue(freshAccount);
    const lockMock = vi.fn().mockResolvedValue(false); // lock ocupado

    overrideMock('@/providers/factory', () => ({ selectValorantProvider: () => provider }));
    overrideMock('@/db/repositories/accounts.repo', () => ({
      findAccountByLookup: findMock,
      upsertAccount: vi.fn(),
      touchAccountManualSyncAt: vi.fn(),
    }));
    overrideMock('@/db/repositories/matches.repo', () => ({
      getMatchPlayerStatsSince: vi.fn().mockResolvedValue([storedMatch]),
      getLatestCompetitiveMatch: vi.fn().mockResolvedValue(null),
      getOldestCompetitiveMatchPlayedAt: vi.fn().mockResolvedValue(new Date('2026-12-01T00:00:00.000Z')),
      upsertMatchesAndStats: vi.fn(),
      getRecentMatchPlayerStats: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesWithPartyData: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesForAnalytics: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/mmr.repo', () => ({
      getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
      getMmrEventsSince: vi.fn().mockResolvedValue([storedEvent]),
      upsertMmrEvents: vi.fn(),
      getRecentMmrEvents: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/locks.repo', () => ({
      acquireDbSyncLock: lockMock,
      releaseDbSyncLock: vi.fn().mockResolvedValue(undefined),
      consumeDbRateLimit: vi.fn().mockResolvedValue(null),
      getDbProviderHealth: vi.fn().mockResolvedValue(null),
      upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');

    // 1. Fresh (dentro do TTL) -> não chama provider nem lock
    const freshRes = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1' },
      },
    });
    expect(provider.getCurrentMmr).not.toHaveBeenCalled();
    expect(lockMock).not.toHaveBeenCalled();
    if (freshRes.kind === 'response') {
      const toolResult = (freshRes.body as RpcBody).result as {
        isError: boolean;
        structuredContent: Record<string, unknown>;
      };
      expect(toolResult.isError).toBe(false);
      expect(toolResult.structuredContent.stale).toBe(false);
    }

    // 2. Stale mas lock ocupado (already_syncing) -> devolve stale: true sem chamar provider
    findMock.mockResolvedValue(
      makeDbAccountRow({ lastSyncedAt: new Date('2026-12-22T20:00:00.000Z') }),
    );
    const lockedRes = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1' },
      },
    });
    expect(lockMock).toHaveBeenCalledTimes(1);
    expect(provider.getCurrentMmr).not.toHaveBeenCalled();
    if (lockedRes.kind === 'response') {
      const toolResult = (lockedRes.body as RpcBody).result as {
        isError: boolean;
        structuredContent: Record<string, unknown>;
      };
      expect(toolResult.isError).toBe(false);
      expect(toolResult.structuredContent.stale).toBe(true);
      expect(toolResult.structuredContent.staleReason).toContain('andamento');
    }
  });

  it('mantém o limite existente de cold miss por IP via POST /api/mcp', async () => {
    const { MockValorantProvider } = await import('@/providers/mock/provider');
    const provider = new MockValorantProvider();

    overrideMock('@/providers/factory', () => ({ selectValorantProvider: () => provider }));
    overrideMock('@/db/repositories/accounts.repo', () => ({
      findAccountByLookup: vi.fn().mockResolvedValue(null),
      upsertAccount: vi.fn().mockResolvedValue(null),
      touchAccountManualSyncAt: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/matches.repo', () => ({
      getMatchPlayerStatsSince: vi.fn().mockResolvedValue([]),
      getLatestCompetitiveMatch: vi.fn().mockResolvedValue(null),
      getOldestCompetitiveMatchPlayedAt: vi.fn().mockResolvedValue(null),
      upsertMatchesAndStats: vi.fn().mockResolvedValue(undefined),
      getRecentMatchPlayerStats: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesWithPartyData: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesForAnalytics: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/mmr.repo', () => ({
      getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
      getMmrEventsSince: vi.fn().mockResolvedValue([]),
      upsertMmrEvents: vi.fn().mockResolvedValue(undefined),
      getRecentMmrEvents: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/locks.repo', () => ({
      acquireDbSyncLock: vi.fn().mockResolvedValue(true),
      releaseDbSyncLock: vi.fn().mockResolvedValue(undefined),
      consumeDbRateLimit: vi.fn().mockResolvedValue(null),
      getDbProviderHealth: vi.fn().mockResolvedValue(null),
      upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/snapshots.repo', () => ({
      upsertDailySnapshot: vi.fn().mockResolvedValue(undefined),
    }));

    const { POST } = await import('@/app/api/mcp/route');
    const ip = '10.0.1.77';

    for (let i = 0; i < 10; i++) {
      const res = await POST(
        new Request('http://localhost/api/mcp', {
          method: 'POST',
          headers: { 'x-real-ip': ip },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: i,
            method: 'tools/call',
            params: {
              name: 'valorant_weekly_report',
              arguments: { region: 'br', name: `BotPlayer${i}`, tag: 'BR1' },
            },
          }),
        }),
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as RpcBody;
      expect((body.result as { isError: boolean }).isError).toBe(false);
    }

    // 11º cold miss do mesmo IP bate no limite de 10/min -> isError com mensagem curta
    const blocked = await POST(
      new Request('http://localhost/api/mcp', {
        method: 'POST',
        headers: { 'x-real-ip': ip },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 11,
          method: 'tools/call',
          params: {
            name: 'valorant_weekly_report',
            arguments: { region: 'br', name: 'BotPlayer10', tag: 'BR1' },
          },
        }),
      }),
    );
    expect(blocked.status).toBe(200);
    const body = (await blocked.json()) as RpcBody;
    const toolResult = body.result as { isError: boolean; content: { text: string }[] };
    expect(toolResult.isError).toBe(true);
    expect(toolResult.content[0]?.text).toContain('Limite temporário');
  });

  it('mantém stale: true dentro do TTL após sincronização parcial (em memória e no banco)', async () => {
    const partialProvider: ValorantDataProvider = {
      name: 'henrikdev',
      getAccountByRiotId: vi.fn().mockResolvedValue(makeAccountProfile()),
      getAccountByPuuid: vi.fn().mockResolvedValue(makeAccountProfile()),
      getCurrentMmr: vi.fn().mockResolvedValue(makeMmrSnapshot()),
      getMmrHistory: vi.fn().mockResolvedValue([]),
      getRecentMatches: vi
        .fn()
        .mockRejectedValue(new ProviderError('UPSTREAM_UNAVAILABLE', '503 matches', { statusCode: 503 })),
    };

    const findMock = vi.fn().mockResolvedValue(null);
    overrideMock('@/providers/factory', () => ({ selectValorantProvider: () => partialProvider }));
    overrideMock('@/db/repositories/accounts.repo', () => ({
      findAccountByLookup: findMock,
      upsertAccount: vi.fn().mockResolvedValue(null),
      touchAccountManualSyncAt: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/matches.repo', () => ({
      getMatchPlayerStatsSince: vi.fn().mockResolvedValue([]),
      getLatestCompetitiveMatch: vi.fn().mockResolvedValue(null),
      getOldestCompetitiveMatchPlayedAt: vi.fn().mockResolvedValue(null),
      upsertMatchesAndStats: vi.fn().mockResolvedValue(undefined),
      getRecentMatchPlayerStats: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesWithPartyData: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesForAnalytics: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/mmr.repo', () => ({
      getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
      getMmrEventsSince: vi.fn().mockResolvedValue([]),
      upsertMmrEvents: vi.fn().mockResolvedValue(undefined),
      getRecentMmrEvents: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/locks.repo', () => ({
      acquireDbSyncLock: vi.fn().mockResolvedValue(true),
      releaseDbSyncLock: vi.fn().mockResolvedValue(undefined),
      consumeDbRateLimit: vi.fn().mockResolvedValue(null),
      getDbProviderHealth: vi.fn().mockResolvedValue(null),
      upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/snapshots.repo', () => ({
      upsertDailySnapshot: vi.fn().mockResolvedValue(undefined),
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');

    // 1. Caminho em memória: cold miss com sync parcial -> stale: true
    const first = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1' },
      },
    });
    expect(first.kind).toBe('response');
    if (first.kind === 'response') {
      const toolResult = (first.body as RpcBody).result as {
        isError: boolean;
        structuredContent: Record<string, unknown>;
      };
      expect(toolResult.isError).toBe(false);
      expect(toolResult.structuredContent.stale).toBe(true);
      expect(toolResult.structuredContent.staleReason).toContain('parcial');
    }

    // 2. Segunda chamada 60 s depois (dentro do TTL de 240 s) mantém stale: true
    vi.advanceTimersByTime(60_000);
    const second = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1' },
      },
    });
    expect(partialProvider.getCurrentMmr).toHaveBeenCalledTimes(1);
    expect(second.kind).toBe('response');
    if (second.kind === 'response') {
      const toolResult = (second.body as RpcBody).result as {
        isError: boolean;
        structuredContent: Record<string, unknown>;
      };
      expect(toolResult.isError).toBe(false);
      expect(toolResult.structuredContent.stale).toBe(true);
      expect(toolResult.structuredContent.staleReason).toContain('parcial');
    }

    // 3. Caminho DB: conta fresca com lastSyncStatus = 'partial' também devolve stale: true
    findMock.mockResolvedValue(
      makeDbAccountRow({
        lastSyncedAt: new Date(Date.now() - 30_000),
        lastSyncStatus: 'partial',
      }),
    );
    const dbPartial = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1' },
      },
    });
    expect(dbPartial.kind).toBe('response');
    if (dbPartial.kind === 'response') {
      const toolResult = (dbPartial.body as RpcBody).result as {
        isError: boolean;
        structuredContent: Record<string, unknown>;
      };
      expect(toolResult.isError).toBe(false);
      expect(toolResult.structuredContent.stale).toBe(true);
      expect(toolResult.structuredContent.staleReason).toContain('parcial');
    }
  });

  it('marca stale: true com motivo e registra log quando falha a leitura do banco em conta fresca', async () => {
    const freshAccount = makeDbAccountRow({
      lastSyncedAt: new Date('2026-12-23T09:58:00.000Z'),
      lastSyncStatus: 'ok',
    });

    const provider: ValorantDataProvider = {
      name: 'henrikdev',
      getAccountByRiotId: vi.fn(),
      getAccountByPuuid: vi.fn(),
      getCurrentMmr: vi.fn(),
      getMmrHistory: vi.fn(),
      getRecentMatches: vi.fn(),
    };

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    overrideMock('@/providers/factory', () => ({ selectValorantProvider: () => provider }));
    overrideMock('@/db/repositories/accounts.repo', () => ({
      findAccountByLookup: vi.fn().mockResolvedValue(freshAccount),
      upsertAccount: vi.fn(),
      touchAccountManualSyncAt: vi.fn(),
    }));
    overrideMock('@/db/repositories/matches.repo', () => ({
      getMatchPlayerStatsSince: vi.fn().mockRejectedValue(new Error('db matches timeout')),
      getLatestCompetitiveMatch: vi.fn().mockResolvedValue(null),
      getOldestCompetitiveMatchPlayedAt: vi.fn().mockResolvedValue(new Date('2026-12-01T00:00:00.000Z')),
      upsertMatchesAndStats: vi.fn(),
      getRecentMatchPlayerStats: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesWithPartyData: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesForAnalytics: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/mmr.repo', () => ({
      getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
      getMmrEventsSince: vi.fn().mockRejectedValue(new Error('db mmr timeout')),
      upsertMmrEvents: vi.fn(),
      getRecentMmrEvents: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/locks.repo', () => ({
      acquireDbSyncLock: vi.fn().mockResolvedValue(true),
      releaseDbSyncLock: vi.fn().mockResolvedValue(undefined),
      consumeDbRateLimit: vi.fn().mockResolvedValue(null),
      getDbProviderHealth: vi.fn().mockResolvedValue(null),
      upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');
    const res = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1' },
      },
    });

    expect(res.kind).toBe('response');
    if (res.kind === 'response') {
      const toolResult = (res.body as RpcBody).result as {
        isError: boolean;
        structuredContent: Record<string, unknown>;
      };
      expect(toolResult.isError).toBe(false);
      expect(toolResult.structuredContent.stale).toBe(true);
      expect(toolResult.structuredContent.staleReason).toContain('banco');
    }

    const loggedText = warnSpy.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(loggedText).toContain('db_read_weekly_mmr_events_failed');
    expect(loggedText).toContain('db_read_weekly_matches_failed');
  });
});

describe('MCP backfill de lacuna entre sincronizações (fim de semana > 20 partidas)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T10:00:00.000Z')); // 07:00 America/Sao_Paulo
    resetMcpTestState();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetMcpTestState();
  });

  function makeSeriesMatches(
    prefix: string,
    count: number,
    latestUtcIso: string,
    stepMinutes = 60,
  ): MatchPlayerRecord[] {
    const baseMs = new Date(latestUtcIso).getTime();
    return Array.from({ length: count }, (_, idx) =>
      makeStoredMatch(`${prefix}-${idx}`, new Date(baseMs - idx * stepMinutes * 60_000).toISOString()),
    );
  }

  it('completa lacuna de fim de semana (>20 partidas) via backfill existente até alcançar a última partida salva', async () => {
    // Última partida salva na sexta: 2026-12-19T22:00:00Z
    const fridayAnchor = makeStoredMatch('m-friday-anchor', '2026-12-19T22:00:00.000Z');
    const previousWeekMatches = [
      makeStoredMatch('m-prev-1', '2026-12-10T18:00:00.000Z'),
      makeStoredMatch('m-prev-2', '2026-12-11T18:00:00.000Z'),
      makeStoredMatch('m-prev-3', '2026-12-12T18:00:00.000Z'),
    ];
    // Lote inicial (20 partidas mais recentes: domingo) não alcança sexta
    const initialBatch = makeSeriesMatches('m-sun', 20, '2026-12-22T22:00:00.000Z', 45);
    // Backfill start=20 (15 partidas de sábado + âncora de sexta) fecha a lacuna
    const backfillBatch = [
      ...makeSeriesMatches('m-sat', 15, '2026-12-21T06:00:00.000Z', 45),
      fridayAnchor,
    ];

    const storedInDb: MatchPlayerRecord[] = [...previousWeekMatches, fridayAnchor];
    const upsertMatchesMock = vi.fn().mockImplementation(async (records: MatchPlayerRecord[]) => {
      for (const r of records) {
        if (!storedInDb.some((existing) => existing.matchId === r.matchId)) {
          storedInDb.push(r);
        }
      }
    });

    const getRecentMatchesMock = vi
      .fn()
      .mockImplementation(async (args: { start?: number }) => {
        if (!args.start) return initialBatch;
        if (args.start === 20) return backfillBatch;
        return [];
      });

    const provider: ValorantDataProvider = {
      name: 'henrikdev',
      getAccountByRiotId: vi.fn().mockResolvedValue(makeAccountProfile()),
      getAccountByPuuid: vi.fn().mockResolvedValue(makeAccountProfile()),
      getCurrentMmr: vi.fn().mockResolvedValue(makeMmrSnapshot()),
      getMmrHistory: vi.fn().mockResolvedValue([]),
      getRecentMatches: getRecentMatchesMock,
      getStoredMmrHistory: vi.fn().mockResolvedValue([]),
    };

    const staleAccount = makeDbAccountRow({
      lastSyncedAt: new Date('2026-12-19T23:00:00.000Z'),
    });

    overrideMock('@/providers/factory', () => ({ selectValorantProvider: () => provider }));
    overrideMock('@/db/repositories/accounts.repo', () => ({
      findAccountByLookup: vi.fn().mockResolvedValue(staleAccount),
      upsertAccount: vi.fn().mockResolvedValue(staleAccount),
      touchAccountManualSyncAt: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/matches.repo', () => ({
      getMatchPlayerStatsSince: vi.fn().mockImplementation(async () => [...storedInDb]),
      getLatestCompetitiveMatch: vi.fn().mockResolvedValue({
        matchId: fridayAnchor.matchId,
        playedAt: new Date(fridayAnchor.startedAt),
      }),
      getOldestCompetitiveMatchPlayedAt: vi
        .fn()
        .mockResolvedValue(new Date('2026-12-01T00:00:00.000Z')),
      upsertMatchesAndStats: upsertMatchesMock,
      getRecentMatchPlayerStats: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesWithPartyData: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesForAnalytics: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/mmr.repo', () => ({
      getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
      getMmrEventsSince: vi.fn().mockResolvedValue([]),
      upsertMmrEvents: vi.fn().mockResolvedValue(undefined),
      getRecentMmrEvents: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/locks.repo', () => ({
      acquireDbSyncLock: vi.fn().mockResolvedValue(true),
      releaseDbSyncLock: vi.fn().mockResolvedValue(undefined),
      consumeDbRateLimit: vi.fn().mockResolvedValue(null),
      getDbProviderHealth: vi.fn().mockResolvedValue(null),
      upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/snapshots.repo', () => ({
      upsertDailySnapshot: vi.fn().mockResolvedValue(undefined),
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');
    const res = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1' },
      },
    });

    expect(getRecentMatchesMock).toHaveBeenCalledTimes(2);
    expect(getRecentMatchesMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ start: 20, size: 20, mode: 'competitive' }),
    );
    expect(res.kind).toBe('response');
    if (res.kind === 'response') {
      const toolResult = (res.body as RpcBody).result as {
        isError: boolean;
        structuredContent: {
          stale: boolean;
          staleReason: string | null;
          matches: { totalCount: number };
          comparison: {
            sufficientSample: boolean;
            coverage: { hasHistoryGap: boolean; gapReason: string | null };
          };
        };
      };
      expect(toolResult.isError).toBe(false);
      expect(toolResult.structuredContent.stale).toBe(false);
      expect(toolResult.structuredContent.staleReason).toBeNull();
      expect(toolResult.structuredContent.comparison.coverage.hasHistoryGap).toBe(false);
      expect(toolResult.structuredContent.comparison.coverage.gapReason).toBeNull();
      expect(toolResult.structuredContent.comparison.sufficientSample).toBe(true);
      // 20 domingo + 15 sábado + 1 âncora sexta = 36 partidas na janela atual
      expect(toolResult.structuredContent.matches.totalCount).toBe(36);
    }
  });

  it('marca janela como incompleta com motivo quando backfill falha ou atinge limite de páginas e mantém aviso no TTL', async () => {
    const fridayAnchor = makeStoredMatch('m-friday-anchor', '2026-12-19T22:00:00.000Z');
    const previousWeekMatches = [
      makeStoredMatch('m-prev-1', '2026-12-10T18:00:00.000Z'),
      makeStoredMatch('m-prev-2', '2026-12-11T18:00:00.000Z'),
      makeStoredMatch('m-prev-3', '2026-12-12T18:00:00.000Z'),
    ];
    const initialBatch = makeSeriesMatches('m-sun', 20, '2026-12-22T22:00:00.000Z', 30);

    const getRecentMatchesMock = vi
      .fn()
      .mockImplementation(async (args: { start?: number }) => {
        if (!args.start) return initialBatch;
        throw new ProviderError('RATE_LIMITED', '429 backfill', {
          statusCode: 429,
          retryAfterSec: 60,
        });
      });

    const provider: ValorantDataProvider = {
      name: 'henrikdev',
      getAccountByRiotId: vi.fn().mockResolvedValue(makeAccountProfile()),
      getAccountByPuuid: vi.fn().mockResolvedValue(makeAccountProfile()),
      getCurrentMmr: vi.fn().mockResolvedValue(makeMmrSnapshot()),
      getMmrHistory: vi.fn().mockResolvedValue([]),
      getRecentMatches: getRecentMatchesMock,
      getStoredMmrHistory: vi.fn().mockResolvedValue([]),
    };

    const staleAccount = makeDbAccountRow({
      lastSyncedAt: new Date('2026-12-19T23:00:00.000Z'),
    });
    const findMock = vi.fn().mockResolvedValue(staleAccount);

    overrideMock('@/providers/factory', () => ({ selectValorantProvider: () => provider }));
    overrideMock('@/db/repositories/accounts.repo', () => ({
      findAccountByLookup: findMock,
      upsertAccount: vi.fn().mockResolvedValue(staleAccount),
      touchAccountManualSyncAt: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/matches.repo', () => ({
      getMatchPlayerStatsSince: vi
        .fn()
        .mockResolvedValue([...initialBatch, fridayAnchor, ...previousWeekMatches]),
      getLatestCompetitiveMatch: vi.fn().mockResolvedValue({
        matchId: fridayAnchor.matchId,
        playedAt: new Date(fridayAnchor.startedAt),
      }),
      getOldestCompetitiveMatchPlayedAt: vi
        .fn()
        .mockResolvedValue(new Date('2026-12-01T00:00:00.000Z')),
      upsertMatchesAndStats: vi.fn().mockResolvedValue(undefined),
      getRecentMatchPlayerStats: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesWithPartyData: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesForAnalytics: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/mmr.repo', () => ({
      getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
      getMmrEventsSince: vi.fn().mockResolvedValue([]),
      upsertMmrEvents: vi.fn().mockResolvedValue(undefined),
      getRecentMmrEvents: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/locks.repo', () => ({
      acquireDbSyncLock: vi.fn().mockResolvedValue(true),
      releaseDbSyncLock: vi.fn().mockResolvedValue(undefined),
      consumeDbRateLimit: vi.fn().mockResolvedValue(null),
      getDbProviderHealth: vi.fn().mockResolvedValue(null),
      upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/snapshots.repo', () => ({
      upsertDailySnapshot: vi.fn().mockResolvedValue(undefined),
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');
    const first = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1' },
      },
    });

    expect(first.kind).toBe('response');
    if (first.kind === 'response') {
      const toolResult = (first.body as RpcBody).result as {
        isError: boolean;
        structuredContent: {
          stale: boolean;
          staleReason: string | null;
          comparison: {
            sufficientSample: boolean;
            insufficientSampleReason: string | null;
            coverage: { hasHistoryGap: boolean; gapReason: string | null };
            metrics: Record<string, { classification: string }>;
          };
        };
      };
      expect(toolResult.isError).toBe(false);
      expect(toolResult.structuredContent.stale).toBe(true);
      expect(toolResult.structuredContent.staleReason).toContain('Janela incompleta');
      expect(toolResult.structuredContent.comparison.coverage.hasHistoryGap).toBe(true);
      expect(toolResult.structuredContent.comparison.sufficientSample).toBe(false);
      expect(toolResult.structuredContent.comparison.insufficientSampleReason).toContain(
        'Janela incompleta',
      );
      expect(toolResult.structuredContent.comparison.metrics.winRate?.classification).toBe(
        'amostra insuficiente',
      );
    }

    // Segunda chamada 60s depois (conta fresca no TTL) ainda mantém aviso de janela incompleta
    vi.advanceTimersByTime(60_000);
    findMock.mockResolvedValue(
      makeDbAccountRow({ lastSyncedAt: new Date('2026-12-23T10:00:00.000Z') }),
    );
    const second = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1' },
      },
    });
    expect(second.kind).toBe('response');
    if (second.kind === 'response') {
      const toolResult = (second.body as RpcBody).result as {
        isError: boolean;
        structuredContent: {
          stale: boolean;
          comparison: { sufficientSample: boolean; coverage: { hasHistoryGap: boolean } };
        };
      };
      expect(toolResult.isError).toBe(false);
      expect(toolResult.structuredContent.stale).toBe(true);
      expect(toolResult.structuredContent.comparison.coverage.hasHistoryGap).toBe(true);
      expect(toolResult.structuredContent.comparison.sufficientSample).toBe(false);
    }
  });

  it('respeita o orçamento de tempo dentro dos 60s e pula backfill quando o sync já consumiu o orçamento', async () => {
    const fridayAnchor = makeStoredMatch('m-friday-anchor', '2026-12-19T22:00:00.000Z');
    const initialBatch = makeSeriesMatches('m-sun', 20, '2026-12-22T22:00:00.000Z', 30);

    const getRecentMatchesMock = vi.fn().mockImplementation(async () => {
      // Simula sync lento que já gastou 41s (acima do orçamento de 40s dentro de maxDuration=60s)
      vi.advanceTimersByTime(41_000);
      return initialBatch;
    });

    const provider: ValorantDataProvider = {
      name: 'henrikdev',
      getAccountByRiotId: vi.fn().mockResolvedValue(makeAccountProfile()),
      getAccountByPuuid: vi.fn().mockResolvedValue(makeAccountProfile()),
      getCurrentMmr: vi.fn().mockResolvedValue(makeMmrSnapshot()),
      getMmrHistory: vi.fn().mockResolvedValue([]),
      getRecentMatches: getRecentMatchesMock,
      getStoredMmrHistory: vi.fn().mockResolvedValue([]),
    };

    const staleAccount = makeDbAccountRow({
      lastSyncedAt: new Date('2026-12-19T23:00:00.000Z'),
    });

    overrideMock('@/providers/factory', () => ({ selectValorantProvider: () => provider }));
    overrideMock('@/db/repositories/accounts.repo', () => ({
      findAccountByLookup: vi.fn().mockResolvedValue(staleAccount),
      upsertAccount: vi.fn().mockResolvedValue(staleAccount),
      touchAccountManualSyncAt: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/matches.repo', () => ({
      getMatchPlayerStatsSince: vi.fn().mockResolvedValue([...initialBatch, fridayAnchor]),
      getLatestCompetitiveMatch: vi.fn().mockResolvedValue({
        matchId: fridayAnchor.matchId,
        playedAt: new Date(fridayAnchor.startedAt),
      }),
      getOldestCompetitiveMatchPlayedAt: vi
        .fn()
        .mockResolvedValue(new Date('2026-12-01T00:00:00.000Z')),
      upsertMatchesAndStats: vi.fn().mockResolvedValue(undefined),
      getRecentMatchPlayerStats: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesWithPartyData: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesForAnalytics: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/mmr.repo', () => ({
      getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
      getMmrEventsSince: vi.fn().mockResolvedValue([]),
      upsertMmrEvents: vi.fn().mockResolvedValue(undefined),
      getRecentMmrEvents: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/locks.repo', () => ({
      acquireDbSyncLock: vi.fn().mockResolvedValue(true),
      releaseDbSyncLock: vi.fn().mockResolvedValue(undefined),
      consumeDbRateLimit: vi.fn().mockResolvedValue(null),
      getDbProviderHealth: vi.fn().mockResolvedValue(null),
      upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/snapshots.repo', () => ({
      upsertDailySnapshot: vi.fn().mockResolvedValue(undefined),
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');
    const res = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1' },
      },
    });

    // Apenas 1 chamada ao provider (sync inicial); backfill foi pulado por orçamento
    expect(getRecentMatchesMock).toHaveBeenCalledTimes(1);
    expect(res.kind).toBe('response');
    if (res.kind === 'response') {
      const toolResult = (res.body as RpcBody).result as {
        isError: boolean;
        structuredContent: {
          stale: boolean;
          staleReason: string | null;
          comparison: {
            sufficientSample: boolean;
            coverage: { hasHistoryGap: boolean; gapReason: string | null };
          };
        };
      };
      expect(toolResult.isError).toBe(false);
      expect(toolResult.structuredContent.stale).toBe(true);
      expect(toolResult.structuredContent.staleReason).toContain('tempo limite');
      expect(toolResult.structuredContent.comparison.coverage.hasHistoryGap).toBe(true);
      expect(toolResult.structuredContent.comparison.sufficientSample).toBe(false);
    }
  });

  it('para no teto de 2 páginas extras do backfill (>60 partidas) e não chama backfill quando o lote já alcança a última partida salva', async () => {
    const fridayAnchor = makeStoredMatch('m-friday-anchor', '2026-12-19T22:00:00.000Z');
    const page0 = makeSeriesMatches('m-p0', 20, '2026-12-22T22:00:00.000Z', 15);
    const page1 = makeSeriesMatches('m-p1', 20, '2026-12-22T15:00:00.000Z', 15);
    const page2 = makeSeriesMatches('m-p2', 20, '2026-12-22T08:00:00.000Z', 15);

    const getRecentMatchesMock = vi
      .fn()
      .mockImplementation(async (args: { start?: number }) => {
        if (!args.start) return page0;
        if (args.start === 20) return page1;
        if (args.start === 40) return page2;
        return [];
      });

    const provider: ValorantDataProvider = {
      name: 'henrikdev',
      getAccountByRiotId: vi.fn().mockResolvedValue(makeAccountProfile()),
      getAccountByPuuid: vi.fn().mockResolvedValue(makeAccountProfile()),
      getCurrentMmr: vi.fn().mockResolvedValue(makeMmrSnapshot()),
      getMmrHistory: vi.fn().mockResolvedValue([]),
      getRecentMatches: getRecentMatchesMock,
      getStoredMmrHistory: vi.fn().mockResolvedValue([]),
    };

    const staleAccount = makeDbAccountRow({
      lastSyncedAt: new Date('2026-12-19T23:00:00.000Z'),
    });

    overrideMock('@/providers/factory', () => ({ selectValorantProvider: () => provider }));
    overrideMock('@/db/repositories/accounts.repo', () => ({
      findAccountByLookup: vi.fn().mockResolvedValue(staleAccount),
      upsertAccount: vi.fn().mockResolvedValue(staleAccount),
      touchAccountManualSyncAt: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/matches.repo', () => ({
      getMatchPlayerStatsSince: vi.fn().mockResolvedValue([...page0, ...page1, ...page2, fridayAnchor]),
      getLatestCompetitiveMatch: vi.fn().mockResolvedValue({
        matchId: fridayAnchor.matchId,
        playedAt: new Date(fridayAnchor.startedAt),
      }),
      getOldestCompetitiveMatchPlayedAt: vi
        .fn()
        .mockResolvedValue(new Date('2026-12-01T00:00:00.000Z')),
      upsertMatchesAndStats: vi.fn().mockResolvedValue(undefined),
      getRecentMatchPlayerStats: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesWithPartyData: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesForAnalytics: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/mmr.repo', () => ({
      getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
      getMmrEventsSince: vi.fn().mockResolvedValue([]),
      upsertMmrEvents: vi.fn().mockResolvedValue(undefined),
      getRecentMmrEvents: vi.fn().mockResolvedValue([]),
    }));
    overrideMock('@/db/repositories/locks.repo', () => ({
      acquireDbSyncLock: vi.fn().mockResolvedValue(true),
      releaseDbSyncLock: vi.fn().mockResolvedValue(undefined),
      consumeDbRateLimit: vi.fn().mockResolvedValue(null),
      getDbProviderHealth: vi.fn().mockResolvedValue(null),
      upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/snapshots.repo', () => ({
      upsertDailySnapshot: vi.fn().mockResolvedValue(undefined),
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');
    const cappedRes = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1' },
      },
    });

    // 1 sync inicial + 2 páginas de backfill (start=20 e start=40) = 3 chamadas
    expect(getRecentMatchesMock).toHaveBeenCalledTimes(3);
    if (cappedRes.kind === 'response') {
      const toolResult = (cappedRes.body as RpcBody).result as {
        isError: boolean;
        structuredContent: {
          stale: boolean;
          staleReason: string | null;
          comparison: { sufficientSample: boolean; coverage: { hasHistoryGap: boolean } };
        };
      };
      expect(toolResult.isError).toBe(false);
      expect(toolResult.structuredContent.stale).toBe(true);
      expect(toolResult.structuredContent.staleReason).toContain('limite de páginas');
      expect(toolResult.structuredContent.comparison.coverage.hasHistoryGap).toBe(true);
      expect(toolResult.structuredContent.comparison.sufficientSample).toBe(false);
    }

    // Dia normal: quando o lote inicial já inclui a âncora, não chama backfill e limpa o gap
    getRecentMatchesMock.mockClear();
    getRecentMatchesMock.mockResolvedValue([page0[0]!, fridayAnchor]);
    const normalRes = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1' },
      },
    });

    expect(getRecentMatchesMock).toHaveBeenCalledTimes(1);
    if (normalRes.kind === 'response') {
      const toolResult = (normalRes.body as RpcBody).result as {
        isError: boolean;
        structuredContent: {
          stale: boolean;
          comparison: { coverage: { hasHistoryGap: boolean } };
        };
      };
      expect(toolResult.isError).toBe(false);
      expect(toolResult.structuredContent.stale).toBe(false);
      expect(toolResult.structuredContent.comparison.coverage.hasHistoryGap).toBe(false);
    }
  });
});

describe('MCP full API tools (overview, analytics, history, detail, quota & security)', () => {
  const MATCH_UUID_1 = '11111111-2222-4333-8444-555555555555';
  const MATCH_UUID_2 = '22222222-3333-4444-8555-666666666666';
  const MATCH_UUID_3 = '33333333-4444-4555-8666-777777777777';

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T15:00:00.000Z')); // 12:00 America/Sao_Paulo
    resetMcpTestState();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetMcpTestState();
  });

  function setupStoredFullAccount(overrides?: {
    lastSyncedAt?: Date;
    matches?: MatchPlayerRecord[];
    events?: MmrEvent[];
  }) {
    const storedAccount = makeDbAccountRow({
      lastSyncedAt: overrides?.lastSyncedAt ?? new Date('2026-12-23T14:58:00.000Z'), // fresh (2m)
    });

    const m1: MatchPlayerRecord = {
      ...makeStoredMatch(MATCH_UUID_1, '2026-12-23T13:30:00.000Z'), // today
      mapName: 'Ascent',
      agentName: 'Jett',
      won: true,
      kills: 24,
      deaths: 12,
      assists: 5,
      score: 6000,
      partyMembers: [{ puuid: 'puuid-duo-1', name: 'DuoFriend', tag: 'BR2' }],
      roundStats: {
        roundsCount: 20,
        firstBloods: 4,
        firstDeaths: 2,
        kastRounds: 16,
        clutchesWon: 1,
        clutchesAttempted: 2,
        plants: 2,
        defuses: 1,
        weaponKills: { Vandal: 18, Sheriff: 6 },
      },
    };
    const m2: MatchPlayerRecord = {
      ...makeStoredMatch(MATCH_UUID_2, '2026-12-22T21:00:00.000Z'), // yesterday
      mapName: 'Bind',
      agentName: 'Omen',
      won: false,
      roundsWon: 9,
      roundsLost: 13,
      kills: 14,
      deaths: 16,
      assists: 8,
      score: 3800,
      partyMembers: [],
      roundStats: {
        roundsCount: 22,
        firstBloods: 1,
        firstDeaths: 3,
        kastRounds: 14,
        clutchesWon: 0,
        clutchesAttempted: 1,
        plants: 1,
        defuses: 0,
        weaponKills: { Phantom: 10, Classic: 4 },
      },
    };
    const m3: MatchPlayerRecord = {
      ...makeStoredMatch(MATCH_UUID_3, '2026-12-21T20:00:00.000Z'),
      queueId: 'unrated',
      queueName: 'Unrated',
      mapName: 'Haven',
      agentName: 'Jett',
      won: true,
      kills: 20,
      deaths: 10,
      assists: 4,
      score: 5000,
      partyMembers: null,
      roundStats: null,
    };

    const matches = overrides?.matches ?? [m1, m2, m3];
    const events = overrides?.events ?? [
      makeStoredEvent(MATCH_UUID_1, '2026-12-23T13:30:00.000Z', 1560, 18),
      makeStoredEvent(MATCH_UUID_2, '2026-12-22T21:00:00.000Z', 1542, -16),
    ];

    const provider: ValorantDataProvider = {
      name: 'henrikdev',
      getAccountByRiotId: vi.fn().mockResolvedValue(makeAccountProfile()),
      getAccountByPuuid: vi.fn().mockResolvedValue(makeAccountProfile()),
      getCurrentMmr: vi.fn().mockResolvedValue(makeMmrSnapshot()),
      getMmrHistory: vi.fn().mockResolvedValue(events),
      getRecentMatches: vi.fn().mockResolvedValue(matches),
      getStoredMmrHistory: vi.fn().mockResolvedValue([]),
      getMatchDetail: vi.fn(),
    };

    overrideMock('@/providers/factory', () => ({ selectValorantProvider: () => provider }));
    overrideMock('@/db/repositories/accounts.repo', () => ({
      findAccountByLookup: vi.fn().mockResolvedValue(storedAccount),
      upsertAccount: vi.fn().mockResolvedValue(storedAccount),
      touchAccountManualSyncAt: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/matches.repo', () => ({
      getRecentMatchPlayerStats: vi.fn().mockImplementation((args: { queue: string }) =>
        Promise.resolve(
          args.queue === 'all'
            ? matches
            : matches.filter((m) => m.queueId.toLowerCase() === 'competitive'),
        ),
      ),
      getMatchPlayerStatsSince: vi.fn().mockResolvedValue(
        matches.filter((m) => m.queueId.toLowerCase() === 'competitive'),
      ),
      getCompetitiveMatchesWithPartyData: vi.fn().mockResolvedValue(
        matches.filter((m) => m.queueId.toLowerCase() === 'competitive'),
      ),
      getCompetitiveMatchesForAnalytics: vi.fn().mockResolvedValue(
        matches.filter((m) => m.queueId.toLowerCase() === 'competitive'),
      ),
      getOldestCompetitiveMatchPlayedAt: vi
        .fn()
        .mockResolvedValue(new Date('2026-12-01T00:00:00.000Z')),
      getLatestCompetitiveMatch: vi.fn().mockResolvedValue(null),
      upsertMatchesAndStats: vi.fn().mockResolvedValue(undefined),
      findMatchById: vi.fn().mockResolvedValue(null),
    }));
    overrideMock('@/db/repositories/mmr.repo', () => ({
      getRecentMmrEvents: vi.fn().mockResolvedValue(events),
      getMmrEventsSince: vi.fn().mockResolvedValue(events),
      getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
      upsertMmrEvents: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/locks.repo', () => ({
      acquireDbSyncLock: vi.fn().mockResolvedValue(true),
      releaseDbSyncLock: vi.fn().mockResolvedValue(undefined),
      consumeDbRateLimit: vi.fn().mockResolvedValue(null),
      consumeDbHenrikQuota: vi.fn().mockResolvedValue(null),
      getDbProviderHealth: vi.fn().mockResolvedValue(null),
      upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/snapshots.repo', () => ({
      upsertDailySnapshot: vi.fn().mockResolvedValue(undefined),
    }));

    return { storedAccount, provider, matches, events };
  }

  it('valorant_weekly_report preserva retrocompatibilidade e inclui matchId aditivo em matches.items', async () => {
    setupStoredFullAccount();
    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');

    const res = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_weekly_report',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1' },
      },
    });

    expect(res.kind).toBe('response');
    if (res.kind === 'response') {
      const toolResult = (res.body as RpcBody).result as {
        isError: boolean;
        structuredContent: {
          matches: { items: Array<{ matchId: string; map: string; kda: string }> };
        };
      };
      expect(toolResult.isError).toBe(false);
      expect(toolResult.structuredContent.matches.items.length).toBeGreaterThanOrEqual(2);
      expect(toolResult.structuredContent.matches.items[0]?.matchId).toBe(MATCH_UUID_1);
      expect(toolResult.structuredContent.matches.items[0]?.map).toBe('Ascent');
    }
  });

  it('valorant_player_overview respeita sections, calcula deltasVsOverview e suporta sync=cache_only', async () => {
    const { provider } = setupStoredFullAccount({
      lastSyncedAt: new Date('2026-12-23T10:00:00.000Z'), // stale (5h)
    });
    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');

    // 1. cache_only não chama provider mesmo estando stale
    const cachedRes = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_player_overview',
        arguments: {
          region: 'br',
          name: 'AstraPlayer',
          tag: 'BR1',
          sync: 'cache_only',
        },
      },
    });
    expect(provider.getCurrentMmr).not.toHaveBeenCalled();
    expect(cachedRes.kind).toBe('response');
    if (cachedRes.kind === 'response') {
      const toolResult = (cachedRes.body as RpcBody).result as {
        isError: boolean;
        structuredContent: Record<string, unknown>;
      };
      expect(toolResult.isError).toBe(false);
      const data = toolResult.structuredContent;
      expect((data.meta as { stale: boolean }).stale).toBe(true);
      expect(data.rank).toBeTruthy();
      expect(data.todaySummary).toBeTruthy();
      expect(
        (data.todaySummary as { deltasVsOverview: { kd: number | null; acs: number | null } })
          .deltasVsOverview.kd,
      ).not.toBeNull();
      expect(data.rrTimeline).toBeTruthy();
      expect(data.overview).toBeTruthy();
      expect(data.rrHistory).toBeUndefined(); // opt-in
      expect(data.account).not.toHaveProperty('puuid');
    }

    // 2. Com sections=['rr_history'], retorna somente rrHistory
    const histRes = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'valorant_player_overview',
        arguments: {
          region: 'br',
          name: 'AstraPlayer',
          tag: 'BR1',
          sections: ['rr_history'],
          rrHistoryLimit: 5,
          sync: 'cache_only',
        },
      },
    });
    if (histRes.kind === 'response') {
      const data = ((histRes.body as RpcBody).result as { structuredContent: Record<string, unknown> })
        .structuredContent;
      expect(data.rank).toBeUndefined();
      expect(data.todaySummary).toBeUndefined();
      expect(Array.isArray(data.rrHistory)).toBe(true);
    }

    // 3. cache_only sem conta no DB/memória retorna erro acionável sem chamar provider
    overrideMock('@/db/repositories/accounts.repo', () => ({
      findAccountByLookup: vi.fn().mockResolvedValue(null),
      upsertAccount: vi.fn(),
      touchAccountManualSyncAt: vi.fn(),
    }));
    const missRes = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'valorant_player_overview',
        arguments: {
          region: 'br',
          name: 'UnknownUser',
          tag: 'BR9',
          sync: 'cache_only',
        },
      },
    });
    expect(provider.getAccountByRiotId).not.toHaveBeenCalled();
    if (missRes.kind === 'response') {
      const toolResult = (missRes.body as RpcBody).result as {
        isError: boolean;
        content: { text: string }[];
      };
      expect(toolResult.isError).toBe(true);
      expect(toolResult.content[0]?.text).toContain('sync: "auto"');
    }
  });

  it('valorant_player_analytics retorna as 6 secoes, acopla bestAgent em maps e filtra por sections', async () => {
    const extraAscent1: MatchPlayerRecord = {
      ...makeStoredMatch('44444444-5555-4666-8777-888888888888', '2026-12-20T18:00:00.000Z'),
      mapName: 'Ascent',
      agentName: 'Jett',
      won: true,
    };
    const extraAscent2: MatchPlayerRecord = {
      ...makeStoredMatch('55555555-6666-4777-8888-999999999999', '2026-12-19T18:00:00.000Z'),
      mapName: 'Ascent',
      agentName: 'Jett',
      won: true,
    };
    const base = setupStoredFullAccount();
    setupStoredFullAccount({ matches: [...base.matches, extraAscent1, extraAscent2] });
    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');

    const fullRes = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_player_analytics',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1', sync: 'cache_only' },
      },
    });
    expect(fullRes.kind).toBe('response');
    if (fullRes.kind === 'response') {
      const toolResult = (fullRes.body as RpcBody).result as {
        isError: boolean;
        structuredContent: Record<string, unknown>;
      };
      expect(toolResult.isError).toBe(false);
      const data = toolResult.structuredContent;
      expect(data.agents).toBeTruthy();
      expect(data.maps).toBeTruthy();
      const mapItems = (
        data.maps as {
          items: Array<{ mapName: string; bestAgent: unknown; bestAgentSmallSample: boolean }>;
        }
      ).items;
      const ascent = mapItems.find((m) => m.mapName === 'Ascent');
      const bind = mapItems.find((m) => m.mapName === 'Bind');
      expect(ascent?.bestAgent).toMatchObject({ agentName: 'Jett' });
      expect(ascent?.bestAgentSmallSample).toBe(false);
      expect(bind?.bestAgent).toBeNull();
      expect(bind?.bestAgentSmallSample).toBe(true);
      expect((data.personalRecords as { mostKills: { matchId: string } }).mostKills.matchId).toBe(
        MATCH_UUID_1,
      );
      expect((data.partyStats as { duos: unknown[] }).duos.length).toBe(1);
      expect(data.timePerformance).toBeTruthy();
      expect((data.roundStats as { firstBloods: number }).firstBloods).toBe(5);
    }

    const partialRes = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'valorant_player_analytics',
        arguments: {
          region: 'br',
          name: 'AstraPlayer',
          tag: 'BR1',
          sections: ['maps', 'records'],
          sync: 'cache_only',
        },
      },
    });
    if (partialRes.kind === 'response') {
      const data = (
        (partialRes.body as RpcBody).result as { structuredContent: Record<string, unknown> }
      ).structuredContent;
      expect(data.maps).toBeTruthy();
      expect(data.personalRecords).toBeTruthy();
      expect(data.agents).toBeUndefined();
      expect(data.partyStats).toBeUndefined();
      expect(data.timePerformance).toBeUndefined();
      expect(data.roundStats).toBeUndefined();
    }
  });

  it('valorant_match_history suporta paginacao, filtros (onlyToday, map, agent, result, queue=all) e matchId', async () => {
    setupStoredFullAccount();
    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');

    // queue=all com paginação limit=1, offset=0
    const page1 = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_match_history',
        arguments: {
          region: 'br',
          name: 'AstraPlayer',
          tag: 'BR1',
          queue: 'all',
          limit: 1,
          offset: 0,
          sync: 'cache_only',
        },
      },
    });
    if (page1.kind === 'response') {
      const data = (
        (page1.body as RpcBody).result as {
          structuredContent: {
            pagination: {
              totalMatched: number;
              returnedCount: number;
              hasMore: boolean;
              nextOffset: number | null;
            };
            matches: Array<{ matchId: string; result: string; kda: string }>;
          };
        }
      ).structuredContent;
      expect(data.pagination).toMatchObject({
        totalMatched: 3,
        returnedCount: 1,
        hasMore: true,
        nextOffset: 1,
      });
      expect(data.matches[0]?.matchId).toBe(MATCH_UUID_1);
      expect(data.matches[0]?.result).toBe('win');
      expect(data.matches[0]?.kda).toBe('24/12/5');
    }

    // Filtro onlyToday + map + agent + result
    const filtered = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'valorant_match_history',
        arguments: {
          region: 'br',
          name: 'AstraPlayer',
          tag: 'BR1',
          onlyToday: true,
          map: 'ascent',
          agent: 'jett',
          result: 'win',
          sync: 'cache_only',
        },
      },
    });
    if (filtered.kind === 'response') {
      const data = (
        (filtered.body as RpcBody).result as {
          structuredContent: {
            pagination: { totalMatched: number; hasMore: boolean; nextOffset: number | null };
            matches: Array<{ matchId: string }>;
          };
        }
      ).structuredContent;
      expect(data.pagination.totalMatched).toBe(1);
      expect(data.pagination.hasMore).toBe(false);
      expect(data.pagination.nextOffset).toBeNull();
      expect(data.matches[0]?.matchId).toBe(MATCH_UUID_1);
    }
  });

  it('valorant_match_detail separa player/teammates (com inSameParty)/opponents, protege privacidade, suporta fallback por puuid e anti-proxy', async () => {
    const { mapHenrikMatchDetail } = await import('@/providers/henrikdev/mappers');
    const { HenrikMatchV4ResponseSchema } = await import('@/providers/henrikdev/schemas');

    const rawPlayers = [
      // Red team (target + 1 party teammate + 3 solo teammates)
      {
        puuid: 'puuid-astra-1',
        name: 'OldAstraNick',
        tag: 'BR1',
        party_id: 'party-secret-xyz',
        team_id: 'Red',
        agent: { id: 'ag-1', name: 'Jett' },
        tier: { id: 18, name: 'Diamond 1' },
        stats: { score: 6000, kills: 24, deaths: 12, assists: 5, headshots: 15, bodyshots: 30, legshots: 5, damage: { dealt: 3800, received: 2100 } },
        economy: { loadout_value: { average: 4200 }, spent: { average: 3100 } },
      },
      {
        puuid: 'puuid-red-2',
        name: 'PartyMate',
        tag: 'BR2',
        party_id: 'party-secret-xyz',
        team_id: 'Red',
        agent: { id: 'ag-2', name: 'Omen' },
        tier: { id: 17, name: 'Platinum 3' },
        stats: { score: 4500, kills: 16, deaths: 14, assists: 9, headshots: 10, bodyshots: 30, legshots: 10, damage: { dealt: 2900, received: 2400 } },
      },
      ...[3, 4, 5].map((i) => ({
        puuid: `puuid-red-${i}`,
        name: `RedSolo${i}`,
        tag: `BR${i}`,
        party_id: `party-other-${i}`,
        team_id: 'Red',
        agent: { id: `ag-${i}`, name: 'Sova' },
        tier: { id: 16, name: 'Platinum 2' },
        stats: { score: 3000 + i * 200, kills: 10 + i, deaths: 14, assists: 4, headshots: 8, bodyshots: 25, legshots: 7, damage: { dealt: 2200, received: 2400 } },
      })),
      ...[1, 2, 3, 4, 5].map((i) => ({
        puuid: `puuid-blue-${i}`,
        name: `BlueOpp${i}`,
        tag: `NA${i}`,
        party_id: `party-blue-${i}`,
        team_id: 'Blue',
        agent: { id: `ag-b-${i}`, name: 'Clove' },
        tier: { id: 17, name: 'Platinum 3' },
        stats: { score: 3200 + i * 200, kills: 11 + i, deaths: 16, assists: 3, headshots: 9, bodyshots: 26, legshots: 5, damage: { dealt: 2300, received: 2800 } },
      })),
    ];

    const mappedDetail = mapHenrikMatchDetail(
      HenrikMatchV4ResponseSchema.parse({
        status: 200,
        data: {
          metadata: {
            match_id: MATCH_UUID_1,
            map: { id: 'map-ascent', name: 'Ascent' },
            game_length_in_ms: 2_100_000,
            started_at: '2026-12-23T13:30:00.000Z',
            is_completed: true,
            queue: { id: 'competitive', name: 'Competitive' },
            region: 'br',
          },
          teams: [
            { team_id: 'Red', won: true, rounds: { won: 13, lost: 7 } },
            { team_id: 'Blue', won: false, rounds: { won: 7, lost: 13 } },
          ],
          players: rawPlayers,
          kills: [
            {
              round: 0,
              time_in_round_in_ms: 15000,
              killer: { puuid: 'puuid-astra-1', team: 'Red' },
              victim: { puuid: 'puuid-blue-1', team: 'Blue' },
              weapon: { name: 'Vandal' },
            },
          ],
          rounds: [
            {
              id: 0,
              winning_team: 'Red',
              result: 'Bomb detonated',
              plant: { player: { puuid: 'puuid-astra-1', team: 'Red' }, site: 'A' },
            },
          ],
        },
      }),
      'br',
    );

    const { provider } = setupStoredFullAccount();
    const getMatchDetailMock = vi.fn().mockResolvedValue(mappedDetail);
    provider.getMatchDetail = getMatchDetailMock;
    const findMatchByIdMock = vi.fn().mockImplementation((id: string) =>
      Promise.resolve(
        id === MATCH_UUID_1 ? { matchId: MATCH_UUID_1, region: 'br', mapName: 'Ascent' } : null,
      ),
    );
    overrideMock('@/db/repositories/matches.repo', () => ({
      findMatchById: findMatchByIdMock,
      getRecentMatchPlayerStats: vi.fn().mockResolvedValue([]),
      getMatchPlayerStatsSince: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesWithPartyData: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesForAnalytics: vi.fn().mockResolvedValue([]),
      getOldestCompetitiveMatchPlayedAt: vi.fn().mockResolvedValue(null),
      getLatestCompetitiveMatch: vi.fn().mockResolvedValue(null),
      upsertMatchesAndStats: vi.fn(),
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');

    // 1. Anti-proxy: matchId fora do DB -> isError=true, 0 chamadas ao provider
    const unknownRes = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_match_detail',
        arguments: { region: 'br', matchId: MATCH_UUID_2 },
      },
    });
    expect(getMatchDetailMock).not.toHaveBeenCalled();
    if (unknownRes.kind === 'response') {
      const toolResult = (unknownRes.body as RpcBody).result as {
        isError: boolean;
        content: { text: string }[];
      };
      expect(toolResult.isError).toBe(true);
      expect(toolResult.content[0]?.text).toContain('valorant_match_history');
    }

    // 2. Com name+tag atual (AstraPlayer#BR1, nick mudou de OldAstraNick#BR1) -> fallback leve via DB puuid!
    const withPerspective = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'valorant_match_detail',
        arguments: {
          region: 'br',
          matchId: MATCH_UUID_1,
          name: 'AstraPlayer',
          tag: 'BR1',
        },
      },
    });
    expect(getMatchDetailMock).toHaveBeenCalledTimes(1);
    expect(provider.getAccountByRiotId).not.toHaveBeenCalled();
    if (withPerspective.kind === 'response') {
      const toolResult = (withPerspective.body as RpcBody).result as {
        isError: boolean;
        content: { text: string }[];
        structuredContent: {
          perspective: { found: boolean; team: string; result: string; scoreLine: string };
          player: { riotId: string; tierName: string; kd: number; economy: { avgLoadoutValue: number } };
          teammates: Array<{ riotId: string; inSameParty: boolean | null }>;
          opponents: Array<{ riotId: string }>;
          roundsIncluded: boolean;
          rounds: Array<{
            roundNumber: number;
            plant: { site: string } | null;
            firstBlood: { weapon: string } | null;
            targetPlayerKills: number | null;
          }>;
        };
      };
      expect(toolResult.isError).toBe(false);
      const data = toolResult.structuredContent;
      expect(data.perspective).toMatchObject({
        found: true,
        team: 'Red',
        result: 'win',
        scoreLine: '13-7',
      });
      expect(data.player.riotId).toBe('OldAstraNick#BR1');
      expect(data.player.tierName).toBe('Diamond 1');
      expect(data.player.kd).toBe(2);
      expect(data.player.economy.avgLoadoutValue).toBe(4200);
      expect(data.teammates).toHaveLength(4);
      expect(data.teammates.find((t) => t.riotId === 'PartyMate#BR2')?.inSameParty).toBe(true);
      expect(data.teammates.find((t) => t.riotId === 'RedSolo3#BR3')?.inSameParty).toBe(false);
      expect(data.opponents).toHaveLength(5);
      expect(data.roundsIncluded).toBe(true);
      expect(data.rounds[0]?.plant?.site).toBe('A');
      expect(data.rounds[0]?.firstBlood?.weapon).toBe('Vandal');
      expect(data.rounds[0]?.targetPlayerKills).toBe(1);

      // Privacidade: nenhum puuid ou partyId cru pode vazar no JSON retornado
      const serialized = toolResult.content[0]!.text;
      expect(serialized).not.toContain('puuid-astra-1');
      expect(serialized).not.toContain('puuid-red-2');
      expect(serialized).not.toContain('party-secret-xyz');
      expect(serialized).not.toContain('"puuid"');
      expect(serialized).not.toContain('"partyId"');
    }

    // 3. Sem name/tag/puuid + includeRounds=false
    const noPerspective = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'valorant_match_detail',
        arguments: { region: 'br', matchId: MATCH_UUID_1, includeRounds: false },
      },
    });
    if (noPerspective.kind === 'response') {
      const data = (
        (noPerspective.body as RpcBody).result as {
          structuredContent: {
            perspective: unknown;
            player: unknown;
            playersByTeam: { Red: unknown[]; Blue: unknown[] };
            roundsIncluded: boolean;
            rounds: unknown[];
          };
        }
      ).structuredContent;
      expect(data.perspective).toBeNull();
      expect(data.player).toBeNull();
      expect(data.playersByTeam.Red).toHaveLength(5);
      expect(data.playersByTeam.Blue).toHaveLength(5);
      expect(data.roundsIncluded).toBe(false);
      expect(data.rounds).toEqual([]);
    }

    // 4. Jogador ausente na partida -> perspective.found = false
    overrideMock('@/db/repositories/accounts.repo', () => ({
      findAccountByLookup: vi.fn().mockResolvedValue(null),
      upsertAccount: vi.fn(),
      touchAccountManualSyncAt: vi.fn(),
    }));
    const notInMatch = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'valorant_match_detail',
        arguments: {
          region: 'br',
          matchId: MATCH_UUID_1,
          name: 'OtherGuy',
          tag: '999',
        },
      },
    });
    if (notInMatch.kind === 'response') {
      const data = (
        (notInMatch.body as RpcBody).result as {
          structuredContent: { perspective: { found: boolean; note: string } };
        }
      ).structuredContent;
      expect(data.perspective.found).toBe(false);
      expect(data.perspective.note).toContain('não encontrado');
    }
  });

  it('valida tipos number, boolean, array e name sem tag em pt-BR', async () => {
    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');

    const badNumber = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_player_overview',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1', windowSize: 'vinte' },
      },
    });
    if (badNumber.kind === 'response') {
      const text = ((badNumber.body as RpcBody).result as { content: { text: string }[] })
        .content[0]!.text;
      expect(text).toContain('número válido');
    }

    const badBool = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'valorant_match_history',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1', onlyToday: 'sim' },
      },
    });
    if (badBool.kind === 'response') {
      const text = ((badBool.body as RpcBody).result as { content: { text: string }[] })
        .content[0]!.text;
      expect(text).toContain('booleano');
    }

    const badArray = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'valorant_player_analytics',
        arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1', sections: 'maps' },
      },
    });
    if (badArray.kind === 'response') {
      const text = ((badArray.body as RpcBody).result as { content: { text: string }[] })
        .content[0]!.text;
      expect(text).toContain('lista válida');
    }

    const nameWithoutTag = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'valorant_match_detail',
        arguments: { region: 'br', matchId: MATCH_UUID_1, name: 'AstraPlayer' },
      },
    });
    if (nameWithoutTag.kind === 'response') {
      const res = (nameWithoutTag.body as RpcBody).result as {
        isError: boolean;
        content: { text: string }[];
      };
      expect(res.isError).toBe(true);
      expect(res.content[0]?.text).toContain('Informe name e tag juntos');
    }
  });

  it('COTA CRITICA: valorant_match_detail roda sob category=detail (10/min por IP) preservando reserva de profile', async () => {
    const { consumeHenrikGlobalQuota, getHenrikQuotaContext } = await import(
      '@/services/rate-limit.service'
    );
    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');

    const observedDetailCategories: Array<string | undefined> = [];
    const observedProfileCategories: Array<string | undefined> = [];

    const provider: ValorantDataProvider = {
      name: 'henrikdev',
      getAccountByRiotId: vi.fn().mockImplementation(async () => {
        observedProfileCategories.push(getHenrikQuotaContext()?.category);
        const quota = await consumeHenrikGlobalQuota();
        if (!quota.allowed) {
          throw new ProviderError('LOCAL_QUOTA_EXCEEDED', 'Quota exceeded', {
            statusCode: 429,
            retryAfterSec: quota.retryAfterSec,
          });
        }
        return makeAccountProfile();
      }),
      getAccountByPuuid: vi.fn().mockResolvedValue(makeAccountProfile()),
      getCurrentMmr: vi.fn().mockImplementation(async () => {
        observedProfileCategories.push(getHenrikQuotaContext()?.category);
        const quota = await consumeHenrikGlobalQuota();
        if (!quota.allowed) {
          throw new ProviderError('LOCAL_QUOTA_EXCEEDED', 'Quota exceeded', {
            statusCode: 429,
            retryAfterSec: quota.retryAfterSec,
          });
        }
        return makeMmrSnapshot();
      }),
      getMmrHistory: vi.fn().mockResolvedValue([]),
      getRecentMatches: vi.fn().mockResolvedValue([]),
      getStoredMmrHistory: vi.fn().mockResolvedValue([]),
      getMatchDetail: vi.fn().mockImplementation(async ({ matchId }: { matchId: string }) => {
        observedDetailCategories.push(getHenrikQuotaContext()?.category);
        const quota = await consumeHenrikGlobalQuota();
        if (!quota.allowed) {
          throw new ProviderError('LOCAL_QUOTA_EXCEEDED', 'Quota exceeded', {
            statusCode: 429,
            retryAfterSec: quota.retryAfterSec,
          });
        }
        return {
          matchId,
          region: 'br' as const,
          available: true,
          isIncomplete: false,
          mapName: 'Ascent',
          roundsPlayed: 20,
          teams: [
            { team: 'Red' as const, won: true, roundsWon: 13, roundsLost: 7 },
            { team: 'Blue' as const, won: false, roundsWon: 7, roundsLost: 13 },
          ],
          players: [],
          rounds: [],
        };
      }),
    };

    const staleAccount = makeDbAccountRow({
      lastSyncedAt: new Date('2026-12-23T10:00:00.000Z'),
    });

    overrideMock('@/providers/factory', () => ({ selectValorantProvider: () => provider }));
    overrideMock('@/db/repositories/accounts.repo', () => ({
      findAccountByLookup: vi.fn().mockResolvedValue(staleAccount),
      upsertAccount: vi.fn().mockResolvedValue(staleAccount),
      touchAccountManualSyncAt: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/matches.repo', () => ({
      findMatchById: vi.fn().mockImplementation((id: string) =>
        Promise.resolve({ matchId: id, region: 'br', mapName: 'Ascent' }),
      ),
      getRecentMatchPlayerStats: vi.fn().mockResolvedValue([]),
      getMatchPlayerStatsSince: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesWithPartyData: vi.fn().mockResolvedValue([]),
      getCompetitiveMatchesForAnalytics: vi.fn().mockResolvedValue([]),
      getOldestCompetitiveMatchPlayedAt: vi.fn().mockResolvedValue(null),
      getLatestCompetitiveMatch: vi.fn().mockResolvedValue(null),
      upsertMatchesAndStats: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/mmr.repo', () => ({
      getRecentMmrEvents: vi.fn().mockResolvedValue([]),
      getMmrEventsSince: vi.fn().mockResolvedValue([]),
      getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
      upsertMmrEvents: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/locks.repo', () => ({
      acquireDbSyncLock: vi.fn().mockResolvedValue(true),
      releaseDbSyncLock: vi.fn().mockResolvedValue(undefined),
      consumeDbRateLimit: vi.fn().mockResolvedValue(null),
      consumeDbHenrikQuota: vi.fn().mockResolvedValue(null),
      getDbProviderHealth: vi.fn().mockResolvedValue(null),
      upsertDbProviderHealth: vi.fn().mockResolvedValue(undefined),
    }));
    overrideMock('@/db/repositories/snapshots.repo', () => ({
      upsertDailySnapshot: vi.fn().mockResolvedValue(undefined),
    }));

    const clientIp = '203.0.113.77';

    // 10 chamadas distintas de valorant_match_detail passam (teto por IP de detail = 10/min)
    for (let i = 1; i <= 10; i++) {
      const uuid = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
      const ok = await handleMcpJsonRpcRequest(
        {
          jsonrpc: '2.0',
          id: i,
          method: 'tools/call',
          params: { name: 'valorant_match_detail', arguments: { region: 'br', matchId: uuid } },
        },
        { clientIp },
      );
      expect(ok.kind).toBe('response');
      if (ok.kind === 'response') {
        expect(((ok.body as RpcBody).result as { isError: boolean }).isError).toBe(false);
      }
    }

    // 11ª chamada de valorant_match_detail do mesmo IP é barrada pelo teto de 10/min de detail
    const blockedDetail = await handleMcpJsonRpcRequest(
      {
        jsonrpc: '2.0',
        id: 11,
        method: 'tools/call',
        params: {
          name: 'valorant_match_detail',
          arguments: { region: 'br', matchId: '00000000-0000-4000-8000-000000000011' },
        },
      },
      { clientIp },
    );
    expect(blockedDetail.kind).toBe('response');
    if (blockedDetail.kind === 'response') {
      const res = (blockedDetail.body as RpcBody).result as {
        isError: boolean;
        content: { text: string }[];
      };
      expect(res.isError).toBe(true);
      expect(res.content[0]?.text).toContain('Limite temporário de consultas');
    }

    // Enquanto isso, valorant_player_overview (category=profile, teto 15/min por IP) AINDA consegue sincronizar usando a reserva!
    const profileAllowed = await handleMcpJsonRpcRequest(
      {
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: {
          name: 'valorant_player_overview',
          arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1', sync: 'auto' },
        },
      },
      { clientIp },
    );
    expect(profileAllowed.kind).toBe('response');
    if (profileAllowed.kind === 'response') {
      const res = (profileAllowed.body as RpcBody).result as {
        isError: boolean;
        structuredContent: { meta: { dataSource: string; stale: boolean } };
      };
      expect(res.isError).toBe(false);
      expect(res.structuredContent.meta.dataSource).toBe('synced');
      expect(res.structuredContent.meta.stale).toBe(false);
    }

    expect(observedDetailCategories.every((c) => c === 'detail')).toBe(true);
    expect(observedDetailCategories.length).toBe(11);
    expect(observedProfileCategories.every((c) => c === 'profile')).toBe(true);
    expect(observedProfileCategories.length).toBeGreaterThanOrEqual(1);
  });

  it('falha de leitura do banco marca syncStatus=stale e staleReason em overview, analytics e history', async () => {
    setupStoredFullAccount();
    overrideMock('@/db/repositories/matches.repo', () => ({
      getRecentMatchPlayerStats: vi.fn().mockRejectedValue(new Error('db read timeout')),
      getMatchPlayerStatsSince: vi.fn().mockRejectedValue(new Error('db read timeout')),
      getCompetitiveMatchesWithPartyData: vi.fn().mockRejectedValue(new Error('db read timeout')),
      getCompetitiveMatchesForAnalytics: vi.fn().mockRejectedValue(new Error('db read timeout')),
      getOldestCompetitiveMatchPlayedAt: vi.fn().mockResolvedValue(null),
      getLatestCompetitiveMatch: vi.fn().mockResolvedValue(null),
      upsertMatchesAndStats: vi.fn(),
      findMatchById: vi.fn().mockResolvedValue(null),
    }));
    overrideMock('@/db/repositories/mmr.repo', () => ({
      getRecentMmrEvents: vi.fn().mockRejectedValue(new Error('db mmr timeout')),
      getMmrEventsSince: vi.fn().mockRejectedValue(new Error('db mmr timeout')),
      getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
      upsertMmrEvents: vi.fn(),
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');

    for (const toolName of [
      'valorant_player_overview',
      'valorant_player_analytics',
      'valorant_player_insights',
      'valorant_match_history',
    ]) {
      const res = await handleMcpJsonRpcRequest({
        jsonrpc: '2.0',
        id: toolName,
        method: 'tools/call',
        params: {
          name: toolName,
          arguments: { region: 'br', name: 'AstraPlayer', tag: 'BR1', sync: 'auto' },
        },
      });
      expect(res.kind).toBe('response');
      if (res.kind === 'response') {
        const result = (res.body as RpcBody).result as {
          isError: boolean;
          structuredContent: {
            meta: { syncStatus: string; stale: boolean; staleReason: string | null };
          };
        };
        expect(result.isError).toBe(false);
        expect(result.structuredContent.meta.syncStatus).toBe('stale');
        expect(result.structuredContent.meta.stale).toBe(true);
        expect(result.structuredContent.meta.staleReason).toContain(
          'Falha ao ler histórico salvo no banco',
        );
      }
    }
  });

  it('rrHistoryLimit=60 busca e retorna 60 pontos de RR mesmo com windowSize=20', async () => {
    const sixtyEvents: MmrEvent[] = Array.from({ length: 60 }, (_, idx) => {
      const ts = new Date(Date.UTC(2026, 11, 23, 14, 0, 0) - idx * 3600 * 1000).toISOString();
      return makeStoredEvent(
        `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
        ts,
        1500 + (60 - idx),
        15,
      );
    });
    setupStoredFullAccount({ events: sixtyEvents });
    const getRecentMmrEventsMock = vi
      .fn()
      .mockImplementation((_puuid: string, limit: number) =>
        Promise.resolve(sixtyEvents.slice(0, limit)),
      );
    overrideMock('@/db/repositories/mmr.repo', () => ({
      getRecentMmrEvents: getRecentMmrEventsMock,
      getMmrEventsSince: vi.fn().mockResolvedValue(sixtyEvents.slice(0, 10)),
      getMmrEventsByMatchIds: vi.fn().mockResolvedValue([]),
      upsertMmrEvents: vi.fn(),
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');
    const res = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_player_overview',
        arguments: {
          region: 'br',
          name: 'AstraPlayer',
          tag: 'BR1',
          windowSize: 20,
          sections: ['rr_history'],
          rrHistoryLimit: 60,
          sync: 'cache_only',
        },
      },
    });

    expect(getRecentMmrEventsMock).toHaveBeenCalledWith('puuid-astra-1', 60);
    expect(res.kind).toBe('response');
    if (res.kind === 'response') {
      const result = (res.body as RpcBody).result as {
        isError: boolean;
        structuredContent: { rrHistory: unknown[] };
      };
      expect(result.isError).toBe(false);
      expect(result.structuredContent.rrHistory).toHaveLength(60);
    }
  });

  it('sync=cache_only funciona sem HENRIK_API_KEY (nao chama selectValorantProvider)', async () => {
    setupStoredFullAccount();
    const selectProviderSpy = vi.fn().mockImplementation(() => {
      throw new Error('HENRIK_API_KEY ausente');
    });
    overrideMock('@/providers/factory', () => ({
      selectValorantProvider: selectProviderSpy,
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');
    const res = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_player_overview',
        arguments: {
          region: 'br',
          name: 'AstraPlayer',
          tag: 'BR1',
          sync: 'cache_only',
        },
      },
    });

    expect(selectProviderSpy).not.toHaveBeenCalled();
    expect(res.kind).toBe('response');
    if (res.kind === 'response') {
      const result = (res.body as RpcBody).result as { isError: boolean };
      expect(result.isError).toBe(false);
    }
  });

  it('recusa parametros desconhecidos (.strict), queue invalido e numero decimal em pt-BR', async () => {
    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');

    const unknownKey = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'valorant_match_history',
        arguments: {
          region: 'br',
          name: 'AstraPlayer',
          tag: 'BR1',
          onlytoday: true,
        },
      },
    });
    if (unknownKey.kind === 'response') {
      const res = (unknownKey.body as RpcBody).result as {
        isError: boolean;
        content: { text: string }[];
      };
      expect(res.isError).toBe(true);
      expect(res.content[0]?.text).toContain('Parâmetro desconhecido: onlytoday');
    }

    const badQueue = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'valorant_match_history',
        arguments: {
          region: 'br',
          name: 'AstraPlayer',
          tag: 'BR1',
          queue: 'deathmatch',
        },
      },
    });
    if (badQueue.kind === 'response') {
      const res = (badQueue.body as RpcBody).result as {
        isError: boolean;
        content: { text: string }[];
      };
      expect(res.isError).toBe(true);
      expect(res.content[0]?.text).toContain('Fila inválida');
      expect(res.content[0]?.text).not.toContain('Invalid option');
    }

    const decimalNumber = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'valorant_player_overview',
        arguments: {
          region: 'br',
          name: 'AstraPlayer',
          tag: 'BR1',
          windowSize: 5.5,
        },
      },
    });
    if (decimalNumber.kind === 'response') {
      const res = (decimalNumber.body as RpcBody).result as {
        isError: boolean;
        content: { text: string }[];
      };
      expect(res.isError).toBe(true);
      expect(res.content[0]?.text).toContain('número inteiro');
    }
  });

  it('valorant_player_insights retorna todas as 5 seções, filtra sections, respeita cache_only e valida .strict()', async () => {
    setupStoredFullAccount();
    const selectProviderSpy = vi.fn().mockImplementation(() => {
      throw new Error('HENRIK_API_KEY ausente');
    });
    overrideMock('@/providers/factory', () => ({
      selectValorantProvider: selectProviderSpy,
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');

    // 1. Todas as 5 seções em cache_only (sem exigir HENRIK_API_KEY)
    const fullRes = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 'insights-full',
      method: 'tools/call',
      params: {
        name: 'valorant_player_insights',
        arguments: {
          region: 'br',
          name: 'AstraPlayer',
          tag: 'BR1',
          sync: 'cache_only',
        },
      },
    });
    expect(selectProviderSpy).not.toHaveBeenCalled();
    expect(fullRes.kind).toBe('response');
    if (fullRes.kind === 'response') {
      const res = (fullRes.body as RpcBody).result as {
        isError: boolean;
        structuredContent: Record<string, unknown>;
      };
      expect(res.isError).toBe(false);
      expect(res.structuredContent.sessionFatigue).toBeDefined();
      expect(res.structuredContent.poolPlan).toBeDefined();
      expect(res.structuredContent.playstyleDiagnosis).toBeDefined();
      expect(res.structuredContent.consistencyImpact).toBeDefined();
      expect(res.structuredContent.recentDrivers).toBeDefined();
    }

    // 2. Filtro de sections
    const filteredRes = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 'insights-filtered',
      method: 'tools/call',
      params: {
        name: 'valorant_player_insights',
        arguments: {
          region: 'br',
          name: 'AstraPlayer',
          tag: 'BR1',
          sections: ['session_fatigue', 'recent_drivers'],
          sync: 'cache_only',
        },
      },
    });
    expect(filteredRes.kind).toBe('response');
    if (filteredRes.kind === 'response') {
      const res = (filteredRes.body as RpcBody).result as {
        isError: boolean;
        structuredContent: Record<string, unknown>;
      };
      expect(res.isError).toBe(false);
      expect(res.structuredContent.sessionFatigue).toBeDefined();
      expect(res.structuredContent.recentDrivers).toBeDefined();
      expect(res.structuredContent.poolPlan).toBeUndefined();
      expect(res.structuredContent.playstyleDiagnosis).toBeUndefined();
      expect(res.structuredContent.consistencyImpact).toBeUndefined();
    }

    // 3. Rejeita parâmetro desconhecido (.strict)
    const strictRes = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 'insights-strict',
      method: 'tools/call',
      params: {
        name: 'valorant_player_insights',
        arguments: {
          region: 'br',
          name: 'AstraPlayer',
          tag: 'BR1',
          foo: 'bar',
        },
      },
    });
    expect(strictRes.kind).toBe('response');
    if (strictRes.kind === 'response') {
      const res = (strictRes.body as RpcBody).result as {
        isError: boolean;
        content: { text: string }[];
      };
      expect(res.isError).toBe(true);
      expect(res.content[0]?.text).toContain('Parâmetro desconhecido: foo');
    }
  });

  it('valorant_player_insights marca stale=true quando getMmrEventsByMatchIds falha no banco', async () => {
    const match = makeStoredMatch('m-mmr-fail', '2026-12-22T20:00:00.000Z');
    setupStoredFullAccount({ matches: [match], events: [] });
    overrideMock('@/db/repositories/mmr.repo', () => ({
      getRecentMmrEvents: vi.fn().mockResolvedValue([]),
      getMmrEventsSince: vi.fn().mockResolvedValue([]),
      getMmrEventsByMatchIds: vi.fn().mockRejectedValue(new Error('mmr lookup timeout')),
      upsertMmrEvents: vi.fn(),
    }));

    const { handleMcpJsonRpcRequest } = await import('@/server/mcp/server');
    const res = await handleMcpJsonRpcRequest({
      jsonrpc: '2.0',
      id: 'insights-mmr-fail',
      method: 'tools/call',
      params: {
        name: 'valorant_player_insights',
        arguments: {
          region: 'br',
          name: 'AstraPlayer',
          tag: 'BR1',
          sync: 'cache_only',
        },
      },
    });

    expect(res.kind).toBe('response');
    if (res.kind === 'response') {
      const result = (res.body as RpcBody).result as {
        isError: boolean;
        structuredContent: {
          meta: { syncStatus: string; stale: boolean; staleReason: string | null };
        };
      };
      expect(result.isError).toBe(false);
      expect(result.structuredContent.meta.syncStatus).toBe('stale');
      expect(result.structuredContent.meta.stale).toBe(true);
      expect(result.structuredContent.meta.staleReason).toContain(
        'Falha ao ler histórico salvo no banco',
      );
    }
  });
});
