import type { MmrSnapshot, RankSummary } from './types';

export interface TierMeta {
  id: number;
  name: string;
  division:
    | 'Unranked'
    | 'Iron'
    | 'Bronze'
    | 'Silver'
    | 'Gold'
    | 'Platinum'
    | 'Diamond'
    | 'Ascendant'
    | 'Immortal'
    | 'Radiant';
  accentHex: string;
}

export const TIER_MAP: Record<number, TierMeta> = {
  0: { id: 0, name: 'Unranked', division: 'Unranked', accentHex: '#64748B' },
  3: { id: 3, name: 'Iron 1', division: 'Iron', accentHex: '#71717A' },
  4: { id: 4, name: 'Iron 2', division: 'Iron', accentHex: '#71717A' },
  5: { id: 5, name: 'Iron 3', division: 'Iron', accentHex: '#71717A' },
  6: { id: 6, name: 'Bronze 1', division: 'Bronze', accentHex: '#B45309' },
  7: { id: 7, name: 'Bronze 2', division: 'Bronze', accentHex: '#B45309' },
  8: { id: 8, name: 'Bronze 3', division: 'Bronze', accentHex: '#B45309' },
  9: { id: 9, name: 'Silver 1', division: 'Silver', accentHex: '#CBD5E1' },
  10: { id: 10, name: 'Silver 2', division: 'Silver', accentHex: '#CBD5E1' },
  11: { id: 11, name: 'Silver 3', division: 'Silver', accentHex: '#CBD5E1' },
  12: { id: 12, name: 'Gold 1', division: 'Gold', accentHex: '#F59E0B' },
  13: { id: 13, name: 'Gold 2', division: 'Gold', accentHex: '#F59E0B' },
  14: { id: 14, name: 'Gold 3', division: 'Gold', accentHex: '#F59E0B' },
  15: { id: 15, name: 'Platinum 1', division: 'Platinum', accentHex: '#06B6D4' },
  16: { id: 16, name: 'Platinum 2', division: 'Platinum', accentHex: '#06B6D4' },
  17: { id: 17, name: 'Platinum 3', division: 'Platinum', accentHex: '#06B6D4' },
  18: { id: 18, name: 'Diamond 1', division: 'Diamond', accentHex: '#C084FC' },
  19: { id: 19, name: 'Diamond 2', division: 'Diamond', accentHex: '#C084FC' },
  20: { id: 20, name: 'Diamond 3', division: 'Diamond', accentHex: '#C084FC' },
  21: { id: 21, name: 'Ascendant 1', division: 'Ascendant', accentHex: '#10B981' },
  22: { id: 22, name: 'Ascendant 2', division: 'Ascendant', accentHex: '#10B981' },
  23: { id: 23, name: 'Ascendant 3', division: 'Ascendant', accentHex: '#10B981' },
  24: { id: 24, name: 'Immortal 1', division: 'Immortal', accentHex: '#F43F5E' },
  25: { id: 25, name: 'Immortal 2', division: 'Immortal', accentHex: '#F43F5E' },
  26: { id: 26, name: 'Immortal 3', division: 'Immortal', accentHex: '#F43F5E' },
  27: { id: 27, name: 'Radiant', division: 'Radiant', accentHex: '#FDE047' },
};

export const COMPETITIVE_TIER_TABLE_UUID = '03621f52-342b-cf4e-4f86-9350a49c6d04';

export type RankIconVariant = 'small' | 'large';

export function isValidRankTierId(tierId: number | null | undefined): tierId is number {
  return (
    typeof tierId === 'number' &&
    Number.isInteger(tierId) &&
    Object.prototype.hasOwnProperty.call(TIER_MAP, tierId)
  );
}

export function getRankIconUrl(
  tierId: number | null | undefined,
  variant: RankIconVariant = 'small',
): string | null {
  if (!isValidRankTierId(tierId)) {
    return null;
  }
  const filename = variant === 'large' ? 'largeicon.png' : 'smallicon.png';
  return `https://media.valorant-api.com/competitivetiers/${COMPETITIVE_TIER_TABLE_UUID}/${tierId}/${filename}`;
}

export function getTierMeta(tierId: number | null | undefined, fallbackName?: string | null): TierMeta {
  if (tierId !== null && tierId !== undefined && TIER_MAP[tierId]) {
    return TIER_MAP[tierId];
  }
  return {
    id: tierId ?? 0,
    name: fallbackName?.trim() || 'Unranked',
    division: 'Unranked',
    accentHex: '#64748B',
  };
}

export function buildRankSummary(snapshot: MmrSnapshot): RankSummary {
  const tierMeta = getTierMeta(snapshot.currentTierId, snapshot.currentTierName);
  const isTopTier = snapshot.currentTierId >= 24;
  const safeRr = Math.max(0, snapshot.currentRr);

  const rrProgressPct = isTopTier ? 100 : Math.min(100, Math.max(0, safeRr));
  const rrToPromote = isTopTier || snapshot.currentTierId === 0 ? null : Math.max(0, 100 - safeRr);
  const atDemotionRisk = snapshot.currentTierId > 0 && !isTopTier && safeRr === 0;

  return {
    currentTierId: snapshot.currentTierId,
    currentTierName: snapshot.currentTierName || tierMeta.name,
    currentRr: safeRr,
    currentElo: snapshot.currentElo,
    lastRrChange: snapshot.lastRrChange,
    rrProgressPct,
    rrToPromote,
    atDemotionRisk,
    isTopTier,
    peakTierId: snapshot.peakTierId,
    peakTierName: snapshot.peakTierName,
    peakSeasonShort: snapshot.peakSeasonShort,
  };
}
