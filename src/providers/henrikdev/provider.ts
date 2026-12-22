import 'server-only';
import { logEvent } from '@/lib/logger';
import type {
  AccountProfile,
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
  mapHenrikMatches,
  mapHenrikMmrHistory,
  mapHenrikMmrSnapshot,
} from './mappers';
import {
  HenrikAccountResponseSchema,
  HenrikMatchesV4ResponseSchema,
  HenrikMmrHistoryV2ResponseSchema,
  HenrikMmrV3ResponseSchema,
} from './schemas';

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

  async getRecentMatches(input: {
    region: Region;
    platform: Platform;
    puuid: string;
    mode?: QueueMode;
    size?: number;
    start?: number;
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
        // Falha numa página seguinte (ex.: 429) não descarta o que já veio.
        logEvent('warn', 'henrik_matches_partial_page', {
          start,
          code: error instanceof ProviderError ? error.code : 'UNKNOWN',
        });
        break;
      }
    }
    return [...records.values()];
  }
}
