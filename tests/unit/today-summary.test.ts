import { describe, expect, it } from 'vitest';
import { computeTodaySummary } from '@/domain/today-summary';
import type { MatchPlayerRecord, MmrEvent } from '@/domain/types';

function makeMatch(overrides: Partial<MatchPlayerRecord> = {}): MatchPlayerRecord {
  return {
    matchId: 'm-1',
    puuid: 'p-1',
    region: 'br',
    platform: 'pc',
    queueId: 'competitive',
    queueName: 'Competitivo',
    seasonId: 's-1',
    mapId: null,
    mapName: 'Ascent',
    startedAt: '2026-12-22T15:00:00.000Z',
    durationMs: 2000000,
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
    assists: 5,
    score: 5000,
    headshots: 15,
    bodyshots: 30,
    legshots: 5,
    damageDealt: 3000,
    damageReceived: 2000,
    roundsWon: 13,
    roundsLost: 7,
    partyMembers: null,
    roundStats: null,
    ...overrides,
  };
}

function makeEvent(overrides: Partial<MmrEvent> = {}): MmrEvent {
  return {
    matchId: 'm-1',
    playedAt: '2026-12-22T15:30:00.000Z',
    seasonId: 's-1',
    seasonShort: 'e9a3',
    mapId: null,
    mapName: 'Ascent',
    tierId: 22,
    tierName: 'Ascendant 2',
    rrAfter: 68,
    eloAfter: 1968,
    rrDelta: 24,
    refundedRr: 0,
    ...overrides,
  };
}

describe('computeTodaySummary', () => {
  it('calcula rrGained, rrLost, rrNet, elo inicial/final e metricas de combate do dia', () => {
    const now = new Date('2026-12-22T18:00:00.000Z'); // 15:00 BRT

    const events: MmrEvent[] = [
      makeEvent({ matchId: 'm-1', playedAt: '2026-12-22T14:00:00.000Z', rrDelta: 22, eloAfter: 1942 }),
      makeEvent({ matchId: 'm-2', playedAt: '2026-12-22T15:30:00.000Z', rrDelta: -17, eloAfter: 1925 }),
      makeEvent({ matchId: 'm-3', playedAt: '2026-12-22T17:00:00.000Z', rrDelta: 24, eloAfter: 1949 }),
      // Yesterday event (must be excluded)
      makeEvent({ matchId: 'm-old', playedAt: '2026-12-21T20:00:00.000Z', rrDelta: -20, eloAfter: 1920 }),
    ];

    const matches: MatchPlayerRecord[] = [
      makeMatch({ matchId: 'm-1', startedAt: '2026-12-22T13:30:00.000Z', won: true, kills: 20, deaths: 10 }),
      makeMatch({ matchId: 'm-2', startedAt: '2026-12-22T15:00:00.000Z', won: false, kills: 14, deaths: 18 }),
      makeMatch({ matchId: 'm-3', startedAt: '2026-12-22T16:30:00.000Z', won: true, kills: 26, deaths: 12 }),
      makeMatch({ matchId: 'm-old', startedAt: '2026-12-21T19:30:00.000Z', won: false }),
    ];

    const summary = computeTodaySummary({
      mmrEvents: events,
      matches,
      currentElo: 1949,
      timezone: 'America/Sao_Paulo',
      now,
    });

    expect(summary.localDate).toBe('2026-12-22');
    expect(summary.matchesCount).toBe(3);
    expect(summary.wins).toBe(2);
    expect(summary.losses).toBe(1);
    expect(summary.rrGained).toBe(46);
    expect(summary.rrLost).toBe(17);
    expect(summary.rrNet).toBe(29);
    expect(summary.eloStartOfDay).toBe(1920);
    expect(summary.eloEndOfDay).toBe(1949);
    expect(summary.kd).toBe(1.5); // 60 / 40
    expect(summary.partialStats).toBe(false);
    expect(summary.streak).toEqual({ type: 'win', count: 1 });
  });

  it('respeita virada de meia-noite em fusos IANA diferentes (America/Sao_Paulo vs Asia/Tokyo)', () => {
    // 2026-12-22T16:00:00Z -> 13:00 em Sao Paulo (22/12) e 01:00 em Tokyo (23/12)
    const now = new Date('2026-12-22T16:00:00.000Z');
    // Partida as 14:30Z -> 11:30 em Sao Paulo (22/12) e 23:30 em Tokyo (22/12 - ontem em Tokyo!)
    const ev = makeEvent({ matchId: 'm-tz', playedAt: '2026-12-22T14:30:00.000Z', rrDelta: 20, eloAfter: 1950 });
    const match = makeMatch({ matchId: 'm-tz', startedAt: '2026-12-22T14:00:00.000Z' });

    const brSummary = computeTodaySummary({
      mmrEvents: [ev],
      matches: [match],
      currentElo: 1950,
      timezone: 'America/Sao_Paulo',
      now,
    });
    expect(brSummary.localDate).toBe('2026-12-22');
    expect(brSummary.matchesCount).toBe(1);
    expect(brSummary.rrNet).toBe(20);

    const jpSummary = computeTodaySummary({
      mmrEvents: [ev],
      matches: [match],
      currentElo: 1950,
      timezone: 'Asia/Tokyo',
      now,
    });
    expect(jpSummary.localDate).toBe('2026-12-23');
    expect(jpSummary.matchesCount).toBe(0);
    expect(jpSummary.rrNet).toBe(0);
  });

  it('exclui remakes de W/L e metricas, mas mantem empates sem distorcer Win%', () => {
    const now = new Date('2026-12-22T18:00:00.000Z');

    const events: MmrEvent[] = [
      makeEvent({ matchId: 'm-win', playedAt: '2026-12-22T14:00:00.000Z', rrDelta: 20, eloAfter: 1920 }),
      makeEvent({ matchId: 'm-draw', playedAt: '2026-12-22T15:00:00.000Z', rrDelta: 2, eloAfter: 1922 }),
      makeEvent({ matchId: 'm-remake', playedAt: '2026-12-22T16:00:00.000Z', rrDelta: 0, eloAfter: 1922 }),
    ];

    const matches: MatchPlayerRecord[] = [
      makeMatch({ matchId: 'm-win', startedAt: '2026-12-22T13:30:00.000Z', won: true, roundsPlayed: 20 }),
      makeMatch({
        matchId: 'm-draw',
        startedAt: '2026-12-22T14:30:00.000Z',
        won: false,
        isDraw: true,
        roundsPlayed: 28,
        roundsWon: 14,
        roundsLost: 14,
      }),
      makeMatch({
        matchId: 'm-remake',
        startedAt: '2026-12-22T15:45:00.000Z',
        won: false,
        roundsPlayed: 2,
        roundsWon: 1,
        roundsLost: 1,
        kills: 0,
        deaths: 2,
      }),
    ];

    const summary = computeTodaySummary({
      mmrEvents: events,
      matches,
      currentElo: 1922,
      timezone: 'America/Sao_Paulo',
      now,
    });

    expect(summary.wins).toBe(1);
    expect(summary.losses).toBe(0);
    expect(summary.draws).toBe(1);
    expect(summary.winRate).toBe(100); // Draw excluded from Win% denominator
    expect(summary.rrGained).toBe(22); // +20 win + +2 performance bonus on draw
    expect(summary.rrLost).toBe(0);
    expect(summary.rrNet).toBe(22);
    expect(summary.matchesCount).toBe(2); // Remake excluded
  });

  it('sinaliza partialStats quando existe evento de MMR hoje sem partida detalhada ainda', () => {
    const now = new Date('2026-12-22T18:00:00.000Z');
    const summary = computeTodaySummary({
      mmrEvents: [makeEvent({ matchId: 'm-missing', playedAt: '2026-12-22T17:30:00.000Z', rrDelta: 18 })],
      matches: [],
      currentElo: 1968,
      timezone: 'America/Sao_Paulo',
      now,
    });

    expect(summary.partialStats).toBe(true);
    expect(summary.rrGained).toBe(18);
    expect(summary.rrNet).toBe(18);
    expect(summary.matchesCount).toBe(1);
  });

  const summarize = (match: Partial<MatchPlayerRecord>, rrDelta: number) =>
    computeTodaySummary({
      mmrEvents: [makeEvent({ rrDelta })],
      matches: [makeMatch(match)],
      currentElo: 1968,
      timezone: 'America/Sao_Paulo',
      now: new Date('2026-12-22T18:00:00.000Z'),
    });

  it.each([
    ['remake 1-1', { roundsPlayed: 2, roundsWon: 1, roundsLost: 1, won: false, isDraw: true }, 0, 0, 0, 0, true],
    ['remake 2-1 com penalidade', { roundsPlayed: 3, roundsWon: 2, roundsLost: 1 }, -3, 0, 0, 0, true],
    ['5 rounds sem delta', { roundsPlayed: 5, roundsWon: 3, roundsLost: 2 }, 0, 0, 0, 0, true],
    ['4 rounds com RR negativo', { roundsPlayed: 4, won: false, isRemake: true }, -18, 1, 1, 0, false],
    ['empate 12-12', { roundsPlayed: 24, roundsWon: 12, roundsLost: 12, won: false, isDraw: true }, 0, 1, 0, 1, false],
    ['partida normal 13-7', {}, 24, 1, 0, 0, false],
  ])('%s', (_label, match, rrDelta, count, losses, draws, remake) => {
    const summary = summarize(match, rrDelta);

    expect(summary.matchesCount).toBe(count);
    expect(summary.losses).toBe(losses);
    expect(summary.draws).toBe(draws);
    expect(summary.matches[0]?.isRemake).toBe(remake);
  });
});
