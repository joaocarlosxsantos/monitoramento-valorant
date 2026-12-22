import 'server-only';
import type { DashboardMeta } from '@/domain/types';
import { isReservedDemoAccount } from '@/domain/validators';
import { getServerEnv, isHenrikConfigured, resolveProviderMode } from '@/lib/env';
import { HenrikDevProvider } from './henrikdev/provider';
import { MockValorantProvider } from './mock/provider';
import type { ValorantDataProvider } from './types';

export interface ProviderSelection {
  provider: ValorantDataProvider;
  isDemoData: boolean;
  demoReason: DashboardMeta['demoReason'];
}

export function selectValorantProvider(input: {
  region: string;
  name: string;
  tag: string;
}): ProviderSelection {
  if (isReservedDemoAccount(input.region, input.name, input.tag)) {
    return {
      provider: new MockValorantProvider(),
      isDemoData: true,
      demoReason: 'reserved-demo-account',
    };
  }

  const env = getServerEnv();
  if (env.VALORANT_PROVIDER === 'mock') {
    return {
      provider: new MockValorantProvider(),
      isDemoData: true,
      demoReason: 'mock-provider',
    };
  }

  if (!isHenrikConfigured()) {
    return {
      provider: new MockValorantProvider(),
      isDemoData: true,
      demoReason: 'missing-api-key',
    };
  }

  if (resolveProviderMode() === 'henrikdev') {
    return {
      provider: new HenrikDevProvider(),
      isDemoData: false,
      demoReason: null,
    };
  }

  return {
    provider: new MockValorantProvider(),
    isDemoData: true,
    demoReason: 'missing-api-key',
  };
}
