import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  loadRankGoal,
  RANK_GOALS_STORAGE_KEY,
  removeRankGoal,
  saveRankGoal,
} from '@/components/dashboard/rank-goal-storage';
import {
  computeRankGoalProgress,
  DEFAULT_AVG_WIN_RR,
  estimateNetWins,
  getEffectiveCurrentElo,
  getSuggestedTargetTierId,
  getTierBaseElo,
  isSelectableGoalTierId,
  SELECTABLE_GOAL_TIERS,
  type RankGoal,
} from '@/domain/rank-goal';
import type { RrHistoryPoint } from '@/domain/types';

function makeHistoryPoint(
  outcome: RrHistoryPoint['outcome'],
  rrDelta: number,
): Pick<RrHistoryPoint, 'outcome' | 'rrDelta'> {
  return { outcome, rrDelta };
}

function createWindowWithStorage(initialRaw: string | null = null) {
  const store = new Map<string, string>();
  if (initialRaw !== null) {
    store.set(RANK_GOALS_STORAGE_KEY, initialRaw);
  }

  return {
    store,
    windowMock: {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    },
  };
}

describe('rank-goal domain helpers', () => {
  it('lists selectable tiers ordered from Iron 1 (3) to Radiant (27)', () => {
    expect(SELECTABLE_GOAL_TIERS).toHaveLength(25);
    expect(SELECTABLE_GOAL_TIERS[0]).toMatchObject({ id: 3, name: 'Iron 1' });
    expect(SELECTABLE_GOAL_TIERS[SELECTABLE_GOAL_TIERS.length - 1]).toMatchObject({
      id: 27,
      name: 'Radiant',
    });

    for (let i = 1; i < SELECTABLE_GOAL_TIERS.length; i += 1) {
      expect(SELECTABLE_GOAL_TIERS[i]!.id).toBeGreaterThan(SELECTABLE_GOAL_TIERS[i - 1]!.id);
    }
  });

  it('validates selectable tier IDs and computes base elo for 3..24', () => {
    expect(isSelectableGoalTierId(0)).toBe(false);
    expect(isSelectableGoalTierId(2)).toBe(false);
    expect(isSelectableGoalTierId(3)).toBe(true);
    expect(isSelectableGoalTierId(24)).toBe(true);
    expect(isSelectableGoalTierId(27)).toBe(true);
    expect(isSelectableGoalTierId(28)).toBe(false);
    expect(isSelectableGoalTierId(15.5)).toBe(false);

    expect(getTierBaseElo(3)).toBe(0);
    expect(getTierBaseElo(12)).toBe(900);
    expect(getTierBaseElo(23)).toBe(2000);
    expect(getTierBaseElo(24)).toBe(2100);
    expect(getTierBaseElo(25)).toBeNull();
    expect(getTierBaseElo(27)).toBeNull();
    expect(getTierBaseElo(0)).toBeNull();
  });

  it('suggests next tier, Gold 1 for Unranked, and Radiant at top', () => {
    expect(getSuggestedTargetTierId(0)).toBe(12);
    expect(getSuggestedTargetTierId(15)).toBe(16);
    expect(getSuggestedTargetTierId(26)).toBe(27);
    expect(getSuggestedTargetTierId(27)).toBe(27);
  });

  it('computes effective current elo with fallback when currentElo is 0', () => {
    expect(getEffectiveCurrentElo({ currentTierId: 0, currentRr: 0, currentElo: 0 })).toBe(0);
    expect(getEffectiveCurrentElo({ currentTierId: 15, currentRr: 45, currentElo: 1245 })).toBe(1245);
    expect(getEffectiveCurrentElo({ currentTierId: 15, currentRr: 45, currentElo: 0 })).toBe(1245);
  });
});

describe('computeRankGoalProgress', () => {
  const baseGoal: RankGoal = {
    targetTierId: 18, // Diamond 1 (baseElo = 1500)
    startElo: 1200, // Platinum 1 0 RR
    setAt: '2026-12-23T12:00:00.000Z',
  };

  it('returns unranked status without inventing RR remaining', () => {
    const result = computeRankGoalProgress({
      rank: { currentTierId: 0, currentRr: 0, currentElo: 0 },
      rrHistory: [makeHistoryPoint('win', 22), makeHistoryPoint('win', 24), makeHistoryPoint('win', 20)],
      goal: baseGoal,
    });

    expect(result.status).toBe('unranked');
    expect(result.rrRemaining).toBeNull();
    expect(result.progressPct).toBe(0);
    expect(result.estimate).toBeNull();
  });

  it('returns achieved status when currentTierId >= targetTierId', () => {
    const exact = computeRankGoalProgress({
      rank: { currentTierId: 18, currentRr: 12, currentElo: 1512 },
      rrHistory: [],
      goal: baseGoal,
    });
    expect(exact.status).toBe('achieved');
    expect(exact.progressPct).toBe(100);
    expect(exact.rrRemaining).toBe(0);
    expect(exact.estimate).toBeNull();

    const surpassed = computeRankGoalProgress({
      rank: { currentTierId: 20, currentRr: 50, currentElo: 1750 },
      rrHistory: [],
      goal: baseGoal,
    });
    expect(surpassed.status).toBe('achieved');
    expect(surpassed.progressPct).toBe(100);
    expect(surpassed.rrRemaining).toBe(0);
  });

  it('calculates in-progress RR, progress percentage, and player-avg win estimate (>= 3 wins)', () => {
    const result = computeRankGoalProgress({
      rank: { currentTierId: 16, currentRr: 50, currentElo: 1350 },
      rrHistory: [
        makeHistoryPoint('win', 25),
        makeHistoryPoint('loss', -18),
        makeHistoryPoint('win', 23),
        makeHistoryPoint('draw', 0),
        makeHistoryPoint('win', 27),
        makeHistoryPoint('remake', 0),
      ],
      goal: baseGoal,
    });

    expect(result.status).toBe('in-progress');
    expect(result.targetElo).toBe(1500);
    expect(result.rrRemaining).toBe(150);
    expect(result.progressPct).toBe(50);
    expect(result.estimate).toEqual({
      estimatedNetWins: 6, // ceil(150 / 25)
      avgWinRr: 25,
      sampleSize: 3,
      source: 'player-avg',
    });
  });

  it('falls back to 20 RR/win when fewer than 3 valid wins exist', () => {
    const result = computeRankGoalProgress({
      rank: { currentTierId: 16, currentRr: 55, currentElo: 0 }, // fallback elo: 1355
      rrHistory: [
        makeHistoryPoint('win', 28),
        makeHistoryPoint('win', 0), // invalid non-positive win delta
        makeHistoryPoint('win', 24),
        makeHistoryPoint('loss', -15),
      ],
      goal: baseGoal,
    });

    expect(result.status).toBe('in-progress');
    expect(result.currentElo).toBe(1355);
    expect(result.rrRemaining).toBe(145);
    expect(result.estimate).toEqual({
      estimatedNetWins: 8, // ceil(145 / 20)
      avgWinRr: DEFAULT_AVG_WIN_RR,
      sampleSize: 2,
      source: 'default',
    });
  });

  it('clamps progress to 0 when player drops below startElo or when startElo >= targetElo', () => {
    const dropped = computeRankGoalProgress({
      rank: { currentTierId: 14, currentRr: 50, currentElo: 1150 },
      rrHistory: [],
      goal: baseGoal, // startElo: 1200, targetElo: 1500
    });
    expect(dropped.status).toBe('in-progress');
    expect(dropped.progressPct).toBe(0);
    expect(dropped.rrRemaining).toBe(350);

    const invertedStart = computeRankGoalProgress({
      rank: { currentTierId: 16, currentRr: 50, currentElo: 1350 },
      rrHistory: [],
      goal: {
        targetTierId: 18, // targetElo 1500
        startElo: 1600,
        setAt: '2026-12-23T12:00:00.000Z',
      },
    });
    expect(invertedStart.status).toBe('in-progress');
    expect(invertedStart.progressPct).toBe(0);
    expect(invertedStart.rrRemaining).toBe(150);
  });

  it('returns dynamic-cutoff for Immortal 2, Immortal 3, and Radiant without fixed RR', () => {
    const imm2 = computeRankGoalProgress({
      rank: { currentTierId: 23, currentRr: 80, currentElo: 2080 },
      rrHistory: [makeHistoryPoint('win', 22), makeHistoryPoint('win', 22), makeHistoryPoint('win', 22)],
      goal: {
        targetTierId: 25, // Immortal 2
        startElo: 2080,
        setAt: '2026-12-23T12:00:00.000Z',
      },
    });

    expect(imm2.status).toBe('dynamic-cutoff');
    expect(imm2.rrRemaining).toBeNull();
    expect(imm2.targetElo).toBeNull();
    expect(imm2.tiersRemaining).toBe(2);
    expect(imm2.estimate).toBeNull();

    const radiant = computeRankGoalProgress({
      rank: { currentTierId: 24, currentRr: 150, currentElo: 2250 },
      rrHistory: [],
      goal: {
        targetTierId: 27, // Radiant
        startElo: 2250,
        setAt: '2026-12-23T12:00:00.000Z',
      },
    });

    expect(radiant.status).toBe('dynamic-cutoff');
    expect(radiant.rrRemaining).toBeNull();
    expect(radiant.tiersRemaining).toBe(3);
  });

  it('returns null estimate when rrRemaining is 0 or negative', () => {
    expect(estimateNetWins(0, [makeHistoryPoint('win', 20)])).toBeNull();
    expect(estimateNetWins(-10, [makeHistoryPoint('win', 20)])).toBeNull();
  });
});

describe('rank-goal-storage', () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    const { windowMock } = createWindowWithStorage();
    Object.defineProperty(globalThis, 'window', {
      value: windowMock,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      Reflect.deleteProperty(globalThis, 'window');
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
  });

  it('saves, loads, updates, and removes goals per puuid', () => {
    const goalA: RankGoal = {
      targetTierId: 18,
      startElo: 1245,
      setAt: '2026-12-23T12:00:00.000Z',
    };
    const goalB: RankGoal = {
      targetTierId: 24,
      startElo: 1900,
      setAt: '2026-12-23T12:05:00.000Z',
    };

    expect(saveRankGoal('puuid-a', goalA)).toBe(true);
    expect(saveRankGoal('puuid-b', goalB)).toBe(true);

    expect(loadRankGoal('puuid-a')).toEqual(goalA);
    expect(loadRankGoal('puuid-b')).toEqual(goalB);
    expect(loadRankGoal('puuid-unknown')).toBeNull();

    expect(removeRankGoal('puuid-a')).toBe(true);
    expect(loadRankGoal('puuid-a')).toBeNull();
    expect(loadRankGoal('puuid-b')).toEqual(goalB);
  });

  it('cleans corrupted JSON payloads and returns null safely', () => {
    const { store, windowMock } = createWindowWithStorage('{not-valid-json');
    Object.defineProperty(globalThis, 'window', {
      value: windowMock,
      configurable: true,
      writable: true,
    });

    expect(loadRankGoal('puuid-a')).toBeNull();
    expect(store.has(RANK_GOALS_STORAGE_KEY)).toBe(false);
  });

  it('ignores and cleans invalid entries while preserving valid ones', () => {
    const raw = JSON.stringify({
      validUser: {
        targetTierId: 21,
        startElo: 1500,
        setAt: '2026-12-23T12:00:00.000Z',
      },
      invalidTierZero: {
        targetTierId: 0,
        startElo: 1000,
        setAt: '2026-12-23T12:00:00.000Z',
      },
      invalidTierOutOfRange: {
        targetTierId: 99,
        startElo: 1000,
        setAt: '2026-12-23T12:00:00.000Z',
      },
      invalidStartElo: {
        targetTierId: 18,
        startElo: -50,
        setAt: '2026-12-23T12:00:00.000Z',
      },
      corruptedEntry: 'not-an-object',
    });

    const { store, windowMock } = createWindowWithStorage(raw);
    Object.defineProperty(globalThis, 'window', {
      value: windowMock,
      configurable: true,
      writable: true,
    });

    expect(loadRankGoal('invalidTierZero')).toBeNull();
    expect(loadRankGoal('invalidTierOutOfRange')).toBeNull();
    expect(loadRankGoal('invalidStartElo')).toBeNull();
    expect(loadRankGoal('corruptedEntry')).toBeNull();
    expect(loadRankGoal('validUser')).toEqual({
      targetTierId: 21,
      startElo: 1500,
      setAt: '2026-12-23T12:00:00.000Z',
    });

    const persisted = JSON.parse(store.get(RANK_GOALS_STORAGE_KEY) ?? '{}');
    expect(Object.keys(persisted)).toEqual(['validUser']);
  });

  it('rejects invalid goals on save and rejects forbidden keys', () => {
    expect(
      saveRankGoal('puuid-a', {
        targetTierId: 0,
        startElo: 1000,
        setAt: '2026-12-23T12:00:00.000Z',
      }),
    ).toBe(false);
    expect(
      saveRankGoal('__proto__', {
        targetTierId: 18,
        startElo: 1000,
        setAt: '2026-12-23T12:00:00.000Z',
      }),
    ).toBe(false);
    expect(loadRankGoal('__proto__')).toBeNull();
  });

  it('handles unavailable or throwing localStorage without crashing', () => {
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: () => {
            throw new Error('SecurityError');
          },
          setItem: () => {
            throw new Error('QuotaExceededError');
          },
          removeItem: () => {
            throw new Error('SecurityError');
          },
        },
      },
      configurable: true,
      writable: true,
    });

    expect(loadRankGoal('puuid-a')).toBeNull();
    expect(
      saveRankGoal('puuid-a', {
        targetTierId: 18,
        startElo: 1200,
        setAt: '2026-12-23T12:00:00.000Z',
      }),
    ).toBe(false);
    expect(removeRankGoal('puuid-a')).toBe(false);

    Reflect.deleteProperty(globalThis, 'window');
    expect(loadRankGoal('puuid-a')).toBeNull();
    expect(
      saveRankGoal('puuid-a', {
        targetTierId: 18,
        startElo: 1200,
        setAt: '2026-12-23T12:00:00.000Z',
      }),
    ).toBe(false);
    expect(removeRankGoal('puuid-a')).toBe(false);
  });
});
