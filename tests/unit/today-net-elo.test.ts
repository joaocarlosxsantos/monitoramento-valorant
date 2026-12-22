import { describe, expect, it } from 'vitest';
import { computeTodaySummary } from '@/domain/today-summary';
import type { MmrEvent } from '@/domain/types';

const event = (matchId: string, playedAt: string, eloAfter: number, rrDelta: number, seasonId: string | null = 'act-3'): MmrEvent => ({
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

  it('usa a soma quando o ato troca no meio do dia', () => {
    const summary = summarize([
      event('y', '2026-12-21T18:00:00Z', 1300, 10),
      event('a', '2026-12-22T12:00:00Z', 1320, 20),
      event('b', '2026-12-22T15:00:00Z', 1000, 0, 'act-4'),
    ]);
    expect(summary.rrNet).toBe(20);
    expect(summary.eloStartOfDay).toBe(1300);
  });

  it('segue o elo com dois eventos hoje e nenhum anterior', () => {
    const summary = summarize([
      event('a', '2026-12-22T12:00:00Z', 1313, 6),
      event('b', '2026-12-22T15:00:00Z', 1300, -21),
    ]);
    expect(summary.rrNet).toBe(-7);
    expect(summary.eloStartOfDay).toBe(1307);
  });

  it('não trata ato nulo como mesmo ato', () => {
    const summary = summarize([
      event('y', '2026-12-21T18:00:00Z', 1500, 10, null),
      event('t', '2026-12-22T15:00:00Z', 1200, 0, null),
    ]);
    expect(summary.rrNet).toBe(0);
    expect(summary.eloStartOfDay).toBe(1200);
  });

  it('ignora colocação sem elo de ontem', () => {
    const summary = summarize([
      event('y', '2026-12-21T18:00:00Z', 0, 0),
      event('t', '2026-12-22T15:00:00Z', 1200, 0),
    ]);
    expect(summary.rrNet).toBe(0);
    expect(summary.eloStartOfDay).toBe(1200);
  });

  it('usa a soma quando há colocação sem elo dentro do dia', () => {
    const summary = summarize([
      event('y', '2026-12-21T18:00:00Z', 0, 0),
      event('a', '2026-12-22T11:00:00Z', 0, 0),
      event('b', '2026-12-22T12:00:00Z', 1200, 0),
      event('c', '2026-12-22T15:00:00Z', 1218, 18),
    ]);
    expect(summary.rrNet).toBe(18);
  });
});
