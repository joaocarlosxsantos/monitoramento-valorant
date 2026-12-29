import { NextResponse } from 'next/server';
import { sanitizePublicMatchDetail } from '@/domain/match-detail-view';
import { MatchDetailPathParamsSchema } from '@/domain/validators';
import { AppError, toApiErrorResponse } from '@/lib/errors';
import { getMatchDetail, isCompleteMatchDetail } from '@/services/match-detail.service';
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
  context: { params: Promise<{ region: string; matchId: string }> },
) {
  try {
    const ip = extractClientIp(request.headers);
    await enforceRateLimit({
      scope: 'match-detail',
      ip,
      maxRequests: 20,
      windowSeconds: 60,
    });

    const rawParams = await context.params;
    const parsedParams = MatchDetailPathParamsSchema.safeParse({
      region: safeDecode(rawParams.region),
      matchId: safeDecode(rawParams.matchId),
    });

    if (!parsedParams.success) {
      const firstMsg =
        parsedParams.error.issues[0]?.message ?? 'Parâmetros de partida inválidos.';
      throw new AppError('VALIDATION_ERROR', firstMsg, 400);
    }

    const detail = await runWithHenrikQuotaContext(
      { clientIp: ip, category: 'detail' },
      () =>
        getMatchDetail({
          region: parsedParams.data.region,
          matchId: parsedParams.data.matchId,
        }),
    );

    return NextResponse.json(sanitizePublicMatchDetail(detail), {
      status: 200,
      headers: {
        'Cache-Control': isCompleteMatchDetail(detail)
          ? 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800'
          : 'public, max-age=300, s-maxage=300',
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
