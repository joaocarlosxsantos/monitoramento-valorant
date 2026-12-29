import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatSignedRr(value: number): string {
  if (value > 0) return `+${value}`;
  return `${value}`;
}

export function formatDecimal(value: number | null, digits = 2): string {
  if (value === null || Number.isNaN(value)) return '—';
  return value.toFixed(digits);
}

export function formatPercent(value: number | null, digits = 1): string {
  if (value === null || Number.isNaN(value)) return '—';
  return `${value.toFixed(digits)}%`;
}

export function formatSignedDecimal(value: number | null, digits = 1): string {
  if (value === null || Number.isNaN(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(digits)}`;
}

export function formatRelativeTimePtBr(isoDate: string | null, now = new Date()): string {
  if (!isoDate) return 'Nunca sincronizado';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return 'Data indisponível';

  const diffSec = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
  if (diffSec < 15) return 'agora mesmo';
  if (diffSec < 60) return `há ${diffSec}s`;

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `há ${diffHours}h`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'ontem';
  return `há ${diffDays} dias`;
}

export function formatLocalDatePtBr(localDate: string): string {
  const parts = localDate.split('-');
  if (parts.length !== 3) return localDate;
  return `${parts[2]}/${parts[1]}`;
}

export function formatFullLocalDatePtBr(localDate: string): string {
  const parts = localDate.split('-');
  if (parts.length !== 3) return localDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatWeekdayShortPtBr(localDate: string): string {
  const parts = localDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return '';
  const utcDate = new Date(Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!));
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    timeZone: 'UTC',
  })
    .format(utcDate)
    .replace(/\.$/, '');
}

export function formatShortDateTimePtBr(isoDate: string, timeZone: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}
