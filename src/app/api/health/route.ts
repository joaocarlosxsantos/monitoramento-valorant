import { NextResponse } from 'next/server';
import { checkDatabaseHealth } from '@/db';
import { isHenrikConfigured, resolveProviderMode } from '@/lib/env';
import { getCircuitStatus } from '@/services/circuit-breaker.service';

export const dynamic = 'force-dynamic';

export async function GET() {
  const [dbStatus, circuit] = await Promise.all([
    checkDatabaseHealth(),
    getCircuitStatus('henrikdev'),
  ]);

  const henrikConfigured = isHenrikConfigured();
  const providerMode = resolveProviderMode();

  const healthy = dbStatus !== 'down';

  return NextResponse.json(
    {
      status: healthy ? 'ok' : 'degraded',
      db: dbStatus,
      henrikConfigured,
      providerMode,
      circuitState: circuit.isOpen ? 'open' : 'closed',
      timestamp: new Date().toISOString(),
    },
    { status: healthy ? 200 : 503 },
  );
}
