import { getTierMeta, isValidRankTierId, TIER_MAP, type TierMeta } from './ranks';
import type { RankSummary, RrHistoryPoint } from './types';

export const MIN_GOAL_TIER_ID = 3; // Iron 1
export const MAX_GOAL_TIER_ID = 27; // Radiant
export const MAX_FIXED_ELO_TIER_ID = 24; // Immortal 1
export const DEFAULT_UNRANKED_GOAL_TIER_ID = 12; // Gold 1
export const DEFAULT_AVG_WIN_RR = 20;
export const MIN_WINS_FOR_PLAYER_AVG = 3;

export interface RankGoal {
  targetTierId: number;
  startElo: number;
  setAt: string;
}

export type RankGoalStatus = 'unranked' | 'achieved' | 'in-progress' | 'dynamic-cutoff';

export interface RankGoalEstimate {
  estimatedNetWins: number;
  avgWinRr: number;
  sampleSize: number;
  source: 'player-avg' | 'default';
}

export interface RankGoalProgress {
  status: RankGoalStatus;
  targetTier: TierMeta;
  currentTierId: number;
  currentElo: number;
  targetElo: number | null;
  rrRemaining: number | null;
  progressPct: number;
  tiersRemaining: number;
  estimate: RankGoalEstimate | null;
}

export function isSelectableGoalTierId(tierId: unknown): tierId is number {
  return (
    typeof tierId === 'number' &&
    isValidRankTierId(tierId) &&
    tierId >= MIN_GOAL_TIER_ID &&
    tierId <= MAX_GOAL_TIER_ID
  );
}

export const SELECTABLE_GOAL_TIERS: readonly TierMeta[] = Object.values(TIER_MAP)
  .filter((tier) => tier.id >= MIN_GOAL_TIER_ID && tier.id <= MAX_GOAL_TIER_ID)
  .sort((a, b) => a.id - b.id);

export function getTierBaseElo(tierId: number): number | null {
  if (!isSelectableGoalTierId(tierId) || tierId > MAX_FIXED_ELO_TIER_ID) {
    return null;
  }
  return (tierId - MIN_GOAL_TIER_ID) * 100;
}

export function getEffectiveCurrentElo(
  rank: Pick<RankSummary, 'currentTierId' | 'currentRr' | 'currentElo'>,
): number {
  if (rank.currentTierId <= 0) {
    return 0;
  }
  if (Number.isFinite(rank.currentElo) && rank.currentElo > 0) {
    return rank.currentElo;
  }
  const safeRr = Number.isFinite(rank.currentRr) ? Math.max(0, rank.currentRr) : 0;
  return Math.max(0, (rank.currentTierId - MIN_GOAL_TIER_ID) * 100 + safeRr);
}

export function getSuggestedTargetTierId(currentTierId: number): number {
  if (currentTierId < MIN_GOAL_TIER_ID) {
    return DEFAULT_UNRANKED_GOAL_TIER_ID;
  }
  if (currentTierId >= MAX_GOAL_TIER_ID) {
    return MAX_GOAL_TIER_ID;
  }
  return currentTierId + 1;
}

export function estimateNetWins(
  rrRemaining: number,
  rrHistory: readonly Pick<RrHistoryPoint, 'outcome' | 'rrDelta'>[],
): RankGoalEstimate | null {
  if (!Number.isFinite(rrRemaining) || rrRemaining <= 0) {
    return null;
  }

  const validWinDeltas = rrHistory
    .filter((point) => point.outcome === 'win' && Number.isFinite(point.rrDelta) && point.rrDelta > 0)
    .map((point) => point.rrDelta);

  if (validWinDeltas.length >= MIN_WINS_FOR_PLAYER_AVG) {
    const sum = validWinDeltas.reduce((acc, delta) => acc + delta, 0);
    const avgWinRr = Math.max(1, Math.round(sum / validWinDeltas.length));
    return {
      estimatedNetWins: Math.ceil(rrRemaining / avgWinRr),
      avgWinRr,
      sampleSize: validWinDeltas.length,
      source: 'player-avg',
    };
  }

  return {
    estimatedNetWins: Math.ceil(rrRemaining / DEFAULT_AVG_WIN_RR),
    avgWinRr: DEFAULT_AVG_WIN_RR,
    sampleSize: validWinDeltas.length,
    source: 'default',
  };
}

export function computeRankGoalProgress({
  rank,
  rrHistory,
  goal,
}: {
  rank: Pick<RankSummary, 'currentTierId' | 'currentRr' | 'currentElo'>;
  rrHistory: readonly Pick<RrHistoryPoint, 'outcome' | 'rrDelta'>[];
  goal: RankGoal;
}): RankGoalProgress {
  const targetTier = getTierMeta(goal.targetTierId);
  const currentTierId = rank.currentTierId;
  const currentElo = getEffectiveCurrentElo(rank);
  const targetElo = getTierBaseElo(goal.targetTierId);

  if (currentTierId <= 0) {
    return {
      status: 'unranked',
      targetTier,
      currentTierId,
      currentElo: 0,
      targetElo,
      rrRemaining: null,
      progressPct: 0,
      tiersRemaining: 0,
      estimate: null,
    };
  }

  if (currentTierId >= goal.targetTierId) {
    return {
      status: 'achieved',
      targetTier,
      currentTierId,
      currentElo,
      targetElo,
      rrRemaining: 0,
      progressPct: 100,
      tiersRemaining: 0,
      estimate: null,
    };
  }

  const tiersRemaining = Math.max(0, goal.targetTierId - currentTierId);

  if (goal.targetTierId > MAX_FIXED_ELO_TIER_ID || targetElo === null) {
    return {
      status: 'dynamic-cutoff',
      targetTier,
      currentTierId,
      currentElo,
      targetElo: null,
      rrRemaining: null,
      progressPct: 0,
      tiersRemaining,
      estimate: null,
    };
  }

  const rrRemaining = Math.max(0, targetElo - currentElo);
  const safeStartElo = Number.isFinite(goal.startElo) ? goal.startElo : 0;

  let progressPct = 0;
  if (safeStartElo < targetElo) {
    const rawPct = ((currentElo - safeStartElo) / (targetElo - safeStartElo)) * 100;
    progressPct = Math.min(100, Math.max(0, Math.round(rawPct)));
  }

  const estimate = rrRemaining > 0 ? estimateNetWins(rrRemaining, rrHistory) : null;

  return {
    status: 'in-progress',
    targetTier,
    currentTierId,
    currentElo,
    targetElo,
    rrRemaining,
    progressPct,
    tiersRemaining,
    estimate,
  };
}
