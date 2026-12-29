import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getServerEnv, resetEnvWarningsForTests } from '@/lib/env';

describe('env warnings', () => {
  let out: string[];
  beforeEach(() => {
    resetEnvWarningsForTests();
    out = [];
    const capture = (...args: unknown[]) => void out.push(args.map(String).join(' '));
    for (const m of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, m).mockImplementation(capture);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    resetEnvWarningsForTests();
  });

  const load = (env: Record<string, string>) => {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    getServerEnv();
    getServerEnv();
  };

  it('warns once, without values, on invalid env', () => {
    load({ SYNC_FRESH_TTL_SECONDS: 'bogus-value', HENRIK_API_KEY: 'HDEV-secret', DATABASE_URL: 'postgres://u:pw@h/db' });
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('env_invalid_using_defaults');
    expect(out[0]).toContain('SYNC_FRESH_TTL_SECONDS');
    expect(out[0]).not.toMatch(/bogus-value|HDEV-secret|postgres:/);
  });

  it('warns when the key is missing', () => {
    load({ HENRIK_API_KEY: '' });
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('env_missing_provider_key');
  });
});
