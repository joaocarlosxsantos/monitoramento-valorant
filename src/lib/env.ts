import 'server-only';
import { z } from 'zod';
import { logEvent } from './logger';

const ServerEnvSchema = z.object({
  DATABASE_URL: z.string().trim().optional().default(''),
  HENRIK_API_KEY: z.string().trim().optional().default(''),
  VALORANT_PROVIDER: z.enum(['auto', 'henrikdev', 'mock']).optional().default('auto'),
  RATE_LIMIT_SALT: z.string().trim().optional().default('dev-local-salt-change-in-prod'),
  SYNC_FRESH_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).optional().default(240),
  SYNC_MANUAL_COOLDOWN_SECONDS: z.coerce.number().int().min(10).max(600).optional().default(90),
  NODE_ENV: z.enum(['development', 'test', 'production']).optional().default('development'),
});

export type ServerEnv = z.infer<typeof ServerEnvSchema>;

const warned = new Set<string>();

// Once per process per event. Only field names and issue codes are logged, never values.
function warnOnce(event: string, meta: Record<string, unknown>): void {
  if (warned.has(event)) return;
  warned.add(event);
  logEvent('warn', event, meta);
}

export function getServerEnv(): ServerEnv {
  const parsed = ServerEnvSchema.safeParse({
    DATABASE_URL: process.env.DATABASE_URL,
    HENRIK_API_KEY: process.env.HENRIK_API_KEY,
    VALORANT_PROVIDER: process.env.VALORANT_PROVIDER,
    RATE_LIMIT_SALT: process.env.RATE_LIMIT_SALT,
    SYNC_FRESH_TTL_SECONDS: process.env.SYNC_FRESH_TTL_SECONDS,
    SYNC_MANUAL_COOLDOWN_SECONDS: process.env.SYNC_MANUAL_COOLDOWN_SECONDS,
    NODE_ENV: process.env.NODE_ENV,
  });

  if (!parsed.success) {
    warnOnce('env_invalid_using_defaults', {
      issues: parsed.error.issues.map((i) => ({ field: i.path.join('.'), code: i.code })),
    });
    return {
      DATABASE_URL: '',
      HENRIK_API_KEY: '',
      VALORANT_PROVIDER: 'auto',
      RATE_LIMIT_SALT: 'dev-local-salt-change-in-prod',
      SYNC_FRESH_TTL_SECONDS: 240,
      SYNC_MANUAL_COOLDOWN_SECONDS: 90,
      NODE_ENV: 'development',
    };
  }

  if (!parsed.data.HENRIK_API_KEY && parsed.data.VALORANT_PROVIDER !== 'mock') {
    warnOnce('env_missing_provider_key_demo_mode', {
      requestedMode: parsed.data.VALORANT_PROVIDER,
      activeMode: 'mock',
    });
  }

  return parsed.data;
}

export function isDatabaseConfigured(): boolean {
  const env = getServerEnv();
  return env.DATABASE_URL.length > 0 && /^postgres(ql)?:\/\//i.test(env.DATABASE_URL);
}

export function isHenrikConfigured(): boolean {
  const env = getServerEnv();
  return env.HENRIK_API_KEY.length > 0;
}

export function resolveProviderMode(): 'henrikdev' | 'mock' {
  const env = getServerEnv();
  if (env.VALORANT_PROVIDER === 'mock') return 'mock';
  if (env.VALORANT_PROVIDER === 'henrikdev' && env.HENRIK_API_KEY.length > 0) {
    return 'henrikdev';
  }
  return env.HENRIK_API_KEY.length > 0 ? 'henrikdev' : 'mock';
}
