import 'server-only';
import { logEvent } from '@/lib/logger';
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
import { ProviderError, type ValorantDataProvider } from '../types';
import { henrikFetchJson } from './client';
import {
  mapHenrikAccount,
  mapHenrikMatchDetail,
  mapHenrikMatches,
  mapHenrikMmrHistory,
  mapHenrikMmrSnapshot,
  mapHenrikStoredMmrHistory,
} from './mappers';
import {
  HenrikAccountResponseSchema,
  HenrikMatchesV4ResponseSchema,
  HenrikMatchV4ResponseSchema,
  HenrikMmrHistoryV2ResponseSchema,
  HenrikMmrV3ResponseSchema,
  HenrikStoredMmrHistoryV2ResponseSchema,
} from './schemas';

export const STORED_MMR_TIMEOUT_MS = 4000;

export class HenrikDevProvider implements ValorantDataProvider {
  readonly name = 'henrikdev' as const;

  async getAccountByRiotId(input: {
    name: string;
    tag: string;
    region?: Region;
  }): Promise<AccountProfile> {
    const encodedName = encodeURIComponent(input.name);
    const encodedTag = encodeURIComponent(input.tag);
    const raw = await henrikFetchJson(`/valorant/v1/account/${encodedName}/${encodedTag}`);
    const parsed = HenrikAccountResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ProviderError('INVALID_RESPONSE', 'Resposta inválida de conta da HenrikDev API.');
    }
    return mapHenrikAccount(parsed.data, input.region ?? 'br');
  }

  async getAccountByPuuid(puuid: string): Promise<AccountProfile> {
    const encodedPuuid = encodeURIComponent(puuid);
    const raw = await henrikFetchJson(`/valorant/v1/by-puuid/account/${encodedPuuid}`);
    const parsed = HenrikAccountResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ProviderError('INVALID_RESPONSE', 'Resposta inválida de conta (puuid) da HenrikDev API.');
    }
    return mapHenrikAccount(parsed.data);
  }

  async getCurrentMmr(input: {
    region: Region;
    platform: Platform;
    puuid: string;
  }): Promise<MmrSnapshot> {
    const encodedPuuid = encodeURIComponent(input.puuid);
    const raw = await henrikFetchJson(
      `/valorant/v3/by-puuid/mmr/${input.region}/${input.platform}/${encodedPuuid}`,
    );
    const parsed = HenrikMmrV3ResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ProviderError('INVALID_RESPONSE', 'Resposta inválida de MMR da HenrikDev API.');
    }
    return mapHenrikMmrSnapshot(parsed.data);
  }

  async getMmrHistory(input: {
    region: Region;
    platform: Platform;
    puuid: string;
    size?: number;
  }): Promise<MmrEvent[]> {
    const encodedPuuid = encodeURIComponent(input.puuid);
    const raw = await henrikFetchJson(
      `/valorant/v2/by-puuid/mmr-history/${input.region}/${input.platform}/${encodedPuuid}`,
    );
    const parsed = HenrikMmrHistoryV2ResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ProviderError('INVALID_RESPONSE', 'Resposta inválida de histórico MMR da HenrikDev API.');
    }
    const mapped = mapHenrikMmrHistory(parsed.data);
    return input.size ? mapped.slice(0, input.size) : mapped;
  }

  async getStoredMmrHistory(input: {
    region: Region;
    platform: Platform;
    puuid: string;
    size?: number;
    page?: number;
  }): Promise<MmrEvent[]> {
    const encodedPuuid = encodeURIComponent(input.puuid);
    const params = new URLSearchParams();
    const size = Math.max(1, input.size ?? 100);
    const page = Math.max(1, input.page ?? 1);
    params.set('size', String(size));
    params.set('page', String(page));

    const raw = await henrikFetchJson(
      `/valorant/v2/by-puuid/stored-mmr-history/${input.region}/${input.platform}/${encodedPuuid}?${params.toString()}`,
      { timeoutMs: STORED_MMR_TIMEOUT_MS, retry: false },
    );
    const parsed = HenrikStoredMmrHistoryV2ResponseSchema.safeParse(raw);
    if (!parsed.success) {
      logEvent('warn', 'henrik_stored_mmr_schema_invalid', {
        issueCount: parsed.error.issues.length,
        paths: parsed.error.issues.slice(0, 5).map((issue) => issue.path.join('.')),
      });
      throw new ProviderError(
        'INVALID_RESPONSE',
        'Resposta inválida de histórico MMR armazenado da HenrikDev API.',
      );
    }
    return mapHenrikStoredMmrHistory(parsed.data);
  }

  async getRecentMatches(input: {
    region: Region;
    platform: Platform;
    puuid: string;
    mode?: QueueMode;
    size?: number;
    start?: number;
    onPartialPageError?: (error: unknown) => void;
  }): Promise<MatchPlayerRecord[]> {
    const encodedPuuid = encodeURIComponent(input.puuid);
    const size = Math.max(input.size ?? 10, 1);
    const records = new Map<string, MatchPlayerRecord>();

    // A HenrikDev devolve no máximo 10 partidas por chamada: paginar com `start`.
    for (let offset = 0; offset < size; offset += 10) {
      const pageSize = Math.min(size - offset, 10);
      const start = (input.start ?? 0) + offset;
      const params = new URLSearchParams();
      if (input.mode && input.mode !== 'all') {
        params.set('mode', input.mode);
      }
      params.set('size', String(pageSize));
      if (start > 0) {
        params.set('start', String(start));
      }

      try {
        const raw = await henrikFetchJson(
          `/valorant/v4/by-puuid/matches/${input.region}/${input.platform}/${encodedPuuid}?${params.toString()}`,
        );
        const parsed = HenrikMatchesV4ResponseSchema.safeParse(raw);
        if (!parsed.success) {
          throw new ProviderError('INVALID_RESPONSE', 'Resposta inválida de partidas da HenrikDev API.');
        }
        for (const record of mapHenrikMatches(parsed.data, input.puuid, input.region, input.platform)) {
          records.set(record.matchId, record);
        }
        if (parsed.data.data.length < pageSize) break;
      } catch (error) {
        if (offset === 0) throw error;
        // Falha numa página seguinte (ex.: 429 ou teto local) não descarta o que já veio,
        // mas notifica o chamador para marcar o lote como parcial e evitar falso reachedEnd.
        input.onPartialPageError?.(error);
        logEvent('warn', 'henrik_matches_partial_page', {
          start,
          code: error instanceof ProviderError ? error.code : 'UNKNOWN',
        });
        break;
      }
    }
    return [...records.values()];
  }

  async getMatchDetail(input: {
    region: Region;
    matchId: string;
  }): Promise<MatchDetail> {
    const encodedMatchId = encodeURIComponent(input.matchId);
    const raw = await henrikFetchJson(`/valorant/v4/match/${input.region}/${encodedMatchId}`);
    const parsed = HenrikMatchV4ResponseSchema.safeParse(raw);
    if (!parsed.success) {
      logEvent('warn', 'henrik_match_detail_schema_invalid', {
        matchId: input.matchId,
        issueCount: parsed.error.issues.length,
      });
      throw new ProviderError(
        'INVALID_RESPONSE',
        'Resposta inválida de detalhe da partida da HenrikDev API.',
      );
    }
    return mapHenrikMatchDetail(parsed.data, input.region);
  }
}
