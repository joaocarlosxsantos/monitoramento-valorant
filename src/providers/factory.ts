import 'server-only';
import { isHenrikConfigured } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { HenrikDevProvider } from './henrikdev/provider';
import type { ValorantDataProvider } from './types';

export function selectValorantProvider(): ValorantDataProvider {
  if (!isHenrikConfigured()) {
    throw new AppError(
      'UPSTREAM_UNAVAILABLE',
      'Servidor sem configuração: defina a variável HENRIK_API_KEY para consultar contas.',
      503,
    );
  }
  return new HenrikDevProvider();
}
