const SENSITIVE_KEY_PATTERN = /(authorization|api[_-]?key|token|secret|password|database_url|henrik)/i;

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (/^postgres(ql)?:\/\//i.test(value)) return '[REDACTED_DB_URL]';
    if (/^HDEV-/i.test(value)) return '[REDACTED_API_KEY]';
    return value.length > 500 ? `${value.slice(0, 500)}...` : value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export type LogLevel = 'info' | 'warn' | 'error';

function readStringCode(value: unknown): string | null {
  if (typeof value === 'object' && value !== null && 'code' in value) {
    const code = (value as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) {
      return code;
    }
  }
  return null;
}

/**
 * Extrai apenas nome e código (direto ou em `cause.code`) de erros de banco,
 * sem nunca incluir `message`, `cause` completo ou query SQL (evita vazar dados de terceiros).
 */
export function extractSafeDbErrorMeta(err: unknown): {
  errorName: string;
  pgCode: string | null;
} {
  const errorName = err instanceof Error ? err.name : 'UnknownError';
  let pgCode = readStringCode(err);

  if (!pgCode && typeof err === 'object' && err !== null && 'cause' in err) {
    pgCode = readStringCode((err as { cause?: unknown }).cause);
  }

  return { errorName, pgCode };
}

export function logEvent(level: LogLevel, event: string, meta?: Record<string, unknown>): void {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(meta ? { meta: sanitizeValue(meta) } : {}),
  };

  const line = JSON.stringify(payload);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.info(line);
  }
}
