import { describe, expect, it } from 'vitest';
import {
  buildRoundStatsSummary,
  extractMatchRoundStats,
  type RoundStatsMatchInput,
} from '@/domain/round-stats';
import type { MatchPlayerRecord, MatchRoundStats } from '@/domain/types';
import { mapHenrikMatches } from '@/providers/henrikdev/mappers';
import { HenrikMatchesV4ResponseSchema } from '@/providers/henrikdev/schemas';

const TARGET = 'p-red-1';
const PLAYERS = [
  { puuid: 'p-red-1', team_id: 'Red' },
  { puuid: 'p-red-2', team_id: 'Red' },
  { puuid: 'p-red-3', team_id: 'Red' },
  { puuid: 'p-red-4', team_id: 'Red' },
  { puuid: 'p-red-5', team_id: 'Red' },
  { puuid: 'p-blue-1', team_id: 'Blue' },
  { puuid: 'p-blue-2', team_id: 'Blue' },
  { puuid: 'p-blue-3', team_id: 'Blue' },
  { puuid: 'p-blue-4', team_id: 'Blue' },
  { puuid: 'p-blue-5', team_id: 'Blue' },
];

function makeMatchRecord(
  overrides: Partial<MatchPlayerRecord> & { matchId: string },
): MatchPlayerRecord {
  return {
    puuid: TARGET,
    region: 'br',
    platform: 'pc',
    queueId: 'competitive',
    queueName: 'Competitive',
    seasonId: 's1',
    mapId: null,
    mapName: 'Ascent',
    startedAt: '2026-12-20T18:00:00.000Z',
    durationMs: 1_800_000,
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
    tierIdAtMatch: 21,
    kills: 20,
    deaths: 12,
    assists: 5,
    score: 4800,
    headshots: 18,
    bodyshots: 35,
    legshots: 4,
    damageDealt: 3200,
    damageReceived: 2400,
    roundsWon: 13,
    roundsLost: 7,
    partyMembers: [],
    roundStats: null,
    ...overrides,
  };
}

describe('extractMatchRoundStats', () => {
  it('retorna null quando rounds esta vazio', () => {
    const result = extractMatchRoundStats({ players: PLAYERS, kills: [], rounds: [] }, TARGET);
    expect(result).toBeNull();
  });

  it('conta First Blood e First Death ignorando suicidio', () => {
    const input: RoundStatsMatchInput = {
      players: PLAYERS,
      rounds: [
        { id: 0, winning_team: 'Red' },
        { id: 1, winning_team: 'Blue' },
        { id: 2, winning_team: 'Red' },
      ],
      kills: [
        // Round 0: suicidio primeiro, depois target faz First Blood
        {
          round: 0,
          time_in_round_in_ms: 5_000,
          killer: { puuid: 'p-blue-5', team: 'Blue' },
          victim: { puuid: 'p-blue-5', team: 'Blue' },
          weapon: { name: 'Fall' },
        },
        {
          round: 0,
          time_in_round_in_ms: 12_000,
          killer: { puuid: TARGET, team: 'Red' },
          victim: { puuid: 'p-blue-1', team: 'Blue' },
          weapon: { name: 'Vandal' },
        },
        // Round 1: target sofre First Death (kills fora de ordem temporal no payload)
        {
          round: 1,
          time_in_round_in_ms: 25_000,
          killer: { puuid: 'p-red-2', team: 'Red' },
          victim: { puuid: 'p-blue-2', team: 'Blue' },
        },
        {
          round: 1,
          time_in_round_in_ms: 10_000,
          killer: { puuid: 'p-blue-1', team: 'Blue' },
          victim: { puuid: TARGET, team: 'Red' },
        },
        // Round 2: outro jogador faz First Blood
        {
          round: 2,
          time_in_round_in_ms: 8_000,
          killer: { puuid: 'p-red-2', team: 'Red' },
          victim: { puuid: 'p-blue-3', team: 'Blue' },
        },
      ],
    };

    const stats = extractMatchRoundStats(input, TARGET);
    expect(stats).not.toBeNull();
    expect(stats?.firstBloods).toBe(1);
    expect(stats?.firstDeaths).toBe(1);
  });

  it('calcula KAST corretamente para Kill, Assist, Survived, Traded <= 5s e NAO traded > 5s', () => {
    const input: RoundStatsMatchInput = {
      players: PLAYERS,
      rounds: [
        { id: 0, winning_team: 'Red' }, // Kill
        { id: 1, winning_team: 'Red' }, // Assist (morre sem kill, sem trade)
        { id: 2, winning_team: 'Blue' }, // Survived (nenhuma kill envolvendo target)
        { id: 3, winning_team: 'Red' }, // Traded em exatos 5000ms
        { id: 4, winning_team: 'Blue' }, // Morto e vingado em 5001ms -> NAO conta KAST
      ],
      kills: [
        // R0: Kill + morreu depois
        {
          round: 0,
          time_in_round_in_ms: 10_000,
          killer: { puuid: TARGET, team: 'Red' },
          victim: { puuid: 'p-blue-1', team: 'Blue' },
          weapon: { name: 'Vandal' },
        },
        {
          round: 0,
          time_in_round_in_ms: 20_000,
          killer: { puuid: 'p-blue-2', team: 'Blue' },
          victim: { puuid: TARGET, team: 'Red' },
        },
        // R1: Assist + morreu sem trade
        {
          round: 1,
          time_in_round_in_ms: 11_000,
          killer: { puuid: 'p-red-2', team: 'Red' },
          victim: { puuid: 'p-blue-1', team: 'Blue' },
          assistants: [{ puuid: TARGET }],
        },
        {
          round: 1,
          time_in_round_in_ms: 15_000,
          killer: { puuid: 'p-blue-3', team: 'Blue' },
          victim: { puuid: TARGET, team: 'Red' },
        },
        // R2: Survived (outros morrem, target nao)
        {
          round: 2,
          time_in_round_in_ms: 12_000,
          killer: { puuid: 'p-blue-1', team: 'Blue' },
          victim: { puuid: 'p-red-2', team: 'Red' },
        },
        // R3: Traded dentro de 5000ms (10000 -> 15000)
        {
          round: 3,
          time_in_round_in_ms: 10_000,
          killer: { puuid: 'p-blue-1', team: 'Blue' },
          victim: { puuid: TARGET, team: 'Red' },
        },
        {
          round: 3,
          time_in_round_in_ms: 15_000,
          killer: { puuid: 'p-red-2', team: 'Red' },
          victim: { puuid: 'p-blue-1', team: 'Blue' },
        },
        // R4: Morto e vingado em 5001ms (10000 -> 15001) -> NAO e KAST
        {
          round: 4,
          time_in_round_in_ms: 10_000,
          killer: { puuid: 'p-blue-2', team: 'Blue' },
          victim: { puuid: TARGET, team: 'Red' },
        },
        {
          round: 4,
          time_in_round_in_ms: 15_001,
          killer: { puuid: 'p-red-3', team: 'Red' },
          victim: { puuid: 'p-blue-2', team: 'Blue' },
        },
      ],
    };

    const stats = extractMatchRoundStats(input, TARGET);
    expect(stats?.roundsCount).toBe(5);
    expect(stats?.kastRounds).toBe(4);
  });

  it('calcula Clutches: 1v2 vencido (max 1 por round), 1v1 perdido e ignora quando ha aliado vivo', () => {
    const input: RoundStatsMatchInput = {
      players: PLAYERS,
      rounds: [
        { id: 0, winning_team: 'red' }, // 1v2 vencido (passa por 1v2 e depois 1v1 -> conta apenas 1 tentativa)
        { id: 1, winning_team: 'Blue' }, // 1v1 perdido
        { id: 2, winning_team: 'Red' }, // 2v1 vencido (aliado vivo) -> NAO e clutch
      ],
      kills: [
        // R0: 4 aliados morrem + 3 inimigos morrem -> sobra 1v2, target mata os 2 e vence
        { round: 0, time_in_round_in_ms: 1000, killer: { puuid: 'p-blue-1' }, victim: { puuid: 'p-red-2' } },
        { round: 0, time_in_round_in_ms: 2000, killer: { puuid: 'p-blue-1' }, victim: { puuid: 'p-red-3' } },
        { round: 0, time_in_round_in_ms: 3000, killer: { puuid: 'p-blue-1' }, victim: { puuid: 'p-red-4' } },
        { round: 0, time_in_round_in_ms: 4000, killer: { puuid: 'p-red-5' }, victim: { puuid: 'p-blue-3' } },
        { round: 0, time_in_round_in_ms: 5000, killer: { puuid: 'p-red-5' }, victim: { puuid: 'p-blue-4' } },
        { round: 0, time_in_round_in_ms: 6000, killer: { puuid: 'p-red-5' }, victim: { puuid: 'p-blue-5' } },
        { round: 0, time_in_round_in_ms: 7000, killer: { puuid: 'p-blue-1' }, victim: { puuid: 'p-red-5' } },
        // Agora 1v2 (TARGET vs p-blue-1, p-blue-2)
        { round: 0, time_in_round_in_ms: 9000, killer: { puuid: TARGET }, victim: { puuid: 'p-blue-1' }, weapon: { name: 'Vandal' } },
        // Agora 1v1 (nao deve duplicar tentativa)
        { round: 0, time_in_round_in_ms: 11000, killer: { puuid: TARGET }, victim: { puuid: 'p-blue-2' }, weapon: { name: 'Vandal' } },

        // R1: 4 aliados morrem + 4 inimigos morrem -> 1v1, target morre
        { round: 1, time_in_round_in_ms: 1000, killer: { puuid: 'p-blue-1' }, victim: { puuid: 'p-red-2' } },
        { round: 1, time_in_round_in_ms: 2000, killer: { puuid: 'p-blue-1' }, victim: { puuid: 'p-red-3' } },
        { round: 1, time_in_round_in_ms: 3000, killer: { puuid: 'p-blue-1' }, victim: { puuid: 'p-red-4' } },
        { round: 1, time_in_round_in_ms: 4000, killer: { puuid: 'p-blue-1' }, victim: { puuid: 'p-red-5' } },
        { round: 1, time_in_round_in_ms: 5000, killer: { puuid: TARGET }, victim: { puuid: 'p-blue-2' }, weapon: { name: 'Phantom' } },
        { round: 1, time_in_round_in_ms: 6000, killer: { puuid: TARGET }, victim: { puuid: 'p-blue-3' }, weapon: { name: 'Phantom' } },
        { round: 1, time_in_round_in_ms: 7000, killer: { puuid: TARGET }, victim: { puuid: 'p-blue-4' }, weapon: { name: 'Phantom' } },
        { round: 1, time_in_round_in_ms: 8000, killer: { puuid: TARGET }, victim: { puuid: 'p-blue-5' }, weapon: { name: 'Phantom' } },
        { round: 1, time_in_round_in_ms: 9000, killer: { puuid: 'p-blue-1' }, victim: { puuid: TARGET } },

        // R2: apenas 3 aliados morrem (p-red-2 segue vivo com TARGET) -> nao e clutch
        { round: 2, time_in_round_in_ms: 1000, killer: { puuid: 'p-blue-1' }, victim: { puuid: 'p-red-3' } },
        { round: 2, time_in_round_in_ms: 2000, killer: { puuid: 'p-blue-1' }, victim: { puuid: 'p-red-4' } },
        { round: 2, time_in_round_in_ms: 3000, killer: { puuid: 'p-blue-1' }, victim: { puuid: 'p-red-5' } },
        { round: 2, time_in_round_in_ms: 4000, killer: { puuid: TARGET }, victim: { puuid: 'p-blue-1' }, weapon: { name: 'Classic' } },
      ],
    };

    const stats = extractMatchRoundStats(input, TARGET);
    expect(stats?.clutchesAttempted).toBe(2);
    expect(stats?.clutchesWon).toBe(1);
  });

  it('conta plants, defuses e weaponKills ignorando nomes vazios/null', () => {
    const input: RoundStatsMatchInput = {
      players: PLAYERS,
      rounds: [
        { id: 0, winning_team: 'Red', plant: { player: { puuid: TARGET } } },
        { id: 1, winning_team: 'Red', defuse: { player: { puuid: TARGET } } },
        { id: 2, winning_team: 'Blue', plant: { player: { puuid: 'p-red-2' } } },
      ],
      kills: [
        { round: 0, time_in_round_in_ms: 5000, killer: { puuid: TARGET }, victim: { puuid: 'p-blue-1' }, weapon: { name: 'Vandal' } },
        { round: 0, time_in_round_in_ms: 6000, killer: { puuid: TARGET }, victim: { puuid: 'p-blue-2' }, weapon: { name: 'Vandal' } },
        { round: 1, time_in_round_in_ms: 5000, killer: { puuid: TARGET }, victim: { puuid: 'p-blue-1' }, weapon: { name: 'Sheriff' } },
        { round: 1, time_in_round_in_ms: 6000, killer: { puuid: TARGET }, victim: { puuid: 'p-blue-2' }, weapon: { name: '' } },
        { round: 2, time_in_round_in_ms: 5000, killer: { puuid: TARGET }, victim: { puuid: 'p-blue-1' }, weapon: { name: null } },
      ],
    };

    const stats = extractMatchRoundStats(input, TARGET);
    expect(stats?.plants).toBe(1);
    expect(stats?.defuses).toBe(1);
    expect(stats?.weaponKills).toEqual({ Vandal: 2, Sheriff: 1 });
  });

  it('ignora abate de aliado (fogo amigo), suicidio e assistencia em aliado em KAST e weaponKills', () => {
    const input: RoundStatsMatchInput = {
      players: PLAYERS,
      rounds: [
        { id: 0, winning_team: 'Blue' }, // mata aliado e morre sem trade
        { id: 1, winning_team: 'Blue' }, // assiste em abate de aliado e morre sem trade
        { id: 2, winning_team: 'Blue' }, // suicidio
      ],
      kills: [
        // R0: team kill com Vandal + morte sem trade -> nao conta KAST nem weaponKills
        {
          round: 0,
          time_in_round_in_ms: 8_000,
          killer: { puuid: TARGET, team: 'Red' },
          victim: { puuid: 'p-red-2', team: 'Red' },
          weapon: { name: 'Vandal' },
        },
        {
          round: 0,
          time_in_round_in_ms: 15_000,
          killer: { puuid: 'p-blue-1', team: 'Blue' },
          victim: { puuid: TARGET, team: 'Red' },
        },
        // R1: assistencia em abate de aliado + morte sem trade -> nao conta KAST
        {
          round: 1,
          time_in_round_in_ms: 8_000,
          killer: { puuid: 'p-red-3', team: 'Red' },
          victim: { puuid: 'p-red-4', team: 'Red' },
          assistants: [{ puuid: TARGET }],
          weapon: { name: 'Phantom' },
        },
        {
          round: 1,
          time_in_round_in_ms: 15_000,
          killer: { puuid: 'p-blue-2', team: 'Blue' },
          victim: { puuid: TARGET, team: 'Red' },
        },
        // R2: suicidio -> nao conta KAST nem weaponKills
        {
          round: 2,
          time_in_round_in_ms: 5_000,
          killer: { puuid: TARGET, team: 'Red' },
          victim: { puuid: TARGET, team: 'Red' },
          weapon: { name: 'Fall' },
        },
      ],
    };

    const stats = extractMatchRoundStats(input, TARGET);
    expect(stats?.kastRounds).toBe(0);
    expect(stats?.weaponKills).toEqual({});
    expect(stats?.firstBloods).toBe(0);
    expect(stats?.firstDeaths).toBe(2);
  });
});

describe('buildRoundStatsSummary', () => {
  it('agrega top 5 weapons e ignora roundStats null, nao-competitivas, remakes e duplicadas', () => {
    const rs1: MatchRoundStats = {
      roundsCount: 20,
      firstBloods: 4,
      firstDeaths: 2,
      kastRounds: 15,
      clutchesWon: 1,
      clutchesAttempted: 2,
      plants: 3,
      defuses: 1,
      weaponKills: {
        Vandal: 10,
        Phantom: 6,
        Sheriff: 4,
        Ghost: 3,
        Operator: 2,
        Classic: 1,
      },
    };
    const rs2: MatchRoundStats = {
      roundsCount: 20,
      firstBloods: 2,
      firstDeaths: 2,
      kastRounds: 13,
      clutchesWon: 1,
      clutchesAttempted: 3,
      plants: 1,
      defuses: 2,
      weaponKills: {
        Vandal: 8,
        Sheriff: 2,
        Spectre: 5,
      },
    };

    const matches: MatchPlayerRecord[] = [
      makeMatchRecord({ matchId: 'm-1', roundStats: rs1 }),
      makeMatchRecord({ matchId: 'm-1', roundStats: rs1 }), // duplicada
      makeMatchRecord({ matchId: 'm-2', roundStats: rs2 }),
      makeMatchRecord({ matchId: 'm-null', roundStats: null }), // sem roundStats
      makeMatchRecord({ matchId: 'm-unrated', queueId: 'unrated', roundStats: rs1 }), // nao competitiva
      makeMatchRecord({ matchId: 'm-remake', roundsPlayed: 2, isRemake: true, roundStats: rs1 }), // remake
    ];

    const summary = buildRoundStatsSummary(matches);
    expect(summary.analyzedMatchesCount).toBe(2);
    expect(summary.totalRounds).toBe(40);
    expect(summary.kastPct).toBe(70); // 28 / 40 = 70.0%
    expect(summary.firstBloods).toBe(6);
    expect(summary.firstDeaths).toBe(4);
    expect(summary.firstBloodRatePct).toBe(15); // 6 / 40 = 15.0%
    expect(summary.fkFdRatio).toBe(1.5); // 6 / 4 = 1.5
    expect(summary.clutchesWon).toBe(2);
    expect(summary.clutchesAttempted).toBe(5);
    expect(summary.clutchWinRatePct).toBe(40); // 2 / 5 = 40.0%
    expect(summary.plants).toBe(4);
    expect(summary.defuses).toBe(3);

    // Total weapon kills: Vandal 18, Phantom 6, Sheriff 6, Spectre 5, Ghost 3, Operator 2, Classic 1 => total 41
    expect(summary.topWeapons).toHaveLength(5);
    expect(summary.topWeapons[0]).toEqual({ weaponName: 'Vandal', kills: 18, sharePct: 43.9 });
    expect(summary.topWeapons[1]).toEqual({ weaponName: 'Phantom', kills: 6, sharePct: 14.6 });
    expect(summary.topWeapons[2]).toEqual({ weaponName: 'Sheriff', kills: 6, sharePct: 14.6 });
    expect(summary.topWeapons[3]).toEqual({ weaponName: 'Spectre', kills: 5, sharePct: 12.2 });
    expect(summary.topWeapons[4]).toEqual({ weaponName: 'Ghost', kills: 3, sharePct: 7.3 });
  });
});

describe('mapHenrikMatches roundStats integration', () => {
  const basePlayer = {
    puuid: TARGET,
    name: 'Player',
    tag: 'BR1',
    team_id: 'Red',
    agent: { id: 'add6443a-41bd-e414-f6ad-e58d267f4e95', name: 'Jett' },
    stats: {
      score: 4000,
      kills: 2,
      deaths: 0,
      assists: 0,
      headshots: 2,
      bodyshots: 4,
      legshots: 0,
      damage: { dealt: 300, received: 0 },
    },
  };

  it('mapeia roundStats como null quando payload nao traz kills/rounds', () => {
    const parsed = HenrikMatchesV4ResponseSchema.parse({
      status: 200,
      data: [
        {
          metadata: {
            match_id: 'm-legacy',
            map: { name: 'Ascent' },
            game_length_in_ms: 1_500_000,
            started_at: '2026-12-20T18:00:00.000Z',
            queue: { id: 'competitive', name: 'Competitive' },
          },
          players: [basePlayer],
          teams: [
            { team_id: 'Red', rounds: { won: 13, lost: 7 }, won: true },
            { team_id: 'Blue', rounds: { won: 7, lost: 13 }, won: false },
          ],
        },
      ],
    });

    const mapped = mapHenrikMatches(parsed, TARGET, 'br', 'pc');
    expect(mapped).toHaveLength(1);
    expect(mapped[0]?.roundStats).toBeNull();
  });

  it('mapeia roundStats quando payload traz kills e rounds', () => {
    const parsed = HenrikMatchesV4ResponseSchema.parse({
      status: 200,
      data: [
        {
          metadata: {
            match_id: 'm-rich',
            map: { name: 'Ascent' },
            game_length_in_ms: 1_500_000,
            started_at: '2026-12-20T18:00:00.000Z',
            queue: { id: 'competitive', name: 'Competitive' },
          },
          players: [
            basePlayer,
            {
              ...basePlayer,
              puuid: 'p-blue-1',
              team_id: 'Blue',
            },
          ],
          teams: [
            { team_id: 'Red', rounds: { won: 1, lost: 0 }, won: true },
            { team_id: 'Blue', rounds: { won: 0, lost: 1 }, won: false },
          ],
          rounds: [
            {
              id: 0,
              winning_team: 'Red',
              result: 'Elimination',
              plant: { player: { puuid: TARGET } },
              defuse: null,
            },
          ],
          kills: [
            {
              round: 0,
              time_in_round_in_ms: 14_000,
              killer: { puuid: TARGET, team: 'Red' },
              victim: { puuid: 'p-blue-1', team: 'Blue' },
              assistants: [],
              weapon: { id: 'w-1', name: 'Vandal', type: 'Rifle' },
            },
          ],
        },
      ],
    });

    const mapped = mapHenrikMatches(parsed, TARGET, 'br', 'pc');
    expect(mapped).toHaveLength(1);
    expect(mapped[0]?.roundStats).toEqual({
      roundsCount: 1,
      firstBloods: 1,
      firstDeaths: 0,
      kastRounds: 1,
      clutchesWon: 0,
      clutchesAttempted: 0,
      plants: 1,
      defuses: 0,
      weaponKills: { Vandal: 1 },
    });
  });
});
