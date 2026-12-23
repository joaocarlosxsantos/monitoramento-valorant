const SESSION_ENTRY_PREFIX = 'valpulse:entry:';

export function buildSessionEntryKey(region: string, name: string, tag: string): string {
  return `${SESSION_ENTRY_PREFIX}${region.trim().toLowerCase()}:${name.trim().toLowerCase()}:${tag.trim().toLowerCase()}`;
}

export function hasSessionEntered(key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(key) === '1';
  } catch {
    // If storage is unavailable, avoid repeated auto-revalidation on F5.
    return true;
  }
}

export function markSessionEntered(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(key, '1');
  } catch {
    // Ignore storage quota/privacy errors.
  }
}
