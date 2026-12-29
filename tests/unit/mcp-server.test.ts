import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/app/api/mcp/route';
import '@/providers/mock/provider';
import '@/server/mcp/server';
import type { AccountRow } from '@/db/schema';
import type { AccountProfile, MatchPlayerRecord, MmrEvent, MmrSnapshot } from '@/domain/types';
import { ProviderError, type ValorantDataProvider } from '@/providers/types';
import { resetCircuitBreakerForTests } from '@/services/circuit-breaker.service';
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
      expect(tools.map((t) => t.name)).toEqual(['valorant_weekly_report']);
      expect(tools[0]?.inputSchema.required).toEqual(['region', 'name', 'tag']);
      expect(tools[0]?.annotations).toEqual({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      });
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
