export type ApiErrorCode =
  | 'PLAYER_NOT_FOUND'
  | 'MATCH_NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'SYNC_COOLDOWN'
  | 'UPSTREAM_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface ApiErrorResponse {
  error: {
    code: ApiErrorCode;
    message: string;
    retryAfterSec?: number;
  };
}

export class AppError extends Error {
  readonly code: ApiErrorCode;
  readonly statusCode: number;
  readonly retryAfterSec?: number;

  constructor(
    code: ApiErrorCode,
    message: string,
    statusCode: number,
    options?: { retryAfterSec?: number; cause?: unknown },
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.retryAfterSec = options?.retryAfterSec;
    if (options?.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export function toApiErrorResponse(err: unknown): { status: number; body: ApiErrorResponse } {
  if (err instanceof AppError) {
    return {
      status: err.statusCode,
      body: {
        error: {
          code: err.code,
          message: err.message,
          ...(err.retryAfterSec !== undefined ? { retryAfterSec: err.retryAfterSec } : {}),
        },
      },
    };
  }

  return {
    status: 500,
    body: {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Ocorreu um erro interno ao processar sua solicitação. Tente novamente em instantes.',
      },
    },
  };
}
