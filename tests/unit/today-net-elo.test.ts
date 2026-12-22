import { describe, expect, it } from 'vitest';
import { computeTodaySummary } from '@/domain/today-summary';
import type { MmrEvent } from '@/domain/types';

const event = (matchId: string, playedAt: string, eloAfter: number, rrDelta: number, seasonId = 'act-3'): MmrEvent => ({
  matchId,
  playedAt,
  seasonId,
  seasonShort: 'e9a3',
  mapId: 'map',
  mapName: 'Ascent',
  tierId: 15,
  tierName: 'Platinum 1',
  rrAfter: eloAfter % 100,
  eloAfter,
  rrDelta,
  refundedRr: 0,
});

const summarize = (mmrEvents: MmrEvent[]) =>
  computeTodaySummary({
    mmrEvents,
    matches: [],
    currentElo: 1300,
    timezone: 'America/Sao_Paulo',
    now: new Date('2026-12-22T18:00:00Z'),
  });

describe('saldo de RR do dia', () => {
  it('bate com a variação de elo quando há elo anterior', () => {
    const summary = summarize([
      event('y', '2026-12-21T18:00:00Z', 1313, 6),
      event('t', '2026-12-22T15:00:00Z', 1300, -21),
    ]);
    expect(summary.rrNet).toBe(-13);
    expect(summary.eloStartOfDay).toBe(1313);
    expect(summary.eloEndOfDay).toBe(1300);
    expect(summary.rrLost).toBe(21);
    expect(summary.rrGained).toBe(0);
  });

  it('mantém a soma sem elo anterior ou quando o anterior é de outro ato', () => {
    const today = event('t', '2026-12-22T15:00:00Z', 1300, -21);
    expect(summarize([today]).rrNet).toBe(-21);
    expect(summarize([event('old', '2026-12-10T18:00:00Z', 1900, 10, 'act-2'), today]).rrNet).toBe(-21);
  });
});
