import type {
  AccountProfile,
  MatchDetail,
  MatchPlayerRecord,
  MmrEvent,
  MmrSnapshot,
  Platform,
  QueueMode,
  Region,
} from '@/domain/types';

export type ProviderErrorCode =
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'LOCAL_QUOTA_EXCEEDED'
  | 'UPSTREAM_UNAVAILABLE'
  | 'TIMEOUT'
  | 'INVALID_RESPONSE'
  | 'UNAUTHORIZED';

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly statusCode?: number;
  readonly retryAfterSec?: number;

  constructor(
    code: ProviderErrorCode,
    message: string,
    options?: { statusCode?: number; retryAfterSec?: number; cause?: unknown },
  ) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.statusCode = options?.statusCode;
    this.retryAfterSec = options?.retryAfterSec;
    if (options?.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export interface ValorantDataProvider {
  readonly name: 'henrikdev' | 'riot-official' | 'mock';

  getAccountByRiotId(input: { name: string; tag: string; region?: Region }): Promise<AccountProfile>;
  getAccountByPuuid(puuid: string): Promise<AccountProfile>;

  getCurrentMmr(input: {
    region: Region;
    platform: Platform;
    puuid: string;
  }): Promise<MmrSnapshot>;

  getMmrHistory(input: {
    region: Region;
    platform: Platform;
    puuid: string;
    size?: number;
  }): Promise<MmrEvent[]>;

  getStoredMmrHistory?(input: {
    region: Region;
    platform: Platform;
    puuid: string;
    size?: number;
    page?: number;
  }): Promise<MmrEvent[]>;

  getRecentMatches(input: {
    region: Region;
    platform: Platform;
    puuid: string;
    mode?: QueueMode;
    size?: number;
    start?: number;
    onPartialPageError?: (error: unknown) => void;
  }): Promise<MatchPlayerRecord[]>;

  getMatchDetail?(input: {
    region: Region;
    matchId: string;
  }): Promise<MatchDetail>;
}
