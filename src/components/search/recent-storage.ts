'use client';

import type { Region } from '@/domain/types';

export interface RecentAccountItem {
  region: Region;
  name: string;
  tag: string;
  lastTierId?: number;
  lastTierName?: string;
  lastRr?: number;
  viewedAt: string;
}

const STORAGE_KEY = 'mv:recent-accounts:v1';
const MAX_ITEMS = 6;

export function loadRecentAccounts(): RecentAccountItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

export function saveRecentAccount(item: RecentAccountItem): void {
  if (typeof window === 'undefined') return;
  try {
    const current = loadRecentAccounts();
    const filtered = current.filter(
      (a) =>
        !(
          a.region.toLowerCase() === item.region.toLowerCase() &&
          a.name.toLowerCase() === item.name.toLowerCase() &&
          a.tag.toLowerCase() === item.tag.toLowerCase()
        ),
    );
    const next = [item, ...filtered].slice(0, MAX_ITEMS);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function removeRecentAccount(region: string, name: string, tag: string): RecentAccountItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const current = loadRecentAccounts();
    const next = current.filter(
      (a) =>
        !(
          a.region.toLowerCase() === region.toLowerCase() &&
          a.name.toLowerCase() === name.toLowerCase() &&
          a.tag.toLowerCase() === tag.toLowerCase()
        ),
    );
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [];
  }
}
