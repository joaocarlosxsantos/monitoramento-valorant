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
