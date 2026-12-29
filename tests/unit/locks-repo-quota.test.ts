import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const batchMock = vi.fn();
const executeMock = vi.fn();
const deleteWhereMock = vi.fn();
const deleteMock = vi.fn(() => ({ where: deleteWhereMock }));
const getDbMock = vi.fn();

vi.mock('@/db/index', () => ({
  getDb: () => getDbMock(),
}));

import { consumeDbHenrikQuota } from '@/db/repositories/locks.repo';

describe('consumeDbHenrikQuota atomic single round-trip', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    executeMock.mockImplementation((query: unknown) => ({ kind: 'raw', query }));
    deleteWhereMock.mockReturnValue({ kind: 'delete' });
    getDbMock.mockReturnValue({
      execute: executeMock,
      batch: batchMock,
      delete: deleteMock,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('retorna null quando o banco não está configurado', async () => {
    getDbMock.mockReturnValue(null);
    const res = await consumeDbHenrikQuota({
      globalCurrentKey: 'rl:henrikdev:global:sw:100',
      globalActiveKeys: ['rl:henrikdev:global:sw:100'],
      globalMax: 26,
      ipCurrentKey: 'rl:henrikdev:ip:abc:sw:100',
      ipActiveKeys: ['rl:henrikdev:ip:abc:sw:100'],
      perIpMax: 14,
      windowStart: new Date('2026-12-23T12:00:00.000Z'),
      expiresAt: new Date('2026-12-23T12:01:10.000Z'),
      nowMs: new Date('2026-12-23T12:00:05.000Z').getTime(),
      windowSpanMs: 70_000,
    });
    expect(res).toBeNull();
    expect(batchMock).not.toHaveBeenCalled();
  });

  it('executa lock transacional + checagem/incremento condicional em 1 único db.batch quando permitido', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    batchMock.mockResolvedValueOnce([
      { rows: [{ pg_advisory_xact_lock: '' }] },
      { rows: [{ scope: 'ok', updated_count: 2, oldest_start: null }] },
    ]);

    const res = await consumeDbHenrikQuota({
      globalCurrentKey: 'rl:henrikdev:global:sw:100',
      globalActiveKeys: ['rl:henrikdev:global:sw:94', 'rl:henrikdev:global:sw:100'],
      globalMax: 26,
      ipCurrentKey: 'rl:henrikdev:ip:abc:sw:100',
      ipActiveKeys: ['rl:henrikdev:ip:abc:sw:94', 'rl:henrikdev:ip:abc:sw:100'],
      perIpMax: 14,
      windowStart: new Date('2026-12-23T12:00:00.000Z'),
      expiresAt: new Date('2026-12-23T12:01:10.000Z'),
      nowMs: new Date('2026-12-23T12:00:05.000Z').getTime(),
      windowSpanMs: 70_000,
    });

    expect(res).toEqual({ allowed: true });
    expect(batchMock).toHaveBeenCalledTimes(1);
    const statements = batchMock.mock.calls[0]?.[0] as unknown[];
    expect(statements).toHaveLength(2);
    expect(executeMock).toHaveBeenCalledTimes(2);
  });

  it('retorna recusa com scope e retryAfterSec calculado sem segundo round-trip', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const nowMs = new Date('2026-12-23T12:00:45.000Z').getTime();
    batchMock.mockResolvedValueOnce([
      { rows: [{ pg_advisory_xact_lock: '' }] },
      {
        rows: [
          {
            scope: 'global',
            updated_count: 0,
            oldest_start: '2026-12-23T12:00:00.000Z',
          },
        ],
      },
    ]);

    const res = await consumeDbHenrikQuota({
      globalCurrentKey: 'rl:henrikdev:global:sw:104',
      globalActiveKeys: ['rl:henrikdev:global:sw:100', 'rl:henrikdev:global:sw:104'],
      globalMax: 16,
      ipCurrentKey: null,
      ipActiveKeys: [],
      perIpMax: 9,
      windowStart: new Date('2026-12-23T12:00:40.000Z'),
      expiresAt: new Date('2026-12-23T12:01:50.000Z'),
      nowMs,
      windowSpanMs: 70_000,
    });

    expect(res).toEqual({ allowed: false, scope: 'global', retryAfterSec: 25 });
    expect(batchMock).toHaveBeenCalledTimes(1);
  });
});
