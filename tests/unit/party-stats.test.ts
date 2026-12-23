import { PgDialect } from 'drizzle-orm/pg-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dedupeMatchPlayerRecords, upsertMatchesAndStats } from '@/db/repositories/matches.repo';
import { matchPlayerStats } from '@/db/schema';
import { aggregatePartyStats } from '@/domain/party-stats';
import type { MatchPlayerRecord, MmrEvent, PartyMember } from '@/domain/types';
import { mapHenrikMatches } from '@/providers/henrikdev/mappers';
import { HenrikMatchesV4ResponseSchema } from '@/providers/henrikdev/schemas';

const dbMock = vi.hoisted(() => ({
  getDb: vi.fn(),
}));

vi.mock('@/db/index', () => ({
  getDb: dbMock.getDb,
}));

function makeRecord(overrides: Partial<MatchPlayerRecord> = {}): MatchPlayerRecord {
  return {
    matchId: 'm-1',
    puuid: 'target-puuid',
    region: 'br',
    platform: 'pc',
    queueId: 'competitive',
    queueName: 'Competitivo',
    seasonId: null,
    mapId: null,
    mapName: 'Ascent',
    startedAt: '2026-12-22T15:00:00.000Z',
    durationMs: 2_000_000,
    roundsPlayed: 20,
    teamRedRounds: 13,
    teamBlueRounds: 7,
    winningTeam: 'Red',
    team: 'Red',
    won: true,
    isDraw: false,
    isRemake: false,
    agentId: null,
    agentName: 'Jett',
    agentIconUrl: null,
    tierIdAtMatch: 22,
    kills: 20,
    deaths: 10,
    assists: 4,
    score: 4000,
    headshots: 10,
    bodyshots: 30,
    legshots: 10,
    damageDealt: 3000,
    damageReceived: 2000,
    roundsWon: 13,
    roundsLost: 7,
    partyMembers: [],
    roundStats: null,
    ...overrides,
  };
}

function makeRawPlayer(overrides: Record<string, unknown> = {}) {
  return {
    puuid: 'p-1',
    team_id: 'Red',
    agent: { id: 'a-1', name: 'Jett' },
    stats: {
      score: 4000,
      kills: 20,
      deaths: 10,
      assists: 4,
      headshots: 10,
      bodyshots: 20,
      legshots: 5,
      damage: { dealt: 3000, received: 2000 },
    },
    ...overrides,
  };
}

function makeRawMatch(players: Array<Record<string, unknown>>, matchId = 'match-v4-1') {
  return {
    status: 200,
    data: [
      {
        metadata: {
          match_id: matchId,
          map: { id: 'map-1', name: 'Ascent' },
          game_length_in_ms: 1_800_000,
          started_at: '2026-12-22T15:00:00.000Z',
          is_completed: true,
          queue: { id: 'competitive', name: 'Competitive' },
          region: 'br',
        },
        players,
        teams: [
          { team_id: 'Red', rounds: { won: 13, lost: 7 }, won: true },
          { team_id: 'Blue', rounds: { won: 7, lost: 13 }, won: false },
        ],
      },
    ],
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('HenrikMatchesV4ResponseSchema & mapHenrikMatches party_members', () => {
  it('faz parse normalmente quando name, tag e party_id estão ausentes ou null', () => {
    const raw = makeRawMatch([
      makeRawPlayer({ puuid: 'target' }),
      makeRawPlayer({ puuid: 'other', name: null, tag: null, party_id: null }),
    ]);

    const parsed = HenrikMatchesV4ResponseSchema.safeParse(raw);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const mapped = mapHenrikMatches(parsed.data, 'target', 'br', 'pc');
    expect(mapped).toHaveLength(1);
    // party_id ausente dá null (nunca compara undefined === undefined)
    expect(mapped[0]?.partyMembers).toBeNull();
  });

  it('party_id vazio também resulta em null', () => {
    const raw = makeRawMatch([
      makeRawPlayer({ puuid: 'target', name: 'Me', tag: 'BR1', party_id: '   ' }),
      makeRawPlayer({ puuid: 'other', name: 'Other', tag: 'BR1', party_id: '' }),
    ]);

    const parsed = HenrikMatchesV4ResponseSchema.parse(raw);
    const mapped = mapHenrikMatches(parsed, 'target', 'br', 'pc');
    expect(mapped[0]?.partyMembers).toBeNull();
  });

  it('solo com party_id próprio preenchido resulta em []', () => {
    const raw = makeRawMatch([
      makeRawPlayer({ puuid: 'target', name: 'Me', tag: 'BR1', party_id: 'party-solo' }),
      makeRawPlayer({ puuid: 'mate-1', name: 'Random', tag: '001', party_id: 'party-other' }),
    ]);

    const parsed = HenrikMatchesV4ResponseSchema.parse(raw);
    const mapped = mapHenrikMatches(parsed, 'target', 'br', 'pc');
    expect(mapped[0]?.partyMembers).toEqual([]);
  });

  it('agrupa apenas companheiros com mesmo party_id E mesmo time', () => {
    const raw = makeRawMatch([
      makeRawPlayer({ puuid: 'target', team_id: 'Red', name: 'Me', tag: 'BR1', party_id: 'party-1' }),
      makeRawPlayer({ puuid: 'mate-1', team_id: 'Red', name: 'Kaio', tag: 'BR1', party_id: 'party-1' }),
      makeRawPlayer({ puuid: 'enemy-same-party', team_id: 'Blue', name: 'Inimigo', tag: '999', party_id: 'party-1' }),
      makeRawPlayer({ puuid: 'teammate-diff-party', team_id: 'Red', name: 'Rand', tag: '123', party_id: 'party-2' }),
    ]);

    const parsed = HenrikMatchesV4ResponseSchema.parse(raw);
    const mapped = mapHenrikMatches(parsed, 'target', 'br', 'pc');
    expect(mapped[0]?.partyMembers).toEqual([{ puuid: 'mate-1', name: 'Kaio', tag: 'BR1' }]);
  });
});

describe('aggregatePartyStats', () => {
  it('mantém companheiro renomeado no mesmo grupo e exibe o name#tag mais recente', () => {
    const matches: MatchPlayerRecord[] = [
      makeRecord({
        matchId: 'm-old',
        startedAt: '2026-12-10T15:00:00.000Z',
        won: true,
        partyMembers: [{ puuid: 'mate-kaio', name: 'OldKaio', tag: 'OLD' }],
      }),
      makeRecord({
        matchId: 'm-new',
        startedAt: '2026-12-22T15:00:00.000Z',
        won: false,
        partyMembers: [{ puuid: 'mate-kaio', name: 'NewKaio', tag: 'NEW' }],
      }),
      makeRecord({
        matchId: 'm-mid',
        startedAt: '2026-12-15T15:00:00.000Z',
        won: true,
        partyMembers: [{ puuid: 'mate-kaio', name: 'MidKaio', tag: 'MID' }],
      }),
    ];

    const summary = aggregatePartyStats({ matches });
    expect(summary.analyzedMatchesCount).toBe(3);
    expect(summary.duos).toHaveLength(1);
    expect(summary.duos[0]?.matchesCount).toBe(3);
    expect(summary.duos[0]?.wins).toBe(2);
    expect(summary.duos[0]?.losses).toBe(1);
    expect(summary.duos[0]?.winRate).toBe(66.7);
    expect(summary.duos[0]?.isSmallSample).toBe(false);
    expect(summary.duos[0]?.members).toEqual([{ name: 'NewKaio', tag: 'NEW' }]);
    // Garante que puuid de companheiro não existe no DTO
    expect(JSON.stringify(summary)).not.toContain('mate-kaio');
  });

  it('trio não conta como duo e 4+ jogadores contam como squad', () => {
    const trioMembers: PartyMember[] = [
      { puuid: 'mate-a', name: 'Alice', tag: 'BR1' },
      { puuid: 'mate-b', name: 'Bruno', tag: 'BR2' },
    ];
    const quadMembers: PartyMember[] = [
      { puuid: 'mate-a', name: 'Alice', tag: 'BR1' },
      { puuid: 'mate-b', name: 'Bruno', tag: 'BR2' },
      { puuid: 'mate-c', name: 'Carla', tag: 'BR3' },
    ];
    const fiveStack: PartyMember[] = [
      ...quadMembers,
      { puuid: 'mate-d', name: 'Diego', tag: 'BR4' },
    ];

    const summary = aggregatePartyStats({
      matches: [
        makeRecord({ matchId: 't1', won: true, partyMembers: trioMembers }),
        makeRecord({ matchId: 'q1', won: true, partyMembers: quadMembers }),
        makeRecord({ matchId: 'f1', won: false, partyMembers: fiveStack }),
      ],
    });

    expect(summary.duos).toHaveLength(0);
    expect(summary.trios).toHaveLength(1);
    expect(summary.trios[0]?.partySize).toBe(3);
    expect(summary.squads).toHaveLength(2);
    expect(summary.squads.map((s) => s.partySize).sort()).toEqual([4, 5]);
  });

  it('exclui remakes usando a mesma reconciliação por rrDelta do dashboard', () => {
    const duo: PartyMember[] = [{ puuid: 'mate-a', name: 'Alice', tag: 'BR1' }];
    const matches: MatchPlayerRecord[] = [
      // Remake clássico <= 3 rounds
      makeRecord({ matchId: 'remake-3', roundsPlayed: 2, roundsWon: 1, roundsLost: 1, isRemake: true, partyMembers: duo }),
      // 5 rounds sem delta de RR -> remake
      makeRecord({ matchId: 'remake-5', roundsPlayed: 5, roundsWon: 3, roundsLost: 2, isRemake: true, partyMembers: duo }),
      // 5 rounds COM delta de RR (ex.: surrender com perda de RR) -> NÃO é remake
      makeRecord({ matchId: 'surrender-5', roundsPlayed: 5, roundsWon: 1, roundsLost: 4, won: false, isRemake: true, partyMembers: duo }),
      // Partida normal
      makeRecord({ matchId: 'normal-1', won: true, partyMembers: duo }),
    ];

    const mmrEvents: MmrEvent[] = [
      {
        matchId: 'remake-5',
        playedAt: '2026-12-22T15:00:00.000Z',
        seasonId: null,
        seasonShort: null,
        mapId: null,
        mapName: 'Ascent',
        tierId: 22,
        tierName: 'Ascendant 2',
        rrAfter: 50,
        eloAfter: 1950,
        rrDelta: 0,
        refundedRr: 0,
      },
      {
        matchId: 'surrender-5',
        playedAt: '2026-12-22T16:00:00.000Z',
        seasonId: null,
        seasonShort: null,
        mapId: null,
        mapName: 'Ascent',
        tierId: 22,
        tierName: 'Ascendant 2',
        rrAfter: 35,
        eloAfter: 1935,
        rrDelta: -15,
        refundedRr: 0,
      },
    ];

    const summary = aggregatePartyStats({ matches, mmrEvents });
    expect(summary.analyzedMatchesCount).toBe(2);
    expect(summary.duos[0]?.matchesCount).toBe(2);
    expect(summary.duos[0]?.wins).toBe(1);
    expect(summary.duos[0]?.losses).toBe(1);
    expect(summary.duos[0]?.winRate).toBe(50);
  });

  it('ordena por winrate e partidas, coloca amostra pequena (<3) depois e limita a 5 por categoria', () => {
    const matches: MatchPlayerRecord[] = [];
    let idx = 0;

    // 4 grupos ranqueados (>= 3 partidas) + 3 grupos amostra pequena (< 3 partidas)
    const addGroup = (puuid: string, name: string, wins: number, losses: number) => {
      for (let i = 0; i < wins; i += 1) {
        idx += 1;
        matches.push(
          makeRecord({
            matchId: `m-${idx}`,
            won: true,
            partyMembers: [{ puuid, name, tag: 'BR1' }],
          }),
        );
      }
      for (let i = 0; i < losses; i += 1) {
        idx += 1;
        matches.push(
          makeRecord({
            matchId: `m-${idx}`,
            won: false,
            partyMembers: [{ puuid, name, tag: 'BR1' }],
          }),
        );
      }
    };

    // Amostra pequena com 100% winrate (deve ficar DEPOIS dos ranqueados!)
    addGroup('small-100', 'Small100', 2, 0);
    addGroup('small-50', 'Small50', 1, 1);
    // Ranqueados
    addGroup('rank-75-4', 'Rank75Four', 3, 1);
    addGroup('rank-75-8', 'Rank75Eight', 6, 2); // mesmo winrate 75%, mais partidas -> vem antes
    addGroup('rank-100-3', 'Rank100', 3, 0);
    addGroup('rank-33-3', 'Rank33', 1, 2);

    const summary = aggregatePartyStats({ matches });
    expect(summary.duos).toHaveLength(5);
    expect(summary.duos.map((d) => d.members[0]?.name)).toEqual([
      'Rank100',
      'Rank75Eight',
      'Rank75Four',
      'Rank33',
      'Small100',
    ]);
    expect(summary.duos[3]?.isSmallSample).toBe(false);
    expect(summary.duos[4]?.isSmallSample).toBe(true);
  });

  it('diferencia ausência de dados de grupo (partyMembers null) de partidas solo ([])', () => {
    const noData = aggregatePartyStats({
      matches: [makeRecord({ matchId: 'm1', partyMembers: null })],
    });
    expect(noData.analyzedMatchesCount).toBe(0);
    expect(noData.soloMatchesCount).toBe(0);

    const soloOnly = aggregatePartyStats({
      matches: [
        makeRecord({ matchId: 'm1', partyMembers: [] }),
        makeRecord({ matchId: 'm2', partyMembers: [] }),
      ],
    });
    expect(soloOnly.analyzedMatchesCount).toBe(2);
    expect(soloOnly.soloMatchesCount).toBe(2);
    expect(soloOnly.duos).toHaveLength(0);
    expect(soloOnly.trios).toHaveLength(0);
    expect(soloOnly.squads).toHaveLength(0);
  });
});

describe('matches.repo upsertMatchesAndStats & deduplicação', () => {
  it('deduplica lote por (matchId, puuid) preferindo partyMembers não nulo', () => {
    const first = makeRecord({ matchId: 'dup-1', puuid: 'p-1', partyMembers: null });
    const second = makeRecord({
      matchId: 'dup-1',
      puuid: 'p-1',
      partyMembers: [{ puuid: 'mate-1', name: 'Kaio', tag: 'BR1' }],
    });
    const third = makeRecord({ matchId: 'dup-1', puuid: 'p-1', partyMembers: null });

    const deduped = dedupeMatchPlayerRecords([first, second, third]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0]?.partyMembers).toEqual([{ puuid: 'mate-1', name: 'Kaio', tag: 'BR1' }]);
  });

  it('gera onConflictDoUpdate alterando SOMENTE party_members com COALESCE preservando valor conhecido', async () => {
    let statsValuesArg: unknown[] = [];
    let statsConflictConfig: { target: unknown; set: Record<string, unknown> } | null = null;

    const fakeDb = {
      insert: vi.fn((table: unknown) => ({
        values: vi.fn((rows: unknown[]) => {
          if (table === matchPlayerStats) {
            statsValuesArg = rows;
            return {
              onConflictDoUpdate: vi.fn(async (config: { target: unknown; set: Record<string, unknown> }) => {
                statsConflictConfig = config;
              }),
            };
          }
          return {
            onConflictDoNothing: vi.fn(async () => {}),
          };
        }),
      })),
    };

    dbMock.getDb.mockReturnValue(fakeDb);

    await upsertMatchesAndStats([
      makeRecord({ matchId: 'm-dup', puuid: 'p-1', partyMembers: null }),
      makeRecord({
        matchId: 'm-dup',
        puuid: 'p-1',
        partyMembers: [{ puuid: 'mate-1', name: 'Kaio', tag: 'BR1' }],
      }),
      makeRecord({ matchId: 'm-2', puuid: 'p-1', partyMembers: null }),
    ]);

    // Lote deduplicado antes do INSERT
    expect(statsValuesArg).toHaveLength(2);
    expect(statsConflictConfig).not.toBeNull();
    // Altera SOMENTE partyMembers e roundStats
    expect(Object.keys(statsConflictConfig!.set)).toEqual(['partyMembers', 'roundStats']);

    // Inspeciona o SQL compilado pelo PgDialect do Drizzle
    const dialect = new PgDialect();
    const compiledParty = dialect.sqlToQuery(statsConflictConfig!.set.partyMembers as never);
    expect(compiledParty.sql).toBe('COALESCE("match_player_stats"."party_members", excluded.party_members)');
    expect(compiledParty.params).toEqual([]);
    const compiledRoundStats = dialect.sqlToQuery(statsConflictConfig!.set.roundStats as never);
    expect(compiledRoundStats.sql).toBe('COALESCE("match_player_stats"."round_stats", excluded.round_stats)');
    expect(compiledRoundStats.params).toEqual([]);
  });
});
