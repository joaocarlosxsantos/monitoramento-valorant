import 'server-only';
import { and, desc, eq } from 'drizzle-orm';
import type { AccountProfile, MmrSnapshot, Platform } from '@/domain/types';
import { normalizeRiotPart } from '@/domain/validators';
import { getDb } from '../index';
import { accounts, type AccountRow } from '../schema';

export async function findAccountByLookup(input: {
  platform: Platform;
  name: string;
  tag: string;
}): Promise<AccountRow | null> {
  const db = getDb();
  if (!db) return null;

  const rows = await db
    .select()
    .from(accounts)
    .where(
      and(
        eq(accounts.platform, input.platform),
        eq(accounts.normalizedName, normalizeRiotPart(input.name)),
        eq(accounts.normalizedTag, normalizeRiotPart(input.tag)),
      ),
    )
    .orderBy(desc(accounts.updatedAt))
    .limit(1);

  return rows[0] ?? null;
}

export async function findAccountByPuuid(puuid: string): Promise<AccountRow | null> {
  const db = getDb();
  if (!db) return null;

  const rows = await db.select().from(accounts).where(eq(accounts.puuid, puuid)).limit(1);
  return rows[0] ?? null;
}

export async function touchAccountManualSyncAt(
  puuid: string,
  attemptedAt: Date,
  errorCode: string | null = null,
): Promise<void> {
  const db = getDb();
  if (!db) return;

  await db
    .update(accounts)
    .set({
      lastManualSyncAt: attemptedAt,
      lastSyncError: errorCode,
      updatedAt: attemptedAt,
    })
    .where(eq(accounts.puuid, puuid));
}

export async function upsertAccount(input: {
  account: AccountProfile;
  mmr: MmrSnapshot | null;
  syncedAt: Date;
  isManualSync?: boolean;
  status?: 'ok' | 'partial' | 'error';
  errorCode?: string | null;
}): Promise<AccountRow | null> {
  const db = getDb();
  if (!db) return null;

  const { account, mmr, syncedAt, isManualSync = false, status = 'ok', errorCode = null } = input;
  const normalizedName = normalizeRiotPart(account.gameName);
  const normalizedTag = normalizeRiotPart(account.tagLine);

  const values = {
    puuid: account.puuid,
    region: account.region,
    platform: account.platform,
    gameName: account.gameName,
    tagLine: account.tagLine,
    normalizedName,
    normalizedTag,
    accountLevel: account.accountLevel,
    cardSmallUrl: account.cardSmallUrl,
    cardWideUrl: account.cardWideUrl,
    currentTierId: mmr?.currentTierId ?? null,
    currentTierName: mmr?.currentTierName ?? null,
    currentRr: mmr?.currentRr ?? null,
    currentElo: mmr?.currentElo ?? null,
    lastRrChange: mmr?.lastRrChange ?? null,
    peakTierId: mmr?.peakTierId ?? null,
    peakTierName: mmr?.peakTierName ?? null,
    peakSeasonShort: mmr?.peakSeasonShort ?? null,
    lastSyncedAt: syncedAt,
    ...(isManualSync ? { lastManualSyncAt: syncedAt } : {}),
    lastSyncStatus: status,
    lastSyncError: errorCode,
    updatedAt: syncedAt,
  };

  const rows = await db
    .insert(accounts)
    .values(values)
    .onConflictDoUpdate({
      target: accounts.puuid,
      set: {
        region: values.region,
        platform: values.platform,
        gameName: values.gameName,
        tagLine: values.tagLine,
        normalizedName: values.normalizedName,
        normalizedTag: values.normalizedTag,
        accountLevel: values.accountLevel,
        cardSmallUrl: values.cardSmallUrl,
        cardWideUrl: values.cardWideUrl,
        ...(mmr
          ? {
              currentTierId: mmr.currentTierId,
              currentTierName: mmr.currentTierName,
              currentRr: mmr.currentRr,
              currentElo: mmr.currentElo,
              lastRrChange: mmr.lastRrChange,
              peakTierId: mmr.peakTierId,
              peakTierName: mmr.peakTierName,
              peakSeasonShort: mmr.peakSeasonShort,
            }
          : {}),
        lastSyncedAt: values.lastSyncedAt,
        ...(isManualSync ? { lastManualSyncAt: syncedAt } : {}),
        lastSyncStatus: values.lastSyncStatus,
        lastSyncError: values.lastSyncError,
        updatedAt: values.updatedAt,
      },
    })
    .returning();

  return rows[0] ?? null;
}
