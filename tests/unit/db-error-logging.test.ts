import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractSafeDbErrorMeta } from '@/lib/logger';

const mocks = vi.hoisted(() => ({
  findAccountByLookup: vi.fn(),
  touchAccountManualSyncAt: vi.fn().mockResolvedValue(undefined),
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
  getDbProviderHealth: vi.fn(),
  upsertDbProviderHealth: vi.fn(),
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
  getDbProviderHealth: mocks.getDbProviderHealth,
  upsertDbProviderHealth: mocks.upsertDbProviderHealth,
}));

vi.mock('@/providers/factory', () => ({
  selectValorantProvider: mocks.selectValorantProvider,
}));

import { forceSyncPlayerDashboard, getPlayerDashboard } from '@/services/player-dashboard.service';
import { syncPlayerAccount } from '@/services/player-sync.service';

const SENSITIVE_TEXT = 'SecretMate#BR1 puuid-terceiro-999 SELECT party_members FROM match_player_stats';

function makeWrappedPgError(code: string): Error {
  const cause = Object.assign(new Error(`column "party_members" does not exist: ${SENSITIVE_TEXT}`), {
    code,
  });
  return new Error(`Failed query: ${SENSITIVE_TEXT}`, { cause });
}

function makeDbAccount(name: string, tag: string) {
  return {
    puuid: `puuid-${name.toLowerCase()}`,
    region: 'br',
    platform: 'pc',
    gameName: name,
    tagLine: tag,
    normalizedName: name.toLowerCase(),
    normalizedTag: tag.toLowerCase(),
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
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('extractSafeDbErrorMeta', () => {
  it('lê código direto e código embrulhado em cause.code sem incluir mensagem nem cause', () => {
    const direct = Object.assign(new Error(SENSITIVE_TEXT), { code: '23505' });
    const wrapped = makeWrappedPgError('42703');

    const directMeta = extractSafeDbErrorMeta(direct);
    const wrappedMeta = extractSafeDbErrorMeta(wrapped);

    expect(directMeta).toEqual({ errorName: 'Error', pgCode: '23505' });
    expect(wrappedMeta).toEqual({ errorName: 'Error', pgCode: '42703' });
    expect(JSON.stringify(wrappedMeta)).not.toContain('SecretMate');
    expect(JSON.stringify(wrappedMeta)).not.toContain('puuid-terceiro-999');
    expect(JSON.stringify(wrappedMeta)).not.toContain('Failed query');
  });
});

describe('logging seguro de erros embrulhados (cause.code = 42703)', () => {
  it('getPlayerDashboard registra código 42703 sem vazar mensagem quando leituras de partidas falham', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mocks.selectValorantProvider.mockReturnValue({ name: 'henrikdev' });
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount('ErrDash', 'BR1'));
    mocks.getRecentMmrEvents.mockResolvedValue([]);
    mocks.getMmrEventsSince.mockResolvedValue([]);
    mocks.getRecentMatchPlayerStats.mockRejectedValue(makeWrappedPgError('42703'));
    mocks.getCompetitiveMatchesWithPartyData.mockRejectedValue(makeWrappedPgError('42703'));

    const res = await getPlayerDashboard({
      region: 'br',
      name: 'ErrDash',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
    });

    expect(res.dto.recentMatches).toEqual([]);
    expect(res.dto.partyStats.analyzedMatchesCount).toBe(0);

    const logs = warnSpy.mock.calls.map(([line]) => JSON.parse(String(line)));
    const recentLog = logs.find((l) => l.event === 'db_read_recent_matches_failed');
    const partyLog = logs.find((l) => l.event === 'db_read_party_matches_failed');

    expect(recentLog?.meta).toMatchObject({ source: 'dashboard', errorName: 'Error', pgCode: '42703' });
    expect(partyLog?.meta).toMatchObject({ source: 'dashboard', errorName: 'Error', pgCode: '42703' });

    const serialized = warnSpy.mock.calls.map(([line]) => String(line)).join('\n');
    expect(serialized).not.toContain('SecretMate');
    expect(serialized).not.toContain('puuid-terceiro-999');
    expect(serialized).not.toContain('Failed query');
  });

  it('forceSyncPlayerDashboard registra código 42703 sem vazar mensagem na leitura de grupo pós-sync e no fallback', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mocks.getDbProviderHealth.mockResolvedValue(null);
    mocks.upsertDbProviderHealth.mockResolvedValue(undefined);
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount('ErrForce', 'BR1'));
    mocks.getDbProviderHealth.mockResolvedValue(null);
    mocks.upsertDbProviderHealth.mockResolvedValue(undefined);
    mocks.acquireDbSyncLock.mockResolvedValue(true);
    mocks.releaseDbSyncLock.mockResolvedValue(undefined);
    mocks.upsertAccount.mockResolvedValue(undefined);
    mocks.upsertMmrEvents.mockResolvedValue(undefined);
    mocks.upsertMatchesAndStats.mockResolvedValue(undefined);
    mocks.upsertDailySnapshot.mockResolvedValue(undefined);
    mocks.getMmrEventsSince.mockResolvedValue([]);

    // 1) Pós-sync: provider ok, mas getCompetitiveMatchesWithPartyData falha com 42703
    mocks.selectValorantProvider.mockReturnValue({
      name: 'henrikdev',
      getCurrentMmr: vi.fn().mockResolvedValue({
        currentTierId: 22,
        currentTierName: 'Ascendant 2',
        currentRr: 50,
        currentElo: 1950,
        lastRrChange: 20,
        peakTierId: null,
        peakTierName: null,
        peakSeasonShort: null,
      }),
      getMmrHistory: vi.fn().mockResolvedValue([]),
      getRecentMatches: vi.fn().mockResolvedValue([]),
    });
    mocks.getCompetitiveMatchesWithPartyData.mockRejectedValueOnce(makeWrappedPgError('42703'));

    const syncedRes = await forceSyncPlayerDashboard({
      region: 'br',
      name: 'ErrForce',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      limit: 20,
    });
    expect(syncedRes.status).toBe('ok');

    // 2) Fallback: provider falha e leituras do DB falham com 42703
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount('ErrFallback', 'BR2'));
    mocks.selectValorantProvider.mockReturnValue({
      name: 'henrikdev',
      getCurrentMmr: vi.fn().mockRejectedValue(new Error('upstream down')),
      getMmrHistory: vi.fn().mockRejectedValue(new Error('upstream down')),
      getRecentMatches: vi.fn().mockRejectedValue(new Error('upstream down')),
    });
    mocks.getRecentMmrEvents.mockResolvedValue([]);
    mocks.getRecentMatchPlayerStats.mockRejectedValueOnce(makeWrappedPgError('42703'));
    mocks.getCompetitiveMatchesWithPartyData.mockRejectedValueOnce(makeWrappedPgError('42703'));

    const fallbackRes = await forceSyncPlayerDashboard({
      region: 'br',
      name: 'ErrFallback',
      tag: 'BR2',
      timezone: 'America/Sao_Paulo',
      limit: 20,
    });
    expect(fallbackRes.status).toBe('ok');
    if (fallbackRes.status === 'ok') {
      expect(fallbackRes.dto.recentMatches).toEqual([]);
      expect(fallbackRes.dto.partyStats.analyzedMatchesCount).toBe(0);
    }

    const logs = warnSpy.mock.calls.map(([line]) => JSON.parse(String(line)));
    expect(
      logs.find((l) => l.event === 'db_read_party_matches_failed' && l.meta?.source === 'force_sync')?.meta,
    ).toMatchObject({ errorName: 'Error', pgCode: '42703' });
    expect(
      logs.find((l) => l.event === 'db_read_recent_matches_failed' && l.meta?.source === 'force_sync_fallback')?.meta,
    ).toMatchObject({ errorName: 'Error', pgCode: '42703' });
    expect(
      logs.find((l) => l.event === 'db_read_party_matches_failed' && l.meta?.source === 'force_sync_fallback')?.meta,
    ).toMatchObject({ errorName: 'Error', pgCode: '42703' });

    const serialized = warnSpy.mock.calls.map(([line]) => String(line)).join('\n');
    expect(serialized).not.toContain('SecretMate');
    expect(serialized).not.toContain('puuid-terceiro-999');
    expect(serialized).not.toContain('Failed query');
  });

  it('syncPlayerAccount registra pgCode 42703 de err.cause.code sem vazar mensagem no upsert de partidas', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mocks.getDbProviderHealth.mockResolvedValue(null);
    mocks.upsertDbProviderHealth.mockResolvedValue(undefined);
    mocks.acquireDbSyncLock.mockResolvedValue(true);
    mocks.releaseDbSyncLock.mockResolvedValue(undefined);
    mocks.upsertAccount.mockResolvedValue(undefined);
    mocks.upsertMmrEvents.mockResolvedValue(undefined);
    mocks.upsertMatchesAndStats.mockRejectedValue(makeWrappedPgError('42703'));
    mocks.upsertDailySnapshot.mockResolvedValue(undefined);
    mocks.getMmrEventsSince.mockResolvedValue([]);

    await syncPlayerAccount({
      provider: {
        name: 'henrikdev',
        getAccountByPuuid: vi.fn(),
        getAccountByRiotId: vi.fn().mockResolvedValue({
          puuid: 'puuid-sync-err',
          region: 'br',
          platform: 'pc',
          gameName: 'ErrSync',
          tagLine: 'BR1',
          accountLevel: 50,
          cardSmallUrl: null,
          cardWideUrl: null,
        }),
        getCurrentMmr: vi.fn().mockResolvedValue({
          currentTierId: 20,
          currentTierName: 'Diamond 3',
          currentRr: 10,
          currentElo: 1710,
          lastRrChange: 15,
          peakTierId: null,
          peakTierName: null,
          peakSeasonShort: null,
        }),
        getMmrHistory: vi.fn().mockResolvedValue([]),
        getRecentMatches: vi.fn().mockResolvedValue([]),
      },
      region: 'br',
      platform: 'pc',
      name: 'ErrSync',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      isManualSync: false,
    });

    const logs = warnSpy.mock.calls.map(([line]) => JSON.parse(String(line)));
    const upsertLog = logs.find((l) => l.event === 'db_upsert_matches_failed');

    expect(upsertLog?.meta).toEqual({
      count: 0,
      errorName: 'Error',
      pgCode: '42703',
    });

    const serialized = warnSpy.mock.calls.map(([line]) => String(line)).join('\n');
    expect(serialized).not.toContain('SecretMate');
    expect(serialized).not.toContain('puuid-terceiro-999');
    expect(serialized).not.toContain('Failed query');
  });

  it('syncPlayerAccount registra pgCode de cause.code sem vazar message, SQL nem parâmetros no upsert de conta', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const accountSql = 'INSERT INTO accounts (puuid, game_name, tag_line) VALUES ($1, $2, $3)';
    const accountParams = 'puuid-conta-secreta-777 SecretAccount#BR9';
    const cause = Object.assign(
      new Error(`column "missing_col" does not exist: ${accountSql} -- params: ${accountParams}`),
      { code: '42703' },
    );
    const wrappedErr = new Error(`Failed query: ${accountSql}\nparams: ${accountParams}`, {
      cause,
    });

    mocks.getDbProviderHealth.mockResolvedValue(null);
    mocks.upsertDbProviderHealth.mockResolvedValue(undefined);
    mocks.acquireDbSyncLock.mockResolvedValue(true);
    mocks.releaseDbSyncLock.mockResolvedValue(undefined);
    mocks.upsertAccount.mockRejectedValue(wrappedErr);
    mocks.upsertMmrEvents.mockResolvedValue(undefined);
    mocks.upsertMatchesAndStats.mockResolvedValue(undefined);
    mocks.upsertDailySnapshot.mockResolvedValue(undefined);
    mocks.getMmrEventsSince.mockResolvedValue([]);

    await syncPlayerAccount({
      provider: {
        name: 'henrikdev',
        getAccountByPuuid: vi.fn(),
        getAccountByRiotId: vi.fn().mockResolvedValue({
          puuid: 'puuid-conta-secreta-777',
          region: 'br',
          platform: 'pc',
          gameName: 'SecretAccount',
          tagLine: 'BR9',
          accountLevel: 50,
          cardSmallUrl: null,
          cardWideUrl: null,
        }),
        getCurrentMmr: vi.fn().mockResolvedValue({
          currentTierId: 20,
          currentTierName: 'Diamond 3',
          currentRr: 10,
          currentElo: 1710,
          lastRrChange: 15,
          peakTierId: null,
          peakTierName: null,
          peakSeasonShort: null,
        }),
        getMmrHistory: vi.fn().mockResolvedValue([]),
        getRecentMatches: vi.fn().mockResolvedValue([]),
      },
      region: 'br',
      platform: 'pc',
      name: 'SecretAccount',
      tag: 'BR9',
      timezone: 'America/Sao_Paulo',
      isManualSync: false,
    });

    const logs = warnSpy.mock.calls.map(([line]) => JSON.parse(String(line)));
    const accountLog = logs.find((l) => l.event === 'db_upsert_account_failed');

    expect(accountLog?.meta).toEqual({
      errorName: 'Error',
      pgCode: '42703',
    });

    const serialized = warnSpy.mock.calls.map(([line]) => String(line)).join('\n');
    expect(serialized).not.toContain('Failed query');
    expect(serialized).not.toContain('INSERT INTO accounts');
    expect(serialized).not.toContain('missing_col');
    expect(serialized).not.toContain('puuid-conta-secreta-777');
    expect(serialized).not.toContain('SecretAccount');
    expect(serialized).not.toContain('params:');
  });
});
