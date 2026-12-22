import { describe, expect, it } from 'vitest';
import { computeTodaySummary } from '@/domain/today-summary';
import { MockValorantProvider } from '@/providers/mock/provider';
import { ProviderError } from '@/providers/types';

describe('MockValorantProvider', () => {
  it('retorna conta demo com 4 partidas de hoje e saldo +48 RR (+65 / -17)', async () => {
    const fixedNow = new Date('2026-12-22T18:00:00.000Z');
    const provider = new MockValorantProvider(() => fixedNow);

    const account = await provider.getAccountByRiotId({ name: 'Demo', tag: 'VAL', region: 'br' });
    const [mmr, history, matches] = await Promise.all([
      provider.getCurrentMmr({ region: account.region, platform: account.platform, puuid: account.puuid }),
      provider.getMmrHistory({ region: account.region, platform: account.platform, puuid: account.puuid }),
      provider.getRecentMatches({ region: account.region, platform: account.platform, puuid: account.puuid }),
    ]);

    expect(account.gameName).toBe('Demo');
    expect(account.tagLine).toBe('VAL');
    expect(mmr.currentTierName).toBe('Ascendant 2');
    expect(history.length).toBe(20);
    expect(matches.length).toBe(20);

    const today = computeTodaySummary({
      mmrEvents: history,
      matches,
      currentElo: mmr.currentElo,
      timezone: 'America/Sao_Paulo',
      now: fixedNow,
    });

    expect(today.matchesCount).toBe(4);
    expect(today.wins).toBe(3);
    expect(today.losses).toBe(1);
    expect(today.rrGained).toBe(65);
    expect(today.rrLost).toBe(17);
    expect(today.rrNet).toBe(48);
  });

  it('dispara NOT_FOUND para conta de teste notfound#404', async () => {
    const provider = new MockValorantProvider();
    await expect(
      provider.getAccountByRiotId({ name: 'notfound', tag: '404', region: 'br' }),
    ).rejects.toThrow(ProviderError);
  });
});
