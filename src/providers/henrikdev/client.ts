import 'server-only';
import { getServerEnv } from '@/lib/env';
import { logEvent } from '@/lib/logger';
import { consumeHenrikGlobalQuota } from '@/services/rate-limit.service';
import { ProviderError } from '../types';

const HENRIK_BASE_URL = 'https://api.henrikdev.xyz';
const REQUEST_TIMEOUT_MS = 8000;
const RETRYABLE_STATUS = new Set([502, 503, 504]);

export interface HenrikFetchOptions {
  timeoutMs?: number;
  retry?: boolean;
}

function parseRetryAfter(headerValue: string | null): number {
  if (!headerValue) return 60;
  const numeric = Number.parseInt(headerValue, 10);
  if (!Number.isNaN(numeric) && numeric > 0) {
    return Math.min(numeric, 300);
  }
  return 60;
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function henrikFetchJson(
  path: string,
  options?: HenrikFetchOptions,
): Promise<unknown> {
  const { HENRIK_API_KEY } = getServerEnv();
  if (!HENRIK_API_KEY) {
    throw new ProviderError('UNAUTHORIZED', 'HENRIK_API_KEY não configurada.', {
      statusCode: 401,
    });
  }

  const url = `${HENRIK_BASE_URL}${path}`;
  const timeoutMs = options?.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const maxAttempts = options?.retry === false ? 1 : 2;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const quota = await consumeHenrikGlobalQuota();
    if (!quota.allowed) {
      logEvent('warn', 'henrikdev_global_quota_exceeded', {
        retryAfterSec: quota.retryAfterSec,
        path,
      });
      throw new ProviderError(
        'LOCAL_QUOTA_EXCEEDED',
        'Cota global temporária da HenrikDev API atingida.',
        {
          statusCode: 429,
          retryAfterSec: quota.retryAfterSec,
        },
      );
    }

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: HENRIK_API_KEY,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(timeoutMs),
        cache: 'no-store',
      });

      if (response.ok) {
        return await response.json();
      }

      if (response.status === 404) {
        throw new ProviderError('NOT_FOUND', 'Conta não encontrada na HenrikDev API.', {
          statusCode: 404,
        });
      }

      if (response.status === 401 || response.status === 403) {
        logEvent('error', 'henrikdev_unauthorized', { statusCode: response.status, path });
        throw new ProviderError('UNAUTHORIZED', 'Chave da HenrikDev API inválida ou expirada.', {
          statusCode: response.status,
        });
      }

      if (response.status === 429) {
        const retryAfterSec = parseRetryAfter(
          response.headers.get('retry-after') ?? response.headers.get('x-ratelimit-reset'),
        );
        logEvent('warn', 'henrikdev_rate_limited', { retryAfterSec, path });
        throw new ProviderError('RATE_LIMITED', 'Limite da HenrikDev API atingido.', {
          statusCode: 429,
          retryAfterSec,
        });
      }

      if (RETRYABLE_STATUS.has(response.status) && attempt < maxAttempts - 1) {
        await sleep(300 + Math.floor(Math.random() * 150));
        continue;
      }

      logEvent('warn', 'henrikdev_upstream_error', { statusCode: response.status, path });
      throw new ProviderError('UPSTREAM_UNAVAILABLE', 'HenrikDev API temporariamente indisponível.', {
        statusCode: response.status,
      });
    } catch (err) {
      if (err instanceof ProviderError) {
        throw err;
      }

      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      if (isTimeout) {
        logEvent('warn', 'henrikdev_timeout', { path });
        throw new ProviderError('TIMEOUT', 'Tempo limite excedido ao consultar a HenrikDev API.');
      }

      if (attempt < maxAttempts - 1) {
        await sleep(300 + Math.floor(Math.random() * 150));
        continue;
      }

      logEvent('error', 'henrikdev_network_error', { path });
      throw new ProviderError('UPSTREAM_UNAVAILABLE', 'Erro de rede ao consultar a HenrikDev API.', {
        cause: err,
      });
    }
  }

  throw new ProviderError('UPSTREAM_UNAVAILABLE', 'Falha inesperada na HenrikDev API.');
}
