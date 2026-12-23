import type { AccountProfile } from './types';
import { isAllowedAssetUrl } from './validators';

/**
 * Resolve uma URL de player card garantindo allowlist (https://media.valorant-api.com)
 * e descartando URLs que já falharam ao carregar no cliente.
 */
export function resolvePlayerCardUrl(
  rawUrl: string | null | undefined,
  failedUrl?: string | null,
): string | null {
  const safeUrl = isAllowedAssetUrl(rawUrl);
  if (!safeUrl) return null;
  if (failedUrl && failedUrl === safeUrl) return null;
  return safeUrl;
}

export function getPlayerInitials(gameName: string): string {
  const trimmed = gameName.trim();
  return trimmed ? trimmed.slice(0, 2).toUpperCase() : '??';
}

export function resolvePlayerCardVisuals(
  account: Pick<AccountProfile, 'cardSmallUrl' | 'cardWideUrl'>,
  failedUrls?: { small?: string | null; wide?: string | null },
): { avatarUrl: string | null; bannerUrl: string | null } {
  return {
    avatarUrl: resolvePlayerCardUrl(account.cardSmallUrl, failedUrls?.small),
    bannerUrl: resolvePlayerCardUrl(account.cardWideUrl, failedUrls?.wide),
  };
}
