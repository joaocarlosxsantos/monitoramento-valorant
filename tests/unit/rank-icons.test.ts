import { describe, expect, it } from 'vitest';
import {
  COMPETITIVE_TIER_TABLE_UUID,
  getRankIconUrl,
  isValidRankTierId,
  TIER_MAP,
} from '@/domain/ranks';

describe('rank icons helper', () => {
  it('returns official valorant-api.com URLs for tier 0 and tiers 3..27', () => {
    const base = `https://media.valorant-api.com/competitivetiers/${COMPETITIVE_TIER_TABLE_UUID}`;

    expect(getRankIconUrl(0)).toBe(`${base}/0/smallicon.png`);
    expect(getRankIconUrl(0, 'large')).toBe(`${base}/0/largeicon.png`);
    expect(getRankIconUrl(15, 'small')).toBe(`${base}/15/smallicon.png`);
    expect(getRankIconUrl(16, 'large')).toBe(`${base}/16/largeicon.png`);
    expect(getRankIconUrl(17)).toBe(`${base}/17/smallicon.png`);
    expect(getRankIconUrl(27, 'large')).toBe(`${base}/27/largeicon.png`);

    for (let tier = 3; tier <= 27; tier += 1) {
      expect(isValidRankTierId(tier)).toBe(true);
      expect(getRankIconUrl(tier, 'small')).toBe(`${base}/${tier}/smallicon.png`);
      expect(getRankIconUrl(tier, 'large')).toBe(`${base}/${tier}/largeicon.png`);
      expect(TIER_MAP[tier]).toBeDefined();
    }
  });

  it('returns null for unused (1, 2) and unknown/invalid tiers', () => {
    const invalidInputs: Array<number | null | undefined> = [
      1,
      2,
      -1,
      28,
      999,
      15.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      null,
      undefined,
    ];

    for (const input of invalidInputs) {
      expect(isValidRankTierId(input)).toBe(false);
      expect(getRankIconUrl(input)).toBeNull();
      expect(getRankIconUrl(input, 'large')).toBeNull();
    }
  });
});
