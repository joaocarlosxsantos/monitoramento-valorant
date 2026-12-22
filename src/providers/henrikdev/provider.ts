import 'server-only';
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
    const params = new URLSearchParams();
    if (input.mode && input.mode !== 'all') {
      params.set('mode', input.mode);
    }
    params.set('size', String(Math.min(Math.max(input.size ?? 10, 1), 10)));
    if (input.start !== undefined && input.start > 0) {
      params.set('start', String(input.start));
    }

    const raw = await henrikFetchJson(
      `/valorant/v4/by-puuid/matches/${input.region}/${input.platform}/${encodedPuuid}?${params.toString()}`,
    );
    const parsed = HenrikMatchesV4ResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ProviderError('INVALID_RESPONSE', 'Resposta inválida de partidas da HenrikDev API.');
    }
    return mapHenrikMatches(parsed.data, input.puuid, input.region, input.platform);
  }
}
