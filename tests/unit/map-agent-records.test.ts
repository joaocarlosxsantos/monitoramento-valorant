import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildBestAgentByMap,
  buildPersonalRecords,
  MIN_MATCHES_FOR_BEST_AGENT,
} from '@/domain/map-agent-records';
import type { MatchPlayerRecord, MmrEvent } from '@/domain/types';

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

import { getPlayerDashboard } from '@/services/player-dashboard.service';

function makeMatch(
  id: string,
  startedAt: string,
  overrides: Partial<MatchPlayerRecord> = {},
): MatchPlayerRecord {
  const won = overrides.won ?? true;
  const roundsPlayed = overrides.roundsPlayed ?? 20;
  return {
    matchId: id,
    puuid: 'puuid-rec-1',
    region: 'br',
    platform: 'pc',
    queueId: 'competitive',
    queueName: 'Competitivo',
    seasonId: 'e9a3',
    mapId: null,
    mapName: 'Ascent',
    startedAt,
    durationMs: 1_800_000,
    roundsPlayed,
    teamRedRounds: won ? 13 : 7,
    teamBlueRounds: won ? 7 : 13,
    winningTeam: won ? 'Red' : 'Blue',
    team: 'Red',
    won,
    isDraw: false,
    isRemake: false,
    agentId: null,
    agentName: 'Jett',
    agentIconUrl: null,
    tierIdAtMatch: 22,
    kills: 20,
    deaths: 12,
    assists: 4,
    score: 4400, // 220 ACS em 20 rounds
    headshots: 12,
    bodyshots: 28,
    legshots: 0, // 30% HS
    damageDealt: 3000,
    damageReceived: 2200,
    roundsWon: won ? 13 : 7,
    roundsLost: won ? 7 : 13,
    partyMembers: null,
    roundStats: null,
    ...overrides,
  };
}

function makeMmrEvent(matchId: string, playedAt: string, rrDelta: number): MmrEvent {
  return {
    matchId,
    playedAt,
    seasonId: 'e9a3',
    seasonShort: 'e9a3',
    mapId: null,
    mapName: 'Ascent',
    tierId: 22,
    tierName: 'Ascendant 2',
    rrAfter: 50,
    eloAfter: 1950,
    rrDelta,
    refundedRr: 0,
  };
}

function makeDbAccount() {
  const now = new Date('2026-12-23T18:00:00.000Z');
  return {
    puuid: 'puuid-rec-1',
    region: 'br',
    platform: 'pc',
    gameName: 'RecordPlayer',
    tagLine: 'BR1',
    normalizedName: 'recordplayer',
    normalizedTag: 'br1',
    accountLevel: 140,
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
    lastSyncedAt: now,
    lastManualSyncAt: null,
    lastSyncStatus: 'ok',
    lastSyncError: null,
    createdAt: now,
    updatedAt: now,
  };
}

describe('buildBestAgentByMap', () => {
  it('retorna estrutura vazia quando não há partidas', () => {
    const res = buildBestAgentByMap([]);
    expect(res.analyzedMatchesCount).toBe(0);
    expect(res.minMatches).toBe(MIN_MATCHES_FOR_BEST_AGENT);
    expect(res.byMap).toEqual({});
  });

  it('marca amostra pequena quando nenhum agente atinge 3 partidas no mapa', () => {
    // 4 partidas em Haven, mas 2 com Jett e 2 com Omen -> nenhum agente >= 3
    const matches = [
      makeMatch('h1', '2026-12-20T15:00:00.000Z', { mapName: 'Haven', agentName: 'Jett', won: true }),
      makeMatch('h2', '2026-12-20T16:00:00.000Z', { mapName: 'Haven', agentName: 'Jett', won: true }),
      makeMatch('h3', '2026-12-20T17:00:00.000Z', { mapName: 'Haven', agentName: 'Omen', won: true }),
      makeMatch('h4', '2026-12-20T18:00:00.000Z', { mapName: 'Haven', agentName: 'Omen', won: false }),
    ];

    const res = buildBestAgentByMap(matches);
    expect(res.analyzedMatchesCount).toBe(4);
    expect(res.byMap.Haven).toEqual({
      mapName: 'Haven',
      totalMapMatches: 4,
      bestAgent: null,
      isSmallSample: true,
    });
  });

  it('escolhe melhor agente por vitória % e desempata por ACS', () => {
    // Ascent: Jett 2W-1L (66.7%, ACS 210) vs Sova 2W-1L (66.7%, ACS 260) vs Reyna 3W-0L (100% mas só 2 partidas)
    const matches = [
      // Jett: 3 partidas, 66.7% WR, 210 ACS
      makeMatch('a1', '2026-12-20T10:00:00.000Z', { agentName: 'Jett', won: true, score: 4200, roundsPlayed: 20 }),
      makeMatch('a2', '2026-12-20T11:00:00.000Z', { agentName: 'Jett', won: true, score: 4200, roundsPlayed: 20 }),
      makeMatch('a3', '2026-12-20T12:00:00.000Z', { agentName: 'Jett', won: false, score: 4200, roundsPlayed: 20 }),
      // Sova: 3 partidas, 66.7% WR, 260 ACS -> vence desempate por ACS!
      makeMatch('a4', '2026-12-20T13:00:00.000Z', { agentName: 'Sova', won: true, score: 5200, roundsPlayed: 20 }),
      makeMatch('a5', '2026-12-20T14:00:00.000Z', { agentName: 'Sova', won: true, score: 5200, roundsPlayed: 20 }),
      makeMatch('a6', '2026-12-20T15:00:00.000Z', { agentName: 'Sova', won: false, score: 5200, roundsPlayed: 20 }),
      // Reyna: 2 partidas 100% WR -> ignorada (< 3 partidas)
      makeMatch('a7', '2026-12-20T16:00:00.000Z', { agentName: 'Reyna', won: true, score: 7000, roundsPlayed: 20 }),
      makeMatch('a8', '2026-12-20T17:00:00.000Z', { agentName: 'Reyna', won: true, score: 7000, roundsPlayed: 20 }),
      // Bind: Clove 3W-0L (100% WR, 180 ACS) vs Viper 2W-1L (66.7% WR, 300 ACS) -> Clove vence por WR
      makeMatch('b1', '2026-12-21T10:00:00.000Z', { mapName: 'Bind', agentName: 'Clove', won: true, score: 3600, roundsPlayed: 20 }),
      makeMatch('b2', '2026-12-21T11:00:00.000Z', { mapName: 'Bind', agentName: 'Clove', won: true, score: 3600, roundsPlayed: 20 }),
      makeMatch('b3', '2026-12-21T12:00:00.000Z', { mapName: 'Bind', agentName: 'Clove', won: true, score: 3600, roundsPlayed: 20 }),
      makeMatch('b4', '2026-12-21T13:00:00.000Z', { mapName: 'Bind', agentName: 'Viper', won: true, score: 6000, roundsPlayed: 20 }),
      makeMatch('b5', '2026-12-21T14:00:00.000Z', { mapName: 'Bind', agentName: 'Viper', won: true, score: 6000, roundsPlayed: 20 }),
      makeMatch('b6', '2026-12-21T15:00:00.000Z', { mapName: 'Bind', agentName: 'Viper', won: false, score: 6000, roundsPlayed: 20 }),
    ];

    const res = buildBestAgentByMap(matches);
    expect(res.analyzedMatchesCount).toBe(14);
    expect(res.byMap.Ascent?.isSmallSample).toBe(false);
    expect(res.byMap.Ascent?.bestAgent?.agentName).toBe('Sova');
    expect(res.byMap.Ascent?.bestAgent?.winRate).toBe(66.7);
    expect(res.byMap.Ascent?.bestAgent?.acs).toBe(260);
    expect(res.byMap.Ascent?.bestAgent?.matchesCount).toBe(3);

    expect(res.byMap.Bind?.bestAgent?.agentName).toBe('Clove');
    expect(res.byMap.Bind?.bestAgent?.winRate).toBe(100);
    expect(res.byMap.Bind?.bestAgent?.acs).toBe(180);
  });

  it('ignora remakes (incluindo via mmrEvents), não-competitivas e duplicatas', () => {
    const matches = [
      makeMatch('m1', '2026-12-20T10:00:00.000Z', { agentName: 'Jett', won: true }),
      makeMatch('m1', '2026-12-20T10:00:00.000Z', { agentName: 'Jett', won: true }), // duplicata
      makeMatch('m2', '2026-12-20T11:00:00.000Z', { agentName: 'Jett', won: true }),
      makeMatch('remake-2r', '2026-12-20T12:00:00.000Z', { agentName: 'Jett', roundsPlayed: 2, isRemake: true, won: true }),
      makeMatch('remake-5r-zero', '2026-12-20T13:00:00.000Z', { agentName: 'Jett', roundsPlayed: 5, isRemake: false, won: true }),
      makeMatch('unrated-1', '2026-12-20T14:00:00.000Z', { agentName: 'Jett', queueId: 'unrated', won: true }),
    ];
    const mmrEvents = [
      makeMmrEvent('remake-5r-zero', '2026-12-20T13:00:00.000Z', 0),
    ];

    const res = buildBestAgentByMap(matches, mmrEvents);
    expect(res.analyzedMatchesCount).toBe(2);
    expect(res.byMap.Ascent?.bestAgent).toBeNull();
    expect(res.byMap.Ascent?.isSmallSample).toBe(true);

    // Se uma partida de 5 rounds tiver rrDelta != 0 (surrender), passa a contar como 3ª partida
    const withSurrender = [
      ...matches,
      makeMatch('surrender-5r', '2026-12-20T15:00:00.000Z', {
        agentName: 'Jett',
        roundsPlayed: 5,
        isRemake: true,
        won: false,
      }),
    ];
    const res2 = buildBestAgentByMap(withSurrender, [
      ...mmrEvents,
      makeMmrEvent('surrender-5r', '2026-12-20T15:00:00.000Z', -16),
    ]);
    expect(res2.analyzedMatchesCount).toBe(3);
    expect(res2.byMap.Ascent?.bestAgent?.agentName).toBe('Jett');
    expect(res2.byMap.Ascent?.bestAgent?.matchesCount).toBe(3);
    expect(res2.byMap.Ascent?.bestAgent?.winRate).toBe(66.7);
  });
});

describe('buildPersonalRecords', () => {
  it('retorna todos os recordes nulos quando lista é vazia', () => {
    const res = buildPersonalRecords([], 'America/Sao_Paulo');
    expect(res.analyzedMatchesCount).toBe(0);
    expect(res.mostKills).toBeNull();
    expect(res.highestAcs).toBeNull();
    expect(res.highestHsPct).toBeNull();
    expect(res.longestWinStreak).toBeNull();
  });

  it('calcula os 4 recordes com mapa, agente, data no fuso e exige mín. 10 rounds para HS%', () => {
    const matches = [
      // 9 rounds com 80% HS -> NÃO elegível para maior HS%
      makeMatch('short-hs', '2026-12-20T12:00:00.000Z', {
        mapName: 'Split',
        agentName: 'Reyna',
        roundsPlayed: 9,
        kills: 15,
        score: 2700, // 300 ACS
        headshots: 16,
        bodyshots: 4,
        legshots: 0, // 80% HS
        won: true,
      }),
      // Maior nº de abates (34 kills), 20 rounds, 310 ACS
      makeMatch('high-kills', '2026-12-21T01:30:00.000Z', {
        // 01:30 UTC = 22:30 do dia 20/12 em America/Sao_Paulo
        mapName: 'Ascent',
        agentName: 'Jett',
        roundsPlayed: 22,
        kills: 34,
        score: 6820, // 310 ACS
        headshots: 20,
        bodyshots: 40,
        legshots: 0, // 33.3% HS
        won: true,
      }),
      // Maior ACS (385.0) e empate não quebra sequência
      makeMatch('high-acs', '2026-12-21T15:00:00.000Z', {
        mapName: 'Bind',
        agentName: 'Clove',
        roundsPlayed: 16,
        kills: 28,
        score: 6160, // 385.0 ACS
        headshots: 10,
        bodyshots: 30,
        legshots: 0, // 25% HS
        won: false,
        isDraw: true,
      }),
      // 3ª vitória da sequência + maior HS% elegível (10 rounds, 50% HS)
      makeMatch('high-hs', '2026-12-22T18:00:00.000Z', {
        mapName: 'Haven',
        agentName: 'Chamber',
        roundsPlayed: 10,
        kills: 18,
        score: 3000, // 300 ACS
        headshots: 15,
        bodyshots: 15,
        legshots: 0, // 50% HS
        won: true,
      }),
      // Derrota quebra sequência
      makeMatch('loss-break', '2026-12-23T18:00:00.000Z', {
        mapName: 'Lotus',
        agentName: 'Omen',
        won: false,
      }),
      // Remake com 50 kills -> DEVE ser ignorado!
      makeMatch('remake-fake', '2026-12-24T18:00:00.000Z', {
        mapName: 'Sunset',
        agentName: 'Iso',
        roundsPlayed: 2,
        isRemake: true,
        kills: 50,
        score: 9999,
        headshots: 50,
        bodyshots: 0,
        legshots: 0,
        won: true,
      }),
    ];

    const res = buildPersonalRecords(matches, 'America/Sao_Paulo');
    expect(res.analyzedMatchesCount).toBe(5);

    expect(res.mostKills).toEqual({
      value: 34,
      mapName: 'Ascent',
      agentName: 'Jett',
      playedAt: '2026-12-21T01:30:00.000Z',
      localDate: '2026-12-20',
      matchId: 'high-kills',
    });

    expect(res.highestAcs).toEqual({
      value: 385,
      mapName: 'Bind',
      agentName: 'Clove',
      playedAt: '2026-12-21T15:00:00.000Z',
      localDate: '2026-12-21',
      matchId: 'high-acs',
    });

    expect(res.highestHsPct).toEqual({
      value: 50,
      mapName: 'Haven',
      agentName: 'Chamber',
      playedAt: '2026-12-22T18:00:00.000Z',
      localDate: '2026-12-22',
      matchId: 'high-hs',
    });

    // short-hs (W) -> high-kills (W) -> high-acs (Draw, ignorado) -> high-hs (W) => sequência de 3 vitórias encerrada em high-hs
    expect(res.longestWinStreak).toEqual({
      value: 3,
      mapName: 'Haven',
      agentName: 'Chamber',
      playedAt: '2026-12-22T18:00:00.000Z',
      localDate: '2026-12-22',
      matchId: 'high-hs',
    });
  });

  it('desempata recordes iguais pelo critério secundário e sequência empatada pela mais recente', () => {
    const matches = [
      // Sequência 1: 2 vitórias (dia 10 e 11)
      makeMatch('s1-1', '2026-12-10T15:00:00.000Z', { mapName: 'Ascent', agentName: 'Jett', won: true, kills: 25, score: 4000, roundsPlayed: 20 }),
      makeMatch('s1-2', '2026-12-11T15:00:00.000Z', { mapName: 'Bind', agentName: 'Clove', won: true, kills: 25, score: 5000, roundsPlayed: 20 }),
      // Derrota
      makeMatch('loss', '2026-12-12T15:00:00.000Z', { won: false, kills: 10, score: 2000, roundsPlayed: 20 }),
      // Sequência 2: 2 vitórias (dia 13 e 14) -> mais recente vence o empate
      makeMatch('s2-1', '2026-12-13T15:00:00.000Z', { mapName: 'Lotus', agentName: 'Omen', won: true, kills: 18, score: 3600, roundsPlayed: 20 }),
      makeMatch('s2-2', '2026-12-14T15:00:00.000Z', { mapName: 'Sunset', agentName: 'Cypher', won: true, kills: 19, score: 3800, roundsPlayed: 20 }),
    ];

    const res = buildPersonalRecords(matches, 'America/Sao_Paulo');
    // Empate em 25 kills -> s1-2 tem ACS 250 vs s1-1 ACS 200
    expect(res.mostKills?.matchId).toBe('s1-2');
    // Empate em sequência de 2 vitórias -> s2-2 é mais recente
    expect(res.longestWinStreak).toEqual({
      value: 2,
      mapName: 'Sunset',
      agentName: 'Cypher',
      playedAt: '2026-12-14T15:00:00.000Z',
      localDate: '2026-12-14',
      matchId: 's2-2',
    });
  });

  it('retorna highestHsPct nulo quando todas as partidas têm menos de 10 rounds e longestWinStreak nulo quando só há derrotas', () => {
    const matches = [
      makeMatch('l1', '2026-12-10T15:00:00.000Z', { roundsPlayed: 8, won: false }),
      makeMatch('l2', '2026-12-11T15:00:00.000Z', { roundsPlayed: 9, won: false }),
    ];

    const res = buildPersonalRecords(matches, 'America/Sao_Paulo');
    expect(res.highestHsPct).toBeNull();
    expect(res.longestWinStreak).toBeNull();
    expect(res.mostKills?.value).toBe(20);
  });
});

describe('player-dashboard.service bestAgentByMap e personalRecords integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.selectValorantProvider.mockReturnValue({ name: 'henrikdev' });
    mocks.findAccountByLookup.mockResolvedValue(makeDbAccount());
    mocks.getRecentMmrEvents.mockResolvedValue([]);
    mocks.getMmrEventsSince.mockResolvedValue([]);
    mocks.getMatchPlayerStatsSince.mockResolvedValue([]);
    mocks.getCompetitiveMatchesWithPartyData.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('usa a base completa de analytics (sem limit da tela) e não muda entre limit=20 e limit=40', async () => {
    const analyticsDataset = Array.from({ length: 45 }, (_, i) =>
      makeMatch(`an-${i}`, `2026-12-01T${String(i % 24).padStart(2, '0')}:00:00.000Z`, {
        mapName: i % 2 === 0 ? 'Ascent' : 'Bind',
        agentName: i % 2 === 0 ? 'Jett' : 'Clove',
        kills: i === 42 ? 39 : 18,
        won: i < 5 ? true : i % 3 !== 0,
      }),
    );

    mocks.getCompetitiveMatchesForAnalytics.mockResolvedValue(analyticsDataset);
    mocks.getRecentMatchPlayerStats.mockImplementation(({ limit }: { limit: number }) =>
      Promise.resolve(analyticsDataset.slice(0, limit)),
    );

    const res20 = await getPlayerDashboard({
      region: 'br',
      name: 'RecordPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
    });

    const res40 = await getPlayerDashboard({
      region: 'br',
      name: 'RecordPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 40,
    });

    expect(res20.dto.bestAgentByMap.analyzedMatchesCount).toBe(45);
    expect(res20.dto.personalRecords.analyzedMatchesCount).toBe(45);
    // Recorde de 39 kills está no índice 42 (fora de limit=20), mas aparece porque usa analyticsMatches!
    expect(res20.dto.personalRecords.mostKills?.value).toBe(39);
    expect(res40.dto.bestAgentByMap).toEqual(res20.dto.bestAgentByMap);
    expect(res40.dto.personalRecords).toEqual(res20.dto.personalRecords);
    // Cartões da aba Mapas também usam a base completa e não mudam entre limit=20 e limit=40
    expect(res40.dto.maps).toEqual(res20.dto.maps);
    expect(res20.dto.maps.reduce((sum, m) => sum + m.matchesCount, 0)).toBe(45);
  });

  it('mantém cartões de mapa e melhor agente na mesma base (mapa fora das últimas 20 e contagem coerente)', async () => {
    // 20 partidas recentes: 16 em Ascent (Sova) + 4 em Bind (Clove)
    // 8 partidas mais antigas (fora de limit=20): 4 em Bind (Clove -> total 8) + 4 em Haven (Jett -> 0 nas últimas 20, 4 no total)
    const recent20 = [
      ...Array.from({ length: 16 }, (_, i) =>
        makeMatch(`rec-ascent-${i}`, `2026-12-20T${String(23 - (i % 16)).padStart(2, '0')}:00:00.000Z`, {
          mapName: 'Ascent',
          agentName: 'Sova',
          won: i % 2 === 0,
        }),
      ),
      ...Array.from({ length: 4 }, (_, i) =>
        makeMatch(`rec-bind-${i}`, `2026-12-19T${String(15 - i).padStart(2, '0')}:00:00.000Z`, {
          mapName: 'Bind',
          agentName: 'Clove',
          won: true,
        }),
      ),
    ];
    const older8 = [
      ...Array.from({ length: 4 }, (_, i) =>
        makeMatch(`old-bind-${i}`, `2026-12-15T${String(15 - i).padStart(2, '0')}:00:00.000Z`, {
          mapName: 'Bind',
          agentName: 'Clove',
          won: true,
        }),
      ),
      ...Array.from({ length: 4 }, (_, i) =>
        makeMatch(`old-haven-${i}`, `2026-12-14T${String(15 - i).padStart(2, '0')}:00:00.000Z`, {
          mapName: 'Haven',
          agentName: 'Jett',
          won: true,
        }),
      ),
    ];
    const fullAnalytics = [...recent20, ...older8];

    mocks.getCompetitiveMatchesForAnalytics.mockResolvedValue(fullAnalytics);
    mocks.getRecentMatchPlayerStats.mockResolvedValue(fullAnalytics.slice(0, 21));

    const { dto } = await getPlayerDashboard({
      region: 'br',
      name: 'RecordPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
    });

    // Haven (fora das últimas 20) ganha cartão em dto.maps
    const havenCard = dto.maps.find((m) => m.mapName === 'Haven');
    expect(havenCard?.matchesCount).toBe(4);
    expect(dto.bestAgentByMap.byMap.Haven?.bestAgent?.agentName).toBe('Jett');
    expect(dto.bestAgentByMap.byMap.Haven?.bestAgent?.matchesCount).toBe(4);

    // Bind tem 4 nas últimas 20 e 8 no total -> cartão e melhor agente mostram 8 (nunca 4 vs 8)
    const bindCard = dto.maps.find((m) => m.mapName === 'Bind');
    expect(bindCard?.matchesCount).toBe(8);
    expect(dto.bestAgentByMap.byMap.Bind?.bestAgent?.agentName).toBe('Clove');
    expect(dto.bestAgentByMap.byMap.Bind?.bestAgent?.matchesCount).toBe(8);

    // Para todo mapa, contagem do cartão === totalMapMatches >= bestAgent.matchesCount
    for (const mapCard of dto.maps) {
      const entry = dto.bestAgentByMap.byMap[mapCard.mapName];
      expect(entry).toBeDefined();
      expect(mapCard.matchesCount).toBe(entry?.totalMapMatches);
      if (entry?.bestAgent) {
        expect(entry.bestAgent.matchesCount).toBeLessThanOrEqual(mapCard.matchesCount);
      }
    }
  });

  it('mantém fallback coerente quando query de analytics falha', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const recentMatches = [
      makeMatch('fb-1', '2026-12-20T12:00:00.000Z', { mapName: 'Ascent', agentName: 'Jett', won: true }),
      makeMatch('fb-2', '2026-12-20T13:00:00.000Z', { mapName: 'Ascent', agentName: 'Jett', won: true }),
      makeMatch('fb-3', '2026-12-20T14:00:00.000Z', { mapName: 'Ascent', agentName: 'Jett', won: false }),
    ];

    mocks.getRecentMatchPlayerStats.mockResolvedValue(recentMatches);
    mocks.getCompetitiveMatchesForAnalytics.mockRejectedValue(new Error('db timeout'));

    const { dto } = await getPlayerDashboard({
      region: 'br',
      name: 'RecordPlayer',
      tag: 'BR1',
      timezone: 'America/Sao_Paulo',
      queue: 'competitive',
      limit: 20,
    });

    expect(dto.maps).toHaveLength(1);
    expect(dto.maps[0]?.mapName).toBe('Ascent');
    expect(dto.maps[0]?.matchesCount).toBe(3);
    expect(dto.bestAgentByMap.analyzedMatchesCount).toBe(3);
    expect(dto.bestAgentByMap.byMap.Ascent?.bestAgent?.matchesCount).toBe(3);
    warnSpy.mockRestore();
  });
});
