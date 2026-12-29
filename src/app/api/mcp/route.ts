import { NextResponse } from 'next/server';
import { AppError } from '@/lib/errors';
import { handleMcpJsonRpcRequest } from '@/server/mcp/server';
import {
  enforceRateLimit,
  extractClientIp,
  runWithHenrikQuotaContext,
} from '@/services/rate-limit.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_BODY_BYTES = 16 * 1024;
const MCP_RATE_LIMIT_MAX = 30;
const MCP_RATE_LIMIT_WINDOW_SECONDS = 60;

const DEFAULT_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function rpcError(
  status: number,
  code: number,
  message: string,
  extra?: Record<string, string>,
) {
  return NextResponse.json(
    { jsonrpc: '2.0', id: null, error: { code, message } },
    { status, headers: { ...DEFAULT_HEADERS, ...extra } },
  );
}

type BodyResult = { ok: true; text: string } | { ok: false };

// Lê o corpo em streaming e interrompe ao passar de 16 KB; não confia em Content-Length.
async function readBoundedBody(request: Request): Promise<BodyResult> {
  const reader = request.body?.getReader();
  if (!reader) return { ok: true, text: '' };

  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return { ok: false };
    }
    chunks.push(value);
  }
  return { ok: true, text: Buffer.concat(chunks).toString('utf8') };
}

export async function POST(request: Request): Promise<NextResponse> {
  const ip = extractClientIp(request.headers);

  try {
    await enforceRateLimit({
      scope: 'mcp',
      ip,
      maxRequests: MCP_RATE_LIMIT_MAX,
      windowSeconds: MCP_RATE_LIMIT_WINDOW_SECONDS,
    });
  } catch (err) {
    if (err instanceof AppError && err.statusCode === 429) {
      return rpcError(429, -32029, 'Too Many Requests', {
        'Retry-After': String(err.retryAfterSec ?? MCP_RATE_LIMIT_WINDOW_SECONDS),
      });
    }
    return rpcError(500, -32603, 'Internal error');
  }

  const body = await readBoundedBody(request);
  if (!body.ok) {
    return rpcError(413, -32600, 'Payload Too Large');
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body.text);
  } catch {
    return rpcError(400, -32700, 'Parse error');
  }

  const result = await runWithHenrikQuotaContext(
    { clientIp: ip, category: 'profile' },
    () => handleMcpJsonRpcRequest(payload, { clientIp: ip }),
  );
  if (result.kind === 'notification') {
    return new NextResponse(null, {
      status: 202,
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  return NextResponse.json(result.body, { status: 200, headers: DEFAULT_HEADERS });
}

export async function GET(): Promise<NextResponse> {
  return rpcError(405, -32600, 'Method Not Allowed', { Allow: 'POST' });
}

export async function DELETE(): Promise<NextResponse> {
  return rpcError(405, -32600, 'Method Not Allowed', { Allow: 'POST' });
}
