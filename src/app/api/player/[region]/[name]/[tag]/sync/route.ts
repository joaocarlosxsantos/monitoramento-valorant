import { NextResponse } from 'next/server';
import { PlayerPathParamsSchema, SyncRequestBodySchema } from '@/domain/validators';
import { AppError, toApiErrorResponse } from '@/lib/errors';
import { forceSyncPlayerDashboard } from '@/services/player-dashboard.service';
import {
  enforceRateLimit,
  extractClientIp,
  runWithHenrikQuotaContext,
} from '@/services/rate-limit.service';

export const dynamic = 'force-dynamic';

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ region: string; name: string; tag: string }> },
) {
  try {
    const ip = extractClientIp(request.headers);
    await enforceRateLimit({
      scope: 'player-sync',
      ip,
      maxRequests: 5,
      windowSeconds: 60,
    });

    const rawParams = await context.params;
    const parsedParams = PlayerPathParamsSchema.safeParse({
      region: safeDecode(rawParams.region),
      name: safeDecode(rawParams.name),
      tag: safeDecode(rawParams.tag),
    });

    if (!parsedParams.success) {
      const firstMsg = parsedParams.error.issues[0]?.message ?? 'Parâmetros de jogador inválidos.';
      throw new AppError('VALIDATION_ERROR', firstMsg, 400);
    }

    let rawBody: unknown = {};
    try {
      const text = await request.text();
      if (text.trim().length > 0) {
        rawBody = JSON.parse(text);
      }
    } catch {
      throw new AppError('VALIDATION_ERROR', 'Corpo JSON inválido.', 400);
    }

    const parsedBody = SyncRequestBodySchema.safeParse(rawBody);
    if (!parsedBody.success) {
      const firstMsg = parsedBody.error.issues[0]?.message ?? 'Dados de sincronização inválidos.';
      throw new AppError('VALIDATION_ERROR', firstMsg, 400);
    }

    const result = await runWithHenrikQuotaContext(
      { clientIp: ip, category: 'profile' },
      () =>
        forceSyncPlayerDashboard({
          region: parsedParams.data.region,
          name: parsedParams.data.name,
          tag: parsedParams.data.tag,
          timezone: parsedBody.data.tz ?? 'America/Sao_Paulo',
          limit: parsedBody.data.limit ?? 20,
          clientIp: ip,
        }),
    );

    if (result.status === 'already_syncing') {
      return NextResponse.json(
        { status: 'already_syncing', message: 'Sincronização já em andamento.' },
        { status: 202, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    return NextResponse.json(result.dto, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    const { status, body } = toApiErrorResponse(err);
    const headers: HeadersInit = { 'Cache-Control': 'no-store' };
    if (body.error.retryAfterSec !== undefined) {
      headers['Retry-After'] = String(body.error.retryAfterSec);
    }
    return NextResponse.json(body, { status, headers });
  }
}
