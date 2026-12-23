export const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

export function isValidTimezone(tz: string): boolean {
  if (!tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function toLocalDateKey(dateUtc: Date | string, timeZone: string): string {
  const date = typeof dateUtc === 'string' ? new Date(dateUtc) : dateUtc;
  const safeTz = isValidTimezone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date); // YYYY-MM-DD
}

export function toLocalTimeLabel(dateUtc: Date | string, timeZone: string): string {
  const date = typeof dateUtc === 'string' ? new Date(dateUtc) : dateUtc;
  const safeTz = isValidTimezone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: safeTz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function getTodayLocalDate(timeZone: string, now: Date = new Date()): string {
  return toLocalDateKey(now, timeZone);
}

/**
 * Shifts a calendar date key (`YYYY-MM-DD`) by `deltaDays` in UTC calendar math,
 * avoiding DST pitfalls from subtracting `N * 24h` in milliseconds.
 */
export function shiftLocalDateKey(dateKey: string, deltaDays: number): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return dateKey;
  }
  const shifted = new Date(Date.UTC(parts[0]!, parts[1]! - 1, parts[2]! + deltaDays));
  return shifted.toISOString().slice(0, 10);
}
