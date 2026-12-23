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
import { buildDemoAccount, buildDemoDataset } from './fixtures';

export class MockValorantProvider implements ValorantDataProvider {
  readonly name = 'mock' as const;
  private readonly nowFactory: () => Date;

  constructor(nowFactory: () => Date = () => new Date()) {
    this.nowFactory = nowFactory;
  }

  async getAccountByRiotId(input: {
    name: string;
    tag: string;
    region?: Region;
  }): Promise<AccountProfile> {
    if (input.name.toLowerCase() === 'notfound' && input.tag.toLowerCase() === '404') {
      throw new ProviderError('NOT_FOUND', 'Conta não encontrada no modo demo.', {
        statusCode: 404,
      });
    }
    return buildDemoAccount({
      name: input.name,
      tag: input.tag,
      region: input.region ?? 'br',
    });
  }

  async getAccountByPuuid(puuid: string): Promise<AccountProfile> {
    const cleaned = puuid.replace(/^demo-puuid-/, '');
    const parts = cleaned.split('-');
    const region = (parts[0] as Region) || 'br';
    const tag = parts.length >= 3 ? (parts[parts.length - 1] ?? 'VAL').toUpperCase() : 'VAL';
    const name = parts.length >= 3 ? parts.slice(1, -1).join('-') : 'Demo';
    return buildDemoAccount({ name, tag, region });
  }

  async getCurrentMmr(input: {
    region: Region;
    platform: Platform;
    puuid: string;
  }): Promise<MmrSnapshot> {
    const account = await this.getAccountByPuuid(input.puuid);
    const dataset = buildDemoDataset({ ...account, region: input.region }, this.nowFactory());
    return dataset.mmr;
  }

  async getMmrHistory(input: {
    region: Region;
    platform: Platform;
    puuid: string;
    size?: number;
  }): Promise<MmrEvent[]> {
    const account = await this.getAccountByPuuid(input.puuid);
    const dataset = buildDemoDataset({ ...account, region: input.region }, this.nowFactory());
    return input.size ? dataset.mmrHistory.slice(0, input.size) : dataset.mmrHistory;
  }

  async getStoredMmrHistory(input: {
    region: Region;
    platform: Platform;
    puuid: string;
    size?: number;
    page?: number;
  }): Promise<MmrEvent[]> {
    const account = await this.getAccountByPuuid(input.puuid);
    const dataset = buildDemoDataset({ ...account, region: input.region }, this.nowFactory());
    return input.size ? dataset.mmrHistory.slice(0, input.size) : dataset.mmrHistory;
  }

  async getRecentMatches(input: {
    region: Region;
    platform: Platform;
    puuid: string;
    mode?: QueueMode;
    size?: number;
  }): Promise<MatchPlayerRecord[]> {
    const account = await this.getAccountByPuuid(input.puuid);
    const dataset = buildDemoDataset({ ...account, region: input.region }, this.nowFactory());
    return input.size ? dataset.matches.slice(0, input.size) : dataset.matches;
  }
}
