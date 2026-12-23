import { describe, expect, it } from 'vitest';
import { computeDailyRrTimeline } from '@/domain/rr-timeline';
import { computeTodaySummary } from '@/domain/today-summary';
import type { MatchPlayerRecord, MmrEvent } from '@/domain/types';
import { formatWeekdayShortPtBr } from '@/lib/format';

function makeEvent(
  matchId: string,
  playedAt: string,
  eloAfter: number,
  rrDelta: number,
  seasonId: string | null = 'act-3',
): MmrEvent {
  return {
    matchId,
    playedAt,
    seasonId,
    seasonShort: 'e9a3',
    mapId: 'map',
    mapName: 'Ascent',
    tierId: 15,
    tierName: 'Platinum 1',
    rrAfter: Math.max(0, eloAfter % 100),
    eloAfter,
    rrDelta,
    refundedRr: 0,
  };
}

function makeMatch(
  matchId: string,
  startedAt: string,
  overrides: Partial<MatchPlayerRecord> = {},
): MatchPlayerRecord {
  return {
    matchId,
    puuid: 'puuid-1',
    region: 'br',
    platform: 'pc',
    queueId: 'competitive',
    queueName: 'Competitive',
    seasonId: 'act-3',
    mapId: 'map-1',
    mapName: 'Ascent',
    startedAt,
    durationMs: 2100000,
    roundsPlayed: 22,
    teamRedRounds: 9,
    teamBlueRounds: 13,
    winningTeam: 'Blue',
    team: 'Blue',
    won: true,
    isDraw: false,
    isRemake: false,
    agentId: 'agent-jett',
    agentName: 'Jett',
    agentIconUrl: null,
    tierIdAtMatch: 15,
    kills: 20,
    deaths: 14,
    assists: 5,
    score: 5200,
    headshots: 18,
    bodyshots: 35,
    legshots: 4,
    damageDealt: 3100,
    damageReceived: 2100,
    roundsWon: 13,
    roundsLost: 9,
    partyMembers: null,
    roundStats: null,
    ...overrides,
  };
}

function buildTimeline(
  mmrEvents: MmrEvent[],
  timezone = 'America/Sao_Paulo',
  now = new Date('2026-12-23T18:00:00.000Z'), // 15:00 BRT on 2026-12-23
) {
  const todaySummary = computeTodaySummary({
    mmrEvents,
    matches: [],
    currentElo: 1400,
    timezone,
    now,
  });
  const rrTimeline = computeDailyRrTimeline({
    mmrEvents,
    todaySummary,
    timezone,
    now,
  });
  return { todaySummary, rrTimeline };
}

describe('computeDailyRrTimeline', () => {
  it('suporta mais de 30 eventos na janela de 7 dias e soma total igual aos dias exibidos', () => {
    // 35 events across 7 days (5 per day)
    const events: MmrEvent[] = [];
    let elo = 1200;
    const dates = [
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
    ];
    let idx = 0;
    for (const date of dates) {
      for (let g = 0; g < 5; g++) {
        const delta = g % 2 === 0 ? 20 : -15; // +20, -15, +20, -15, +20 = +30 per day
        elo += delta;
        const hour = 14 + g;
        events.push(makeEvent(`m-${idx++}`, `${date}T${String(hour).padStart(2, '0')}:00:00.000Z`, elo, delta));
      }
    }

    const { todaySummary, rrTimeline } = buildTimeline(events);

    expect(rrTimeline.days).toHaveLength(7);
    expect(rrTimeline.days[0]?.localDate).toBe('2026-12-17');
    expect(rrTimeline.days[6]?.localDate).toBe('2026-12-23');
    expect(rrTimeline.days[6]?.isToday).toBe(true);
    expect(rrTimeline.totalMatchesCount).toBe(35);

    for (const day of rrTimeline.days) {
      expect(day.matchesCount).toBe(5);
      expect(day.rrNet).toBe(30);
    }

    expect(rrTimeline.days[6]?.rrNet).toBe(todaySummary.rrNet);
    const sumOfDays = rrTimeline.days.reduce((acc, d) => acc + (d.rrNet ?? 0), 0);
    expect(rrTimeline.totalRrNet).toBe(sumOfDays);
    expect(rrTimeline.totalRrNet).toBe(210);
  });

  it('agrupa corretamente eventos perto da meia-noite local em America/Sao_Paulo', () => {
    // 2026-12-23T02:30:00Z = 2026-12-22 23:30 BRT (ontem)
    // 2026-12-23T03:05:00Z = 2026-12-23 00:05 BRT (hoje)
    const events: MmrEvent[] = [
      makeEvent('late-yesterday', '2026-12-23T02:30:00.000Z', 1320, 20),
      makeEvent('early-today', '2026-12-23T03:05:00.000Z', 1305, -15),
    ];

    const { todaySummary, rrTimeline } = buildTimeline(
      events,
      'America/Sao_Paulo',
      new Date('2026-12-23T15:00:00.000Z'),
    );

    const yesterday = rrTimeline.days.find((d) => d.localDate === '2026-12-22');
    const today = rrTimeline.days.find((d) => d.localDate === '2026-12-23');

    expect(yesterday?.rrNet).toBe(20);
    expect(yesterday?.matchesCount).toBe(1);
    expect(today?.rrNet).toBe(-15);
    expect(today?.rrNet).toBe(todaySummary.rrNet);
    expect(rrTimeline.totalRrNet).toBe(5);
  });

  it('diferencia dia vazio (null) de dia com saldo 0', () => {
    const events: MmrEvent[] = [
      // 2026-12-21: +20 e -20 -> saldo 0 (com dados!)
      makeEvent('d1-a', '2026-12-21T15:00:00.000Z', 1320, 20),
      makeEvent('d1-b', '2026-12-21T16:00:00.000Z', 1300, -20),
      // 2026-12-22: sem eventos -> null
      // 2026-12-23 (hoje): sem eventos -> null
    ];

    const { rrTimeline } = buildTimeline(events);

    const zeroDay = rrTimeline.days.find((d) => d.localDate === '2026-12-21');
    const emptyPastDay = rrTimeline.days.find((d) => d.localDate === '2026-12-22');
    const emptyToday = rrTimeline.days.find((d) => d.localDate === '2026-12-23');

    expect(zeroDay?.rrNet).toBe(0);
    expect(zeroDay?.matchesCount).toBe(2);
    expect(emptyPastDay?.rrNet).toBeNull();
    expect(emptyPastDay?.matchesCount).toBe(0);
    expect(emptyToday?.rrNet).toBeNull();
    expect(emptyToday?.matchesCount).toBe(0);
    expect(rrTimeline.totalRrNet).toBe(0);
  });

  it('retorna totalRrNet null quando nenhum dos 7 dias tem dados', () => {
    const { rrTimeline } = buildTimeline([]);
    expect(rrTimeline.days.every((d) => d.rrNet === null)).toBe(true);
    expect(rrTimeline.totalRrNet).toBeNull();
    expect(rrTimeline.totalMatchesCount).toBe(0);
  });

  it('usa soma de deltas quando há troca de ato, season nula ou elo 0 em dia passado', () => {
    const events: MmrEvent[] = [
      // 2026-12-20: troca de ato no meio do dia (elo reseta de 1320 para 1000)
      makeEvent('act-a', '2026-12-20T14:00:00.000Z', 1320, 20, 'act-3'),
      makeEvent('act-b', '2026-12-20T16:00:00.000Z', 1000, -5, 'act-4'),
      // 2026-12-21: season nula
      makeEvent('null-a', '2026-12-21T14:00:00.000Z', 1400, 18, null),
      makeEvent('null-b', '2026-12-21T16:00:00.000Z', 1200, -10, null),
      // 2026-12-22: colocação com elo 0
      makeEvent('zero-elo-a', '2026-12-22T14:00:00.000Z', 0, 0, 'act-4'),
      makeEvent('zero-elo-b', '2026-12-22T16:00:00.000Z', 1218, 18, 'act-4'),
    ];

    const { rrTimeline } = buildTimeline(events);

    expect(rrTimeline.days.find((d) => d.localDate === '2026-12-20')?.rrNet).toBe(15);
    expect(rrTimeline.days.find((d) => d.localDate === '2026-12-21')?.rrNet).toBe(8);
    expect(rrTimeline.days.find((d) => d.localDate === '2026-12-22')?.rrNet).toBe(18);
    expect(rrTimeline.totalRrNet).toBe(41);
  });

  it('não ancora dia passado no dia anterior quando há buraco no histórico', () => {
    // 2026-12-20 termina em elo 1300
    // 2026-12-21 tem buraco (partidas não registradas levaram elo para 1330)
    // 2026-12-22 tem 1 partida com eloAfter 1350 e rrDelta +20
    const events: MmrEvent[] = [
      makeEvent('d-20', '2026-12-20T18:00:00.000Z', 1300, 15),
      makeEvent('d-22', '2026-12-22T18:00:00.000Z', 1350, 20),
    ];

    const { rrTimeline } = buildTimeline(events);

    expect(rrTimeline.days.find((d) => d.localDate === '2026-12-20')?.rrNet).toBe(15);
    expect(rrTimeline.days.find((d) => d.localDate === '2026-12-21')?.rrNet).toBeNull();
    // Must be 20 (1350 - (1350 - 20)), NOT 50 (1350 - 1300)
    expect(rrTimeline.days.find((d) => d.localDate === '2026-12-22')?.rrNet).toBe(20);
    expect(rrTimeline.totalRrNet).toBe(35);
  });

  it('reutiliza o cálculo de today-summary para hoje e mantém total igual à soma dos dias', () => {
    // Ontem termina em 1313, hoje tem derrota de -21 que leva elo a 1300 (ancorado em ontem -> -13)
    const events: MmrEvent[] = [
      makeEvent('y', '2026-12-22T18:00:00.000Z', 1313, 6),
      makeEvent('t', '2026-12-23T15:00:00.000Z', 1300, -21),
    ];

    const { todaySummary, rrTimeline } = buildTimeline(events);

    expect(todaySummary.rrNet).toBe(-13);
    expect(rrTimeline.days.find((d) => d.localDate === '2026-12-22')?.rrNet).toBe(6);
    expect(rrTimeline.days.find((d) => d.localDate === '2026-12-23')?.rrNet).toBe(-13);
    expect(rrTimeline.totalRrNet).toBe(-7); // 6 + (-13)
  });

  it('espelha todaySummary quando há partida hoje sem evento de RR (rrNet 0, 1 jogo)', () => {
    const now = new Date('2026-12-23T18:00:00.000Z');
    const todayMatch: MatchPlayerRecord = {
      matchId: 'match-today-no-rr',
      puuid: 'puuid-1',
      region: 'br',
      platform: 'pc',
      queueId: 'competitive',
      queueName: 'Competitive',
      seasonId: 'act-3',
      mapId: 'map-1',
      mapName: 'Ascent',
      startedAt: '2026-12-23T16:00:00.000Z',
      durationMs: 2100000,
      roundsPlayed: 22,
      teamRedRounds: 9,
      teamBlueRounds: 13,
      winningTeam: 'Blue',
      team: 'Blue',
      won: true,
      isDraw: false,
      isRemake: false,
      agentId: 'agent-jett',
      agentName: 'Jett',
      agentIconUrl: null,
      tierIdAtMatch: 15,
      kills: 20,
      deaths: 14,
      assists: 5,
      score: 5200,
      headshots: 18,
      bodyshots: 35,
      legshots: 4,
      damageDealt: 3100,
      damageReceived: 2100,
      roundsWon: 13,
      roundsLost: 9,
      partyMembers: null,
      roundStats: null,
    };

    const todaySummary = computeTodaySummary({
      mmrEvents: [],
      matches: [todayMatch],
      currentElo: 1400,
      timezone: 'America/Sao_Paulo',
      now,
    });
    const rrTimeline = computeDailyRrTimeline({
      mmrEvents: [],
      todaySummary,
      timezone: 'America/Sao_Paulo',
      now,
    });

    const today = rrTimeline.days.find((d) => d.localDate === '2026-12-23');
    expect(todaySummary.matchesCount).toBe(1);
    expect(todaySummary.rrNet).toBe(0);
    expect(today?.rrNet).toBe(0);
    expect(today?.matchesCount).toBe(1);
    expect(rrTimeline.totalRrNet).toBe(0);
    expect(rrTimeline.totalMatchesCount).toBe(1);
  });

  it('formata rótulo do dia da semana em pt-BR em UTC a partir da chave de data', () => {
    // 2026-12-23 is Wednesday (quarta-feira)
    expect(formatWeekdayShortPtBr('2026-12-23').toLowerCase()).toBe('qua');
    expect(formatWeekdayShortPtBr('2026-12-20').toLowerCase()).toBe('dom');
  });

  it('mostra partidas competitivas em dias passados sem evento de RR com rrNet null sem alterar totalRrNet', () => {
    const now = new Date('2026-12-23T18:00:00.000Z');
    const events: MmrEvent[] = [
      makeEvent('ev-20', '2026-12-20T18:00:00.000Z', 1320, 20),
    ];
    const matches: MatchPlayerRecord[] = [
      // 17/12: 1 partida sem evento de RR
      makeMatch('m-17-1', '2026-12-17T18:00:00.000Z'),
      // 18/12: 4 partidas sem evento de RR
      makeMatch('m-18-1', '2026-12-18T14:00:00.000Z'),
      makeMatch('m-18-2', '2026-12-18T15:00:00.000Z'),
      makeMatch('m-18-3', '2026-12-18T16:00:00.000Z'),
      makeMatch('m-18-4', '2026-12-18T17:00:00.000Z'),
    ];

    const todaySummary = computeTodaySummary({
      mmrEvents: events,
      matches,
      currentElo: 1320,
      timezone: 'America/Sao_Paulo',
      now,
    });
    const rrTimeline = computeDailyRrTimeline({
      mmrEvents: events,
      matches,
      todaySummary,
      timezone: 'America/Sao_Paulo',
      now,
    });

    const day17 = rrTimeline.days.find((d) => d.localDate === '2026-12-17');
    const day18 = rrTimeline.days.find((d) => d.localDate === '2026-12-18');
    const day20 = rrTimeline.days.find((d) => d.localDate === '2026-12-20');

    expect(day17?.rrNet).toBeNull();
    expect(day17?.matchesCount).toBe(1);
    expect(day18?.rrNet).toBeNull();
    expect(day18?.matchesCount).toBe(4);
    expect(day20?.rrNet).toBe(20);
    expect(day20?.matchesCount).toBe(1);
    expect(rrTimeline.totalRrNet).toBe(20);
    expect(rrTimeline.totalMatchesCount).toBe(6);
  });

  it('retorna totalRrNet null e totalMatchesCount > 0 quando só há partidas passadas sem RR', () => {
    const now = new Date('2026-12-23T18:00:00.000Z');
    const matches: MatchPlayerRecord[] = [
      makeMatch('m-17-1', '2026-12-17T18:00:00.000Z'),
      makeMatch('m-18-1', '2026-12-18T15:00:00.000Z'),
    ];

    const todaySummary = computeTodaySummary({
      mmrEvents: [],
      matches,
      currentElo: 1320,
      timezone: 'America/Sao_Paulo',
      now,
    });
    const rrTimeline = computeDailyRrTimeline({
      mmrEvents: [],
      matches,
      todaySummary,
      timezone: 'America/Sao_Paulo',
      now,
    });

    expect(rrTimeline.totalRrNet).toBeNull();
    expect(rrTimeline.totalMatchesCount).toBe(2);
  });

  it('usa a união de matchId sem duplicar quando o dia tem eventos de RR e partidas extras sem RR', () => {
    const now = new Date('2026-12-23T18:00:00.000Z');
    const events: MmrEvent[] = [
      makeEvent('shared-1', '2026-12-19T14:00:00.000Z', 1320, 20),
      makeEvent('event-only-2', '2026-12-19T15:00:00.000Z', 1305, -15),
    ];
    const matches: MatchPlayerRecord[] = [
      // Mesmo matchId do evento (não deve duplicar)
      makeMatch('shared-1', '2026-12-19T14:00:00.000Z'),
      // Mesmo matchId repetido na lista de partidas (não deve duplicar)
      makeMatch('shared-1', '2026-12-19T14:00:00.000Z'),
      // Partida extra sem evento de RR
      makeMatch('match-only-3', '2026-12-19T16:00:00.000Z'),
    ];

    const todaySummary = computeTodaySummary({
      mmrEvents: events,
      matches,
      currentElo: 1305,
      timezone: 'America/Sao_Paulo',
      now,
    });
    const rrTimeline = computeDailyRrTimeline({
      mmrEvents: events,
      matches,
      todaySummary,
      timezone: 'America/Sao_Paulo',
      now,
    });

    const day19 = rrTimeline.days.find((d) => d.localDate === '2026-12-19');
    expect(day19?.rrNet).toBe(5);
    expect(day19?.matchesCount).toBe(3);
    expect(rrTimeline.totalMatchesCount).toBe(3);
  });

  it('ignora remakes e partidas não-competitivas em dias passados', () => {
    const now = new Date('2026-12-23T18:00:00.000Z');
    const matches: MatchPlayerRecord[] = [
      makeMatch('remake-1', '2026-12-18T14:00:00.000Z', { isRemake: true }),
      makeMatch('unrated-1', '2026-12-18T15:00:00.000Z', { queueId: 'unrated', queueName: 'Unrated' }),
      makeMatch('dm-1', '2026-12-18T16:00:00.000Z', { queueId: 'deathmatch', queueName: 'Deathmatch' }),
      makeMatch('comp-1', '2026-12-18T17:00:00.000Z'),
    ];

    const todaySummary = computeTodaySummary({
      mmrEvents: [],
      matches,
      currentElo: 1300,
      timezone: 'America/Sao_Paulo',
      now,
    });
    const rrTimeline = computeDailyRrTimeline({
      mmrEvents: [],
      matches,
      todaySummary,
      timezone: 'America/Sao_Paulo',
      now,
    });

    const day18 = rrTimeline.days.find((d) => d.localDate === '2026-12-18');
    expect(day18?.rrNet).toBeNull();
    expect(day18?.matchesCount).toBe(1);
    expect(rrTimeline.totalMatchesCount).toBe(1);
  });

  it('mantém compatibilidade quando matches é omitido', () => {
    const now = new Date('2026-12-23T18:00:00.000Z');
    const events: MmrEvent[] = [
      makeEvent('ev-21', '2026-12-21T18:00:00.000Z', 1318, 18),
    ];

    const todaySummary = computeTodaySummary({
      mmrEvents: events,
      matches: [],
      currentElo: 1318,
      timezone: 'America/Sao_Paulo',
      now,
    });
    const rrTimeline = computeDailyRrTimeline({
      mmrEvents: events,
      todaySummary,
      timezone: 'America/Sao_Paulo',
      now,
    });

    expect(rrTimeline.days.find((d) => d.localDate === '2026-12-21')?.matchesCount).toBe(1);
    expect(rrTimeline.days.find((d) => d.localDate === '2026-12-21')?.rrNet).toBe(18);
    expect(rrTimeline.totalRrNet).toBe(18);
    expect(rrTimeline.totalMatchesCount).toBe(1);
  });
});
