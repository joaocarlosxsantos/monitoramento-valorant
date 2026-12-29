import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/match/[region]/[matchId]/route';
import { mapHenrikMatchDetail, normalizeRoundOutcome } from '@/providers/henrikdev/mappers';
import {
  HenrikMatchesV4ResponseSchema,
  HenrikMatchV4ResponseSchema,
} from '@/providers/henrikdev/schemas';
import { resetCircuitBreakerForTests } from '@/services/circuit-breaker.service';
import { clearMatchDetailCacheForTests } from '@/services/match-detail.service';
import { resetRateLimitBucketsForTests } from '@/services/rate-limit.service';

const routeMocks = vi.hoisted(() => ({
  findMatchById: vi.fn(),
  getMatchDetail: vi.fn(),
}));

vi.mock('@/db/repositories/matches.repo', () => ({
  findMatchById: routeMocks.findMatchById,
}));

vi.mock('@/providers/factory', () => ({
  selectValorantProvider: () => ({
    name: 'henrikdev',
    getMatchDetail: routeMocks.getMatchDetail,
  }),
}));

const VALID_MATCH_ID = 'a1b2c3d4-e5f6-4789-abcd-ef1234567890';
const SECOND_MATCH_ID = 'b2c3d4e5-f6a7-4890-bcde-fa2345678901';
const THIRD_MATCH_ID = 'c3d4e5f6-a7b8-4901-cdef-ab3456789012';
const FOURTH_MATCH_ID = 'd4e5f6a7-b8c9-4012-defa-bc4567890123';

function makeRawPlayer(index: number, team: 'Red' | 'Blue', overrides: Record<string, unknown> = {}) {
  return {
    puuid: `puuid-${team.toLowerCase()}-${index}`,
    name: `Player${team}${index}`,
    tag: `BR${index}`,
    team_id: team,
    agent: {
      id: `agent-id-${index}`,
      name: index % 2 === 0 ? 'Jett' : 'Omen',
    },
    tier: { id: 21, name: 'Ascendant 1' },
    stats: {
      score: 4000 + index * 300,
      kills: 15 + index,
      deaths: 12,
      assists: 4,
      headshots: 10,
      bodyshots: 25,
      legshots: 5,
      damage: {
        dealt: 2800 + index * 100,
        received: 2200,
      },
    },
    ...overrides,
  };
}

function makeRawMatchPayload(overrides: Record<string, unknown> = {}) {
  const redPlayers = Array.from({ length: 5 }, (_, i) => makeRawPlayer(i + 1, 'Red'));
  const bluePlayers = Array.from({ length: 5 }, (_, i) => makeRawPlayer(i + 1, 'Blue'));

  return {
    status: 200,
    data: {
      metadata: {
        match_id: VALID_MATCH_ID,
        map: { id: 'map-ascent', name: 'Ascent' },
        game_length_in_ms: 2_100_000,
        started_at: '2026-12-28T20:00:00.000Z',
        is_completed: true,
        queue: { id: 'competitive', name: 'Competitive' },
        region: 'br',
      },
      teams: [
        { team_id: 'Red', won: true, rounds: { won: 13, lost: 7 } },
        { team_id: 'Blue', won: false, rounds: { won: 7, lost: 13 } },
      ],
      players: [...redPlayers, ...bluePlayers],
      rounds: [
        { id: 0, winning_team: 'Red', result: 'Eliminated' },
        { id: 1, winning_team: 'Blue', result: 'Bomb detonated' },
        { id: 2, winning_team: 'Red', result: 'Bomb defused' },
        { id: 3, winning_team: 'Blue', result: 'Round timer expired' },
        { id: 4, winning_team: 'Red', result: 'Surrendered' },
      ],
      ...overrides,
    },
  };
}

describe('mapHenrikMatchDetail', () => {
  it('mapeia roster completo (10 jogadores, 2 times e rounds com outcomes)', () => {
    const parsed = HenrikMatchV4ResponseSchema.parse(makeRawMatchPayload());
    const detail = mapHenrikMatchDetail(parsed, 'br');

    expect(detail.available).toBe(true);
    expect(detail.isIncomplete).toBe(false);
    expect(detail.matchId).toBe(VALID_MATCH_ID);
    expect(detail.region).toBe('br');
    expect(detail.mapName).toBe('Ascent');
    expect(detail.roundsPlayed).toBe(20);
    expect(detail.teams).toHaveLength(2);
    expect(detail.players).toHaveLength(10);

    // Ordenado por ACS decrescente (index 5 tem score 5500 -> 275 ACS)
    expect(detail.players[0]?.acs).toBe(275);
    expect(detail.players[0]?.hsPct).toBe(25); // 10 / 40 = 25%
    expect(detail.players[0]?.adr).toBe(165); // 3300 / 20 = 165
    expect(detail.players[0]?.agentIconUrl).toBe(
      'https://media.valorant-api.com/agents/agent-id-5/displayicon.png',
    );

    expect(detail.rounds).toEqual([
      { roundNumber: 1, winningTeam: 'Red', outcome: 'elimination', rawResult: 'Eliminated' },
      { roundNumber: 2, winningTeam: 'Blue', outcome: 'detonated', rawResult: 'Bomb detonated' },
      { roundNumber: 3, winningTeam: 'Red', outcome: 'defused', rawResult: 'Bomb defused' },
      { roundNumber: 4, winningTeam: 'Blue', outcome: 'time', rawResult: 'Round timer expired' },
      { roundNumber: 5, winningTeam: 'Red', outcome: 'surrendered', rawResult: 'Surrendered' },
    ]);
  });

  it('mapeia roster incompleto (< 10 jogadores e campos ausentes) e marca isIncomplete', () => {
    const partialPlayers = [
      makeRawPlayer(1, 'Red', {
        name: null,
        tag: null,
        stats: {
          score: 2000,
          kills: 10,
          deaths: 8,
          assists: 2,
          headshots: 0,
          bodyshots: 0,
          legshots: 0,
        },
      }),
      makeRawPlayer(2, 'Blue'),
    ];
    const parsed = HenrikMatchV4ResponseSchema.parse(
      makeRawMatchPayload({ players: partialPlayers }),
    );
    const detail = mapHenrikMatchDetail(parsed, 'na');

    expect(detail.available).toBe(true);
    expect(detail.isIncomplete).toBe(true);
    expect(detail.players).toHaveLength(2);

    const incompletePlayer = detail.players.find((p) => p.puuid === 'puuid-red-1');
    expect(incompletePlayer).toMatchObject({
      name: '',
      tag: '',
      acs: 100,
      hsPct: null,
      adr: null,
    });
  });

  it('marca available=false quando roster esta vazio', () => {
    const parsed = HenrikMatchV4ResponseSchema.parse(makeRawMatchPayload({ players: [] }));
    const detail = mapHenrikMatchDetail(parsed, 'br');

    expect(detail.available).toBe(false);
    expect(detail.isIncomplete).toBe(true);
    expect(detail.players).toHaveLength(0);
  });

  it('mapeia partida sem rounds mantendo placar e metricas pelos rounds dos times', () => {
    const parsed = HenrikMatchV4ResponseSchema.parse(makeRawMatchPayload({ rounds: [] }));
    const detail = mapHenrikMatchDetail(parsed, 'br');

    expect(detail.available).toBe(true);
    expect(detail.isIncomplete).toBe(false);
    expect(detail.rounds).toEqual([]);
    expect(detail.roundsPlayed).toBe(20);
    expect(detail.players).toHaveLength(10);
    expect(detail.players[0]?.acs).toBe(275);
  });

  it('normaliza variantes de outcome de round', () => {
    expect(normalizeRoundOutcome('Eliminated')).toBe('elimination');
    expect(normalizeRoundOutcome('Bomb detonated')).toBe('detonated');
    expect(normalizeRoundOutcome('Bomb defused')).toBe('defused');
    expect(normalizeRoundOutcome('Round timer expired')).toBe('time');
    expect(normalizeRoundOutcome('Surrendered')).toBe('surrendered');
    expect(normalizeRoundOutcome(null)).toBe('unknown');
    expect(normalizeRoundOutcome('Something unexpected')).toBe('unknown');
  });

  it('numera rounds de 1..N tanto para rounds[].id 0-based, 1-based ou ausente', () => {
    const zeroBased = mapHenrikMatchDetail(
      HenrikMatchV4ResponseSchema.parse(
        makeRawMatchPayload({
          rounds: [
            { id: 0, winning_team: 'Red', result: 'Eliminated' },
            { id: 1, winning_team: 'Blue', result: 'Bomb defused' },
            { id: 2, winning_team: 'Red', result: 'Bomb detonated' },
          ],
        }),
      ),
      'br',
    );
    expect(zeroBased.rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3]);

    const oneBased = mapHenrikMatchDetail(
      HenrikMatchV4ResponseSchema.parse(
        makeRawMatchPayload({
          rounds: [
            { id: 1, winning_team: 'Red', result: 'Eliminated' },
            { id: 2, winning_team: 'Blue', result: 'Bomb defused' },
            { id: 3, winning_team: 'Red', result: 'Bomb detonated' },
          ],
        }),
      ),
      'br',
    );
    expect(oneBased.rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3]);

    const missingIds = mapHenrikMatchDetail(
      HenrikMatchV4ResponseSchema.parse(
        makeRawMatchPayload({
          rounds: [
            { winning_team: 'Red', result: 'Eliminated' },
            { winning_team: 'Blue', result: 'Round timer expired' },
          ],
        }),
      ),
      'br',
    );
    expect(missingIds.rounds.map((r) => r.roundNumber)).toEqual([1, 2]);
  });

  it('enriquece jogadores e rounds com elo, K/D, dano, economia, roundImpact, plant/defuse, firstBlood e clutch', () => {
    const raw = makeRawMatchPayload({
      players: [
        makeRawPlayer(1, 'Red', {
          party_id: 'party-alpha',
          economy: { loadout_value: { average: 4100 }, spent: { average: 2950 }, remaining: { average: 1150 } },
        }),
        makeRawPlayer(2, 'Red', { party_id: 'party-alpha' }),
        makeRawPlayer(3, 'Red'),
        makeRawPlayer(4, 'Red'),
        makeRawPlayer(5, 'Red'),
        makeRawPlayer(1, 'Blue'),
        makeRawPlayer(2, 'Blue'),
        makeRawPlayer(3, 'Blue'),
        makeRawPlayer(4, 'Blue'),
        makeRawPlayer(5, 'Blue'),
      ],
      kills: [
        {
          round: 0,
          time_in_round_in_ms: 10000,
          killer: { puuid: 'puuid-red-1', team: 'Red' },
          victim: { puuid: 'puuid-blue-1', team: 'Blue' },
          weapon: { name: 'Vandal' },
        },
        {
          round: 0,
          time_in_round_in_ms: 12000,
          killer: { puuid: 'puuid-red-2', team: 'Red' },
          victim: { puuid: 'puuid-red-2', team: 'Red' }, // suicídio (ignorado em killsCount)
          weapon: { name: 'Ability' },
        },
        {
          round: 0,
          time_in_round_in_ms: 13000,
          killer: { puuid: 'puuid-red-1', team: 'Red' },
          victim: { puuid: 'puuid-red-3', team: 'Red' }, // fogo amigo (ignorado em killsCount)
          weapon: { name: 'Ability' },
        },
      ],
      rounds: [
        {
          id: 0,
          winning_team: 'Red',
          result: 'Bomb detonated',
          plant: { player: { puuid: 'puuid-red-1', team: 'Red' }, site: 'B' },
          stats: [
            { player: { puuid: 'puuid-red-2' }, economy: { loadout_value: 3900, spent: 2800, remaining: 500 } },
          ],
        },
        {
          id: 1,
          winning_team: 'Blue',
          result: 'Bomb defused',
          defuse: { player: { puuid: 'puuid-blue-1', team: 'Blue' } },
        },
      ],
    });

    const parsed = HenrikMatchV4ResponseSchema.parse(raw);
    const detail = mapHenrikMatchDetail(parsed, 'br');

    expect(detail.startedAt).toBe('2026-12-28T20:00:00.000Z');
    expect(detail.durationMs).toBe(2_100_000);
    expect(detail.queueId).toBe('competitive');
    expect(detail.queueName).toBe('Competitive');

    const red1 = detail.players.find((p) => p.puuid === 'puuid-red-1')!;
    expect(red1.tierName).toBe('Ascendant 1');
    expect(red1.kd).toBe(1.33);
    expect(red1.damageDealt).toBe(2900);
    expect(red1.damageReceived).toBe(2200);
    expect(red1.damageDeltaPerRound).toBe(35);
    expect(red1.economy).toEqual({ avgLoadoutValue: 4100, avgSpent: 2950, avgRemaining: 1150 });
    expect(red1.roundImpact).toMatchObject({
      firstBloods: 1,
      firstDeaths: 0,
      plants: 1,
      defuses: 0,
    });

    const red2 = detail.players.find((p) => p.puuid === 'puuid-red-2')!;
    expect(red2.economy).toEqual({ avgLoadoutValue: 3900, avgSpent: 2800, avgRemaining: 500 });

    expect(detail.rounds[0]?.plant).toEqual({ by: 'PlayerRed1#BR1', team: 'Red', site: 'B' });
    expect(detail.rounds[0]?.firstBlood).toEqual({
      killer: 'PlayerRed1#BR1',
      killerTeam: 'Red',
      victim: 'PlayerBlue1#BR1',
      victimTeam: 'Blue',
      weapon: 'Vandal',
    });
    expect(detail.rounds[0]?.killsCount).toBe(1);
    expect(detail.rounds[1]?.defuse).toEqual({ by: 'PlayerBlue1#BR1', team: 'Blue' });
  });

  it('tolera campos opcionais malformados no detalhe sem quebrar HenrikMatchV4ResponseSchema nem HenrikMatchesV4ResponseSchema', () => {
    const rawDetail = makeRawMatchPayload({
      players: [
        makeRawPlayer(1, 'Red', { economy: 'unexpected-string' }),
        makeRawPlayer(2, 'Blue', { economy: { loadout_value: { average: 'NaN' } } }),
      ],
      rounds: [
        {
          id: 0,
          winning_team: 'Red',
          result: 'Eliminated',
          plant: { player: { puuid: 'puuid-red-1' }, site: 12345 },
          stats: [{ player: { puuid: 'puuid-red-1' }, economy: 'broken' }],
        },
      ],
    });

    const parsedDetail = HenrikMatchV4ResponseSchema.parse(rawDetail);
    const mapped = mapHenrikMatchDetail(parsedDetail, 'br');
    expect(mapped.available).toBe(true);
    expect(mapped.players[0]?.economy).toBeNull();
    expect(mapped.rounds[0]?.plant?.site).toBeNull();

    // Lista de sincronização (/v4/by-puuid/matches) continua intacta
    const parsedList = HenrikMatchesV4ResponseSchema.parse({
      status: 200,
      data: [makeRawMatchPayload().data],
    });
    expect(parsedList.data).toHaveLength(1);
  });
});

describe('GET /api/match/[region]/[matchId]', () => {
  const findMatchByIdMock = routeMocks.findMatchById;
  const getMatchDetailMock = routeMocks.getMatchDetail;

  beforeEach(() => {
    clearMatchDetailCacheForTests();
    resetCircuitBreakerForTests();
    resetRateLimitBucketsForTests();
    findMatchByIdMock.mockReset();
    getMatchDetailMock.mockReset();
  });

  afterEach(() => {
    clearMatchDetailCacheForTests();
    resetCircuitBreakerForTests();
    resetRateLimitBucketsForTests();
  });

  async function callRoute(region: string, matchId: string, ip = '10.0.0.1') {
    const request = new Request(`https://valpulse.test/api/match/${region}/${matchId}`, {
      headers: { 'x-real-ip': ip },
    });
    return GET(request, { params: Promise.resolve({ region, matchId }) });
  }

  it('rejeita matchId invalido e regiao invalida com HTTP 400 sem consultar DB ou provider', async () => {
    const res1 = await callRoute('br', 'not-a-uuid');
    expect(res1.status).toBe(400);
    const body1 = await res1.json();
    expect(body1.error.code).toBe('VALIDATION_ERROR');

    const res2 = await callRoute('br', '../etc/passwd');
    expect(res2.status).toBe(400);

    const res3 = await callRoute('mars', VALID_MATCH_ID);
    expect(res3.status).toBe(400);

    expect(findMatchByIdMock).not.toHaveBeenCalled();
    expect(getMatchDetailMock).not.toHaveBeenCalled();
  });

  it('devolve HTTP 404 para partida desconhecida no banco sem chamar provider (anti-proxy)', async () => {
    findMatchByIdMock.mockResolvedValue(null);

    const res = await callRoute('br', VALID_MATCH_ID, '10.0.0.2');
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error.code).toBe('MATCH_NOT_FOUND');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(getMatchDetailMock).not.toHaveBeenCalled();
  });

  it('devolve HTTP 200 e faz cache da partida encerrada sem repetir chamada ao provider', async () => {
    const parsed = HenrikMatchV4ResponseSchema.parse(makeRawMatchPayload());
    const mapped = mapHenrikMatchDetail(parsed, 'br');

    findMatchByIdMock.mockResolvedValue({
      matchId: VALID_MATCH_ID,
      region: 'br',
      mapName: 'Ascent',
    });
    getMatchDetailMock.mockResolvedValue(mapped);

    const res1 = await callRoute('br', VALID_MATCH_ID, '10.0.0.3');
    expect(res1.status).toBe(200);
    expect(res1.headers.get('cache-control')).toContain('public');
    const json1 = await res1.json();
    expect(json1.available).toBe(true);
    expect(json1.players).toHaveLength(10);
    // Campos internos não devem vazar na API HTTP pública
    expect(json1.players[0]).not.toHaveProperty('partyId');
    expect(json1.rounds[0]).not.toHaveProperty('killsByPuuid');
    expect(json1.rounds[0]).not.toHaveProperty('diedPuuids');

    const res2 = await callRoute('br', VALID_MATCH_ID, '10.0.0.3');
    expect(res2.status).toBe(200);
    expect(getMatchDetailMock).toHaveBeenCalledTimes(1);
  });

  it('devolve available=false quando partida existe no banco mas HenrikDev retorna 404 (partida antiga)', async () => {
    const { ProviderError } = await import('@/providers/types');
    findMatchByIdMock.mockResolvedValue({
      matchId: SECOND_MATCH_ID,
      region: 'br',
      mapName: 'Bind',
    });
    getMatchDetailMock.mockRejectedValue(
      new ProviderError('NOT_FOUND', 'Match not found', { statusCode: 404 }),
    );

    const res = await callRoute('br', SECOND_MATCH_ID, '10.0.0.4');
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.available).toBe(false);
    expect(json.players).toEqual([]);
  });

  it('aplica rate limit por IP e retorna HTTP 429 com Retry-After', async () => {
    findMatchByIdMock.mockResolvedValue(null);

    for (let i = 0; i < 20; i++) {
      const res = await callRoute('br', VALID_MATCH_ID, '10.0.0.55');
      expect(res.status).toBe(404);
    }

    const blocked = await callRoute('br', VALID_MATCH_ID, '10.0.0.55');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBeTruthy();
    expect(blocked.headers.get('cache-control')).toBe('no-store');
    const body = await blocked.json();
    expect(body.error.code).toBe('RATE_LIMITED');
  });

  it('propaga falha do provider (503 e 429) sem cachear erro', async () => {
    const { ProviderError } = await import('@/providers/types');
    findMatchByIdMock.mockResolvedValue({
      matchId: THIRD_MATCH_ID,
      region: 'br',
      mapName: 'Haven',
    });
    getMatchDetailMock.mockRejectedValueOnce(
      new ProviderError('UPSTREAM_UNAVAILABLE', 'Upstream down', { statusCode: 503 }),
    );

    const res503 = await callRoute('br', THIRD_MATCH_ID, '10.0.0.6');
    expect(res503.status).toBe(503);
    expect(res503.headers.get('cache-control')).toBe('no-store');
    const body503 = await res503.json();
    expect(body503.error.code).toBe('UPSTREAM_UNAVAILABLE');

    // Retry deve tentar chamar o provider novamente (erro não foi cacheado)
    findMatchByIdMock.mockResolvedValue({
      matchId: FOURTH_MATCH_ID,
      region: 'br',
      mapName: 'Lotus',
    });
    getMatchDetailMock.mockRejectedValueOnce(
      new ProviderError('RATE_LIMITED', 'Too many requests', {
        statusCode: 429,
        retryAfterSec: 45,
      }),
    );

    const res429 = await callRoute('br', FOURTH_MATCH_ID, '10.0.0.7');
    expect(res429.status).toBe(429);
    expect(res429.headers.get('retry-after')).toBe('45');
    expect(res429.headers.get('cache-control')).toBe('no-store');
    const body429 = await res429.json();
    expect(body429.error.code).toBe('RATE_LIMITED');
  });

  it('falha no detalhe (429, 503, timeout) nao abre o circuito compartilhado, mas respeita circuito ja aberto', async () => {
    const { ProviderError } = await import('@/providers/types');
    const { getCircuitStatus, recordProviderFailure } = await import(
      '@/services/circuit-breaker.service'
    );

    findMatchByIdMock.mockResolvedValue({
      matchId: THIRD_MATCH_ID,
      region: 'br',
      mapName: 'Haven',
    });

    getMatchDetailMock.mockRejectedValueOnce(
      new ProviderError('RATE_LIMITED', 'Rate limited', { statusCode: 429, retryAfterSec: 60 }),
    );
    expect((await callRoute('br', THIRD_MATCH_ID, '10.0.0.21')).status).toBe(429);
    expect((await getCircuitStatus('henrikdev')).isOpen).toBe(false);

    getMatchDetailMock.mockRejectedValueOnce(
      new ProviderError('UPSTREAM_UNAVAILABLE', '503', { statusCode: 503 }),
    );
    expect((await callRoute('br', THIRD_MATCH_ID, '10.0.0.22')).status).toBe(503);

    getMatchDetailMock.mockRejectedValueOnce(new ProviderError('TIMEOUT', 'Timeout'));
    expect((await callRoute('br', THIRD_MATCH_ID, '10.0.0.23')).status).toBe(503);
    expect((await getCircuitStatus('henrikdev')).isOpen).toBe(false);

    // Agora abre o circuito compartilhado externamente (como o sync de perfil faria)
    await recordProviderFailure('henrikdev', 429, 45);
    expect((await getCircuitStatus('henrikdev')).isOpen).toBe(true);

    getMatchDetailMock.mockClear();
    const blockedRes = await callRoute('br', THIRD_MATCH_ID, '10.0.0.24');
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers.get('retry-after')).toBeTruthy();
    expect(getMatchDetailMock).not.toHaveBeenCalled();
  });

  it('aplica TTL curto (CDN e memoria) para detalhe incompleto ou vazio e cache longo para completo', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-29T12:00:00.000Z'));

    try {
      const incompleteDetail = mapHenrikMatchDetail(
        HenrikMatchV4ResponseSchema.parse(
          makeRawMatchPayload({
            match_id: SECOND_MATCH_ID,
            players: [makeRawPlayer(1, 'Red'), makeRawPlayer(1, 'Blue')],
          }),
        ),
        'br',
      );
      const emptyDetail = mapHenrikMatchDetail(
        HenrikMatchV4ResponseSchema.parse(makeRawMatchPayload({ players: [] })),
        'br',
      );

      // 1. Detalhe incompleto -> Cache-Control curto (300s, nunca 86400s) e expira da memória após 5 min
      findMatchByIdMock.mockResolvedValue({
        matchId: SECOND_MATCH_ID,
        region: 'br',
        mapName: 'Bind',
      });
      getMatchDetailMock.mockResolvedValue(incompleteDetail);

      const resInc1 = await callRoute('br', SECOND_MATCH_ID, '10.0.0.31');
      expect(resInc1.status).toBe(200);
      expect(resInc1.headers.get('cache-control')).toBe('public, max-age=300, s-maxage=300');
      expect(resInc1.headers.get('cache-control')).not.toContain('86400');

      // Dentro do TTL (2 min): usa cache
      vi.advanceTimersByTime(2 * 60 * 1000);
      await callRoute('br', SECOND_MATCH_ID, '10.0.0.31');
      expect(getMatchDetailMock).toHaveBeenCalledTimes(1);

      // Após 5 min: expira e consulta o provider novamente
      vi.advanceTimersByTime(4 * 60 * 1000);
      await callRoute('br', SECOND_MATCH_ID, '10.0.0.31');
      expect(getMatchDetailMock).toHaveBeenCalledTimes(2);

      // 2. Detalhe vazio (available=false) -> Cache-Control curto e expira após 5 min
      findMatchByIdMock.mockResolvedValue({
        matchId: THIRD_MATCH_ID,
        region: 'br',
        mapName: 'Haven',
      });
      getMatchDetailMock.mockClear();
      getMatchDetailMock.mockResolvedValue(emptyDetail);

      const resEmpty1 = await callRoute('br', THIRD_MATCH_ID, '10.0.0.32');
      expect(resEmpty1.status).toBe(200);
      expect(resEmpty1.headers.get('cache-control')).toBe('public, max-age=300, s-maxage=300');

      vi.advanceTimersByTime(6 * 60 * 1000);
      await callRoute('br', THIRD_MATCH_ID, '10.0.0.32');
      expect(getMatchDetailMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
