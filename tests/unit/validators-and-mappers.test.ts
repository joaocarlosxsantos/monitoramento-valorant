import { describe, expect, it } from 'vitest';
import {
  isAllowedAssetUrl,
  isReservedDemoAccount,
  parseRiotIdInput,
  PlayerPathParamsSchema,
  PlayerQuerySchema,
} from '@/domain/validators';
import { mapHenrikAccount } from '@/providers/henrikdev/mappers';

describe('domain/validators', () => {
  it('aceita Riot ID e regiao validos', () => {
    const parsed = PlayerPathParamsSchema.safeParse({
      region: 'BR',
      name: 'Demo',
      tag: 'VAL',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.region).toBe('br');
    }
  });

  it('rejeita path traversal, caracteres de controle, regiao fora do enum e timezone invalido', () => {
    expect(
      PlayerPathParamsSchema.safeParse({ region: 'br', name: '../etc', tag: 'BR1' }).success,
    ).toBe(false);
    expect(
      PlayerPathParamsSchema.safeParse({ region: 'mars', name: 'Player', tag: 'BR1' }).success,
    ).toBe(false);
    expect(
      PlayerPathParamsSchema.safeParse({ region: 'br', name: 'Player', tag: 'B#1' }).success,
    ).toBe(false);
    expect(PlayerQuerySchema.safeParse({ tz: 'Mars/Olympus' }).success).toBe(false);
    expect(PlayerQuerySchema.safeParse({ tz: 'America/Sao_Paulo' }).success).toBe(true);
  });

  it('faz split automatico de Nome#TAG e identifica contas demo reservadas', () => {
    expect(parseRiotIdInput('Aspas#BR1')).toEqual({ name: 'Aspas', tag: 'BR1' });
    expect(parseRiotIdInput('semtag')).toBeNull();
    expect(isReservedDemoAccount('br', 'Demo', 'VAL')).toBe(true);
    expect(isReservedDemoAccount('BR', 'demoplayer', 'br1')).toBe(true);
    expect(isReservedDemoAccount('br', 'Outro', 'BR1')).toBe(false);
  });

  it('bloqueia URLs de imagem fora da allowlist media.valorant-api.com', () => {
    expect(
      isAllowedAssetUrl('https://media.valorant-api.com/playercards/abc/smallart.png'),
    ).toBe('https://media.valorant-api.com/playercards/abc/smallart.png');
    expect(isAllowedAssetUrl('https://evil.example.com/xss.png')).toBeNull();
    expect(isAllowedAssetUrl('javascript:alert(1)')).toBeNull();

    const mapped = mapHenrikAccount({
      data: {
        puuid: 'p-123',
        region: 'br',
        name: 'Jogador',
        tag: 'BR1',
        card: {
          small: 'https://evil.example.com/bad.png',
          wide: 'https://media.valorant-api.com/playercards/ok/wideart.png',
        },
      },
    });
    expect(mapped.cardSmallUrl).toBeNull();
    expect(mapped.cardWideUrl).toBe('https://media.valorant-api.com/playercards/ok/wideart.png');
  });
});
