import { after, NextResponse } from 'next/server';
import { PlayerPathParamsSchema, PlayerQuerySchema } from '@/domain/validators';
import { AppError, toApiErrorResponse } from '@/lib/errors';
import { getPlayerDashboard } from '@/services/player-dashboard.service';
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

export async function GET(
  request: Request,
  context: { params: Promise<{ region: string; name: string; tag: string }> },
) {
  try {
    const ip = extractClientIp(request.headers);
    await enforceRateLimit({
      scope: 'player-get',
      ip,
      maxRequests: 30,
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

    const url = new URL(request.url);
    const parsedQuery = PlayerQuerySchema.safeParse({
      tz: url.searchParams.get('tz') ?? undefined,
      queue: url.searchParams.get('queue') ?? undefined,
      limit: url.searchParams.get('limit') ?? undefined,
      entry: url.searchParams.get('entry') ?? undefined,
    });

    if (!parsedQuery.success) {
      const firstMsg = parsedQuery.error.issues[0]?.message ?? 'Parâmetros de consulta inválidos.';
      throw new AppError('VALIDATION_ERROR', firstMsg, 400);
    }

    const result = await runWithHenrikQuotaContext(
      { clientIp: ip, category: 'profile' },
      () =>
        getPlayerDashboard({
          region: parsedParams.data.region,
          name: parsedParams.data.name,
          tag: parsedParams.data.tag,
          timezone: parsedQuery.data.tz,
          queue: parsedQuery.data.queue,
          limit: parsedQuery.data.limit,
          clientIp: ip,
          allowRevalidate: parsedQuery.data.entry === '1',
        }),
    );

    if (result.revalidate) {
      const revalidateFn = result.revalidate;
      try {
        after(() =>
          runWithHenrikQuotaContext({ clientIp: ip, category: 'profile' }, () => revalidateFn()),
        );
      } catch {
        // Fallback outside Next request lifecycle (e.g. unit tests)
      }
    }

    return NextResponse.json(result.dto, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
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
