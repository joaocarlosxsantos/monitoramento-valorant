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

function sanitizeRecentAccount(item: unknown): RecentAccountItem | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    return null;
  }

  const record = item as Record<string, unknown>;
  if (
    typeof record.region !== 'string' ||
    typeof record.name !== 'string' ||
    typeof record.tag !== 'string'
  ) {
    return null;
  }

  const sanitized: RecentAccountItem = {
    region: record.region as Region,
    name: record.name,
    tag: record.tag,
    viewedAt: typeof record.viewedAt === 'string' ? record.viewedAt : '',
  };

  if (typeof record.lastTierId === 'number' && Number.isInteger(record.lastTierId)) {
    sanitized.lastTierId = record.lastTierId;
  }
  if (typeof record.lastTierName === 'string') {
    sanitized.lastTierName = record.lastTierName;
  }
  if (typeof record.lastRr === 'number' && Number.isFinite(record.lastRr)) {
    sanitized.lastRr = record.lastRr;
  }

  return sanitized;
}

export function loadRecentAccounts(): RecentAccountItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const accounts: RecentAccountItem[] = [];
    for (const item of parsed) {
      const sanitized = sanitizeRecentAccount(item);
      if (sanitized) {
        accounts.push(sanitized);
        if (accounts.length >= MAX_ITEMS) break;
      }
    }
    return accounts;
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
