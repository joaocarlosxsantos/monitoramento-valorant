import { z } from 'zod';
import { isValidTimezone } from './timezone';
import type { Region } from './types';

export const REGIONS = ['br', 'na', 'eu', 'ap', 'kr', 'latam'] as const;

export const REGION_LABELS: Record<Region, string> = {
  br: 'Brasil (BR)',
  na: 'América do Norte (NA)',
  eu: 'Europa (EU)',
  latam: 'América Latina (LATAM)',
  ap: 'Ásia-Pacífico (AP)',
  kr: 'Coreia (KR)',
};

export const RegionSchema = z.enum(REGIONS, {
  error: 'Região inválida. Use: br, na, eu, ap, kr ou latam.',
});

export const PlatformSchema = z.enum(['pc', 'console']).default('pc');
export const QueueFilterSchema = z.enum(['competitive', 'all']).default('competitive');

export const RiotNameSchema = z
  .string()
  .trim()
  .min(3, 'O nome deve ter entre 3 e 16 caracteres.')
  .max(16, 'O nome deve ter entre 3 e 16 caracteres.')
  .refine((v) => !/[\u0000-\u001F\u007F/\\?#%]/.test(v) && !v.includes('..'), {
    message: 'O nome contém caracteres inválidos.',
  });

export const RiotTagSchema = z
  .string()
  .trim()
  .min(3, 'A tag deve ter entre 3 e 5 caracteres.')
  .max(5, 'A tag deve ter entre 3 e 5 caracteres.')
  .regex(/^[a-zA-Z0-9]+$/, 'A tag deve conter apenas letras e números.');

export const TimezoneSchema = z
  .string()
  .trim()
  .max(64, 'Fuso horário inválido.')
  .default('America/Sao_Paulo')
  .refine((tz) => isValidTimezone(tz), {
    message: 'Fuso horário IANA inválido.',
  });

export const PlayerPathParamsSchema = z.object({
  region: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(RegionSchema),
  name: RiotNameSchema,
  tag: RiotTagSchema,
});

export const MatchIdSchema = z
  .string()
  .trim()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador de partida inválido.',
  );

export const MatchDetailPathParamsSchema = z.object({
  region: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(RegionSchema),
  matchId: MatchIdSchema,
});

export const MIN_MATCHES_LIMIT = 5;
export const DEFAULT_MATCHES_LIMIT = 20;
export const MAX_MATCHES_LIMIT = 100;
export const MATCHES_PAGE_STEP = 20;
export const BACKFILL_PAGE_SIZE = 20;
export const DEFAULT_BACKFILL_START = 20;
export const MAX_BACKFILL_START = 80;
export const DEFAULT_BACKFILL_LIMIT = 40;

export const PlayerQuerySchema = z.object({
  tz: TimezoneSchema.optional().default('America/Sao_Paulo'),
  queue: QueueFilterSchema.optional().default('competitive'),
  limit: z.coerce
    .number()
    .int()
    .min(MIN_MATCHES_LIMIT)
    .max(MAX_MATCHES_LIMIT)
    .optional()
    .default(DEFAULT_MATCHES_LIMIT),
  entry: z.enum(['0', '1']).optional(),
});

export const SyncRequestBodySchema = z
  .object({
    tz: TimezoneSchema.optional(),
    limit: z.coerce.number().int().min(MIN_MATCHES_LIMIT).max(MAX_MATCHES_LIMIT).optional(),
  })
  .optional()
  .default({});

export const HistoryBackfillBodySchema = z
  .object({
    tz: TimezoneSchema.optional(),
    start: z
      .number()
      .int('O deslocamento inicial deve ser um número inteiro.')
      .min(0, 'O deslocamento inicial deve ser entre 0 e 80.')
      .max(MAX_BACKFILL_START, 'O deslocamento inicial deve ser entre 0 e 80.')
      .optional()
      .default(DEFAULT_BACKFILL_START),
    limit: z
      .number()
      .int('O limite deve ser um número inteiro.')
      .min(MIN_MATCHES_LIMIT, 'O limite deve ser entre 5 e 100.')
      .max(MAX_MATCHES_LIMIT, 'O limite deve ser entre 5 e 100.')
      .optional()
      .default(DEFAULT_BACKFILL_LIMIT),
  })
  .optional()
  .default({
    tz: 'America/Sao_Paulo',
    start: DEFAULT_BACKFILL_START,
    limit: DEFAULT_BACKFILL_LIMIT,
  });

export function normalizeRiotPart(value: string): string {
  return value.trim().toLowerCase();
}


export function parseRiotIdInput(raw: string): { name: string; tag: string } | null {
  const trimmed = raw.trim();
  const hashIndex = trimmed.indexOf('#');
  if (hashIndex <= 0 || hashIndex === trimmed.length - 1) return null;
  const name = trimmed.slice(0, hashIndex).trim();
  const tag = trimmed.slice(hashIndex + 1).trim();
  if (!name || !tag) return null;
  return { name, tag };
}

export function isAllowedAssetUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' && parsed.hostname === 'media.valorant-api.com') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
