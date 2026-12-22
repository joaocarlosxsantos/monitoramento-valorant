import { NextResponse } from 'next/server';
import { checkDatabaseHealth } from '@/db';
import { isHenrikConfigured } from '@/lib/env';
import { getCircuitStatus } from '@/services/circuit-breaker.service';

export const dynamic = 'force-dynamic';

export async function GET() {
  const [dbStatus, circuit] = await Promise.all([
    checkDatabaseHealth(),
    getCircuitStatus('henrikdev'),
  ]);

  const henrikConfigured = isHenrikConfigured();

  const healthy = dbStatus !== 'down';

  return NextResponse.json(
    {
      status: healthy ? 'ok' : 'degraded',
      db: dbStatus,
      henrikConfigured,
      circuitState: circuit.isOpen ? 'open' : 'closed',
      timestamp: new Date().toISOString(),
    },
    { status: healthy ? 200 : 503 },
  );
}
