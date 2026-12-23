'use client';

import { isSelectableGoalTierId, type RankGoal } from '@/domain/rank-goal';

export const RANK_GOALS_STORAGE_KEY = 'valpulse:rank-goals:v1';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isSafePuuidKey(puuid: string): boolean {
  return typeof puuid === 'string' && puuid.trim().length > 0 && !FORBIDDEN_KEYS.has(puuid);
}

function sanitizeRankGoal(value: unknown): RankGoal | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  const { targetTierId, startElo, setAt } = record;

  if (!isSelectableGoalTierId(targetTierId)) {
    return null;
  }

  if (typeof startElo !== 'number' || !Number.isFinite(startElo) || startElo < 0) {
    return null;
  }

  if (typeof setAt !== 'string' || setAt.trim().length === 0) {
    return null;
  }

  return {
    targetTierId,
    startElo,
    setAt,
  };
}

function readAllGoals(): {
  goals: Record<string, RankGoal>;
  needsCleanup: boolean;
  unavailable: boolean;
} {
  const empty: Record<string, RankGoal> = Object.create(null);

  if (typeof window === 'undefined') {
    return { goals: empty, needsCleanup: false, unavailable: true };
  }

  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(RANK_GOALS_STORAGE_KEY);
  } catch {
    return { goals: empty, needsCleanup: false, unavailable: true };
  }

  if (raw === null) {
    return { goals: empty, needsCleanup: false, unavailable: false };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { goals: empty, needsCleanup: true, unavailable: false };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { goals: empty, needsCleanup: true, unavailable: false };
  }

  const clean: Record<string, RankGoal> = Object.create(null);
  let needsCleanup = false;

  for (const [key, entry] of Object.entries(parsed as Record<string, unknown>)) {
    if (!isSafePuuidKey(key)) {
      needsCleanup = true;
      continue;
    }

    const sanitized = sanitizeRankGoal(entry);
    if (sanitized) {
      clean[key] = sanitized;
    } else {
      needsCleanup = true;
    }
  }

  return { goals: clean, needsCleanup, unavailable: false };
}

function writeAllGoals(goals: Record<string, RankGoal>): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  try {
    const keys = Object.keys(goals);
    if (keys.length === 0) {
      window.localStorage.removeItem(RANK_GOALS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(RANK_GOALS_STORAGE_KEY, JSON.stringify(goals));
    }
    return true;
  } catch {
    return false;
  }
}

export function loadRankGoal(puuid: string): RankGoal | null {
  if (!isSafePuuidKey(puuid)) {
    return null;
  }

  const { goals, needsCleanup } = readAllGoals();
  if (needsCleanup) {
    writeAllGoals(goals);
  }

  return Object.prototype.hasOwnProperty.call(goals, puuid) ? (goals[puuid] ?? null) : null;
}

export function saveRankGoal(puuid: string, goal: RankGoal): boolean {
  if (!isSafePuuidKey(puuid)) {
    return false;
  }

  const sanitized = sanitizeRankGoal(goal);
  if (!sanitized) {
    return false;
  }

  const { goals } = readAllGoals();
  goals[puuid] = sanitized;
  return writeAllGoals(goals);
}

export function removeRankGoal(puuid: string): boolean {
  if (!isSafePuuidKey(puuid)) {
    return false;
  }

  const { goals, needsCleanup, unavailable } = readAllGoals();
  if (unavailable) {
    return false;
  }

  const existed = Object.prototype.hasOwnProperty.call(goals, puuid);
  if (existed) {
    delete goals[puuid];
  }

  if (existed || needsCleanup) {
    return writeAllGoals(goals);
  }
  return true;
}
