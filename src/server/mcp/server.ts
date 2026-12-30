import 'server-only';
import { z } from 'zod';
import {
  MatchIdSchema,
  PlayerPathParamsSchema,
  RegionSchema,
  RiotNameSchema,
  RiotTagSchema,
  TimezoneSchema,
} from '@/domain/validators';
import { AppError } from '@/lib/errors';
import { logEvent } from '@/lib/logger';
import { getMatchDetailForMcp } from '@/services/match-detail.service';
import {
  getMcpMatchHistory,
  getMcpPlayerAnalytics,
  getMcpPlayerInsights,
  getMcpPlayerOverview,
  getPlayerWeeklyReport,
} from '@/services/player-dashboard.service';
import {
  type HenrikQuotaCategory,
  runWithHenrikQuotaContext,
} from '@/services/rate-limit.service';

export const MCP_PROTOCOL_VERSION = '2025-03-26';
export const MCP_SERVER_INFO = { name: 'valpulse-mcp', version: '1.2.0' };
export const MCP_CAPABILITIES = {
  tools: { listChanged: false },
};

const MCP_INSTRUCTIONS =
  'Servidor MCP somente leitura do ValPulse para monitoramento de contas públicas de Valorant (6 ferramentas valorant_*). ' +
  'Use valorant_weekly_report para o resumo semanal (7d completos + hoje parcial + comparativo 7d vs 7d + drivers da semana); ' +
  'valorant_player_overview para elo/pico, Resumo de Hoje, timeline 7d, KPIs gerais e evolução RR; ' +
  'valorant_player_analytics para agentes, mapas (com melhor agente por mapa), recordes pessoais, duos/trios/squads, horários/dias e estatísticas por round/armas; ' +
  'valorant_player_insights para diagnósticos acionáveis determinísticos (fadiga de sessão/tilt, plano de pool com RR real, diagnóstico de estilo por função, consistência/jogos apertados e fatores da semana); ' +
  'valorant_match_history para listar/filtrar até 100 partidas com matchId; e ' +
  'valorant_match_detail para detalhe completo de uma partida já sincronizada (10 jogadores, dano, economia, FB/FD, KAST%, clutches e timeline round a round). ' +
  'Obtenha o matchId via valorant_match_history, valorant_weekly_report ou valorant_player_analytics antes de chamar valorant_match_detail, ' +
  'e informe name + tag em valorant_match_detail para receber a visão separada em player, teammates (com inSameParty) e opponents. ' +
  'Em chamadas encadeadas de perfil/analytics/insights/histórico na mesma conversa, passe sync: "cache_only" a partir da 2ª chamada para economizar cota externa.';

const SECRET_KEYS = new Set([
  'apiKey',
  'authorization',
  'password',
  'passwordHash',
  'secret',
  'token',
  'databaseUrl',
  'connectionString',
  'henrikApiKey',
  'rateLimitSalt',
]);

const JSONRPC_ERRORS = {
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
} as const;

export type JsonRpcId = string | number | null;

export interface McpRequestContext {
  clientIp?: string;
  now?: Date;
}

export type McpDispatchResult =
  | { kind: 'response'; status: 200; body: unknown }
  | { kind: 'notification' };

function stripSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      if (SECRET_KEYS.has(key)) continue;
      out[key] = stripSecrets(inner);
    }
    return out;
  }
  return value;
}

function jsonRpcSuccess(id: JsonRpcId, result: unknown) {
  return { jsonrpc: '2.0', id, result };
}

function jsonRpcError(
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown,
) {
  return {
    jsonrpc: '2.0',
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  };
}

function errorResult(message: string) {
  return {
    content: [{ type: 'text' as const, text: message }],
    structuredContent: { error: message },
    isError: true,
  };
}

function toSafeToolErrorMessage(err: unknown): string {
  if (err instanceof AppError) {
    switch (err.code) {
      case 'MATCH_NOT_FOUND':
        return 'Partida não encontrada na base sincronizada do ValPulse. Consulte valorant_match_history ou valorant_weekly_report primeiro para obter um matchId válido.';
      case 'PLAYER_NOT_FOUND':
        if (err.message.includes('cache_only') || err.message.includes('sync: "auto"')) {
          return err.message;
        }
        return 'Conta não encontrada. Verifique região, nome e tag.';
      case 'VALIDATION_ERROR':
        return err.message;
      case 'RATE_LIMITED':
      case 'SYNC_COOLDOWN':
        if (err.retryAfterSec !== undefined && err.retryAfterSec > 0) {
          return `Limite temporário de consultas atingido. Tente novamente em ~${err.retryAfterSec}s.`;
        }
        return 'Limite temporário de consultas atingido. Tente novamente em instantes.';
      case 'UPSTREAM_UNAVAILABLE':
        return 'API externa temporariamente indisponível. Tente novamente em instantes.';
      default:
        return 'Não foi possível concluir a consulta agora. Tente novamente em instantes.';
    }
  }
  return 'Não foi possível concluir a consulta agora. Tente novamente em instantes.';
}

const NormalizedRegionSchema = z.string().trim().toLowerCase().pipe(RegionSchema);

const SyncModeSchema = z.enum(['auto', 'cache_only'], {
  error: 'Modo de sincronização inválido. Use: auto ou cache_only.',
});

const OverviewSectionSchema = z.enum(
  ['rank', 'today', 'rr_timeline', 'overview', 'rr_history'],
  { error: 'Seção inválida. Use: rank, today, rr_timeline, overview ou rr_history.' },
);

const AnalyticsSectionSchema = z.enum(
  ['agents', 'maps', 'records', 'party_stats', 'time_performance', 'round_stats'],
  {
    error:
      'Seção inválida. Use: agents, maps, records, party_stats, time_performance ou round_stats.',
  },
);

const InsightsSectionSchema = z.enum(
  [
    'session_fatigue',
    'pool_plan',
    'playstyle_diagnosis',
    'consistency_impact',
    'recent_drivers',
  ],
  {
    error:
      'Seção inválida. Use: session_fatigue, pool_plan, playstyle_diagnosis, consistency_impact ou recent_drivers.',
  },
);

const McpQueueFilterSchema = z.enum(['competitive', 'all'], {
  error: 'Fila inválida. Use: competitive ou all.',
});

const MatchResultFilterSchema = z.enum(['win', 'loss', 'draw', 'remake'], {
  error: 'Resultado inválido. Use: win, loss, draw ou remake.',
});

const weeklyReportArgsSchema = PlayerPathParamsSchema.strict();

const weeklyReportSchemaForJson = z.object({
  region: RegionSchema.describe('Região da conta Valorant (br, na, eu, ap, kr ou latam).'),
  name: RiotNameSchema.describe('Nome do Riot ID antes de # (3 a 16 caracteres).'),
  tag: RiotTagSchema.describe('Tag do Riot ID após # (3 a 5 caracteres alfanuméricos, como texto).'),
});

const DEFAULT_OVERVIEW_SECTIONS: Array<z.infer<typeof OverviewSectionSchema>> = [
  'rank',
  'today',
  'rr_timeline',
  'overview',
];

const playerOverviewArgsSchema = z.object({
  region: NormalizedRegionSchema,
  name: RiotNameSchema,
  tag: RiotTagSchema,
  timezone: TimezoneSchema.optional().default('America/Sao_Paulo'),
  windowSize: z
    .number()
    .int('windowSize deve ser um número inteiro.')
    .min(5, 'windowSize deve ser entre 5 e 100.')
    .max(100, 'windowSize deve ser entre 5 e 100.')
    .optional()
    .default(20),
  sections: z
    .array(OverviewSectionSchema)
    .min(1, 'Informe ao menos 1 seção em sections.')
    .max(5, 'Informe no máximo 5 seções em sections.')
    .optional()
    .default(DEFAULT_OVERVIEW_SECTIONS),
  rrHistoryLimit: z
    .number()
    .int('rrHistoryLimit deve ser um número inteiro.')
    .min(5, 'rrHistoryLimit deve ser entre 5 e 100.')
    .max(100, 'rrHistoryLimit deve ser entre 5 e 100.')
    .optional()
    .default(20),
  sync: SyncModeSchema.optional().default('auto'),
}).strict();

const playerOverviewSchemaForJson = z.object({
  region: RegionSchema.describe('Região da conta Valorant (br, na, eu, ap, kr ou latam).'),
  name: RiotNameSchema.describe('Nome do Riot ID antes de # (3 a 16 caracteres).'),
  tag: RiotTagSchema.describe('Tag do Riot ID após # (3 a 5 caracteres alfanuméricos, como texto).'),
  timezone: TimezoneSchema.optional()
    .default('America/Sao_Paulo')
    .describe('Fuso horário IANA para corte de hoje e datas (padrão: America/Sao_Paulo).'),
  windowSize: z
    .number()
    .int()
    .min(5)
    .max(100)
    .optional()
    .default(20)
    .describe('Quantidade de partidas recentes usadas nos KPIs de overview (5 a 100; padrão: 20).'),
  sections: z
    .array(OverviewSectionSchema)
    .min(1)
    .max(5)
    .optional()
    .default(DEFAULT_OVERVIEW_SECTIONS)
    .describe(
      'Blocos a retornar. Padrão: rank, today, rr_timeline, overview. Inclua rr_history se precisar da série ponto a ponto.',
    ),
  rrHistoryLimit: z
    .number()
    .int()
    .min(5)
    .max(100)
    .optional()
    .default(20)
    .describe('Limite de pontos quando sections inclui rr_history (5 a 100; padrão: 20).'),
  sync: SyncModeSchema.optional()
    .default('auto')
    .describe(
      'auto: atualiza quando dados salvos estiverem fora do TTL de 4 min; cache_only: lê apenas banco/cache sem consultar HenrikDev.',
    ),
});

const DEFAULT_ANALYTICS_SECTIONS: Array<z.infer<typeof AnalyticsSectionSchema>> = [
  'agents',
  'maps',
  'records',
  'party_stats',
  'time_performance',
  'round_stats',
];

const playerAnalyticsArgsSchema = z.object({
  region: NormalizedRegionSchema,
  name: RiotNameSchema,
  tag: RiotTagSchema,
  timezone: TimezoneSchema.optional().default('America/Sao_Paulo'),
  agentsWindowSize: z
    .number()
    .int('agentsWindowSize deve ser um número inteiro.')
    .min(5, 'agentsWindowSize deve ser entre 5 e 100.')
    .max(100, 'agentsWindowSize deve ser entre 5 e 100.')
    .optional()
    .default(20),
  sections: z
    .array(AnalyticsSectionSchema)
    .min(1, 'Informe ao menos 1 seção em sections.')
    .max(6, 'Informe no máximo 6 seções em sections.')
    .optional()
    .default(DEFAULT_ANALYTICS_SECTIONS),
  sync: SyncModeSchema.optional().default('auto'),
}).strict();

const playerAnalyticsSchemaForJson = z.object({
  region: RegionSchema.describe('Região da conta Valorant (br, na, eu, ap, kr ou latam).'),
  name: RiotNameSchema.describe('Nome do Riot ID antes de # (3 a 16 caracteres).'),
  tag: RiotTagSchema.describe('Tag do Riot ID após # (3 a 5 caracteres alfanuméricos, como texto).'),
  timezone: TimezoneSchema.optional()
    .default('America/Sao_Paulo')
    .describe('Fuso horário IANA para recordes e desempenho por horário/dia (padrão: America/Sao_Paulo).'),
  agentsWindowSize: z
    .number()
    .int()
    .min(5)
    .max(100)
    .optional()
    .default(20)
    .describe(
      'Janela de partidas recentes usada na agregação de agentes (5 a 100; padrão: 20). Mapas, recordes, duos, horários e rounds usam até 200 partidas competitivas salvas.',
    ),
  sections: z
    .array(AnalyticsSectionSchema)
    .min(1)
    .max(6)
    .optional()
    .default(DEFAULT_ANALYTICS_SECTIONS)
    .describe('Seções analíticas desejadas. Se omitido, retorna todas as 6 seções.'),
  sync: SyncModeSchema.optional()
    .default('auto')
    .describe('auto: atualiza quando stale; cache_only: lê apenas banco/cache sem consumir cota externa.'),
});

const DEFAULT_INSIGHTS_SECTIONS: Array<z.infer<typeof InsightsSectionSchema>> = [
  'session_fatigue',
  'pool_plan',
  'playstyle_diagnosis',
  'consistency_impact',
  'recent_drivers',
];

const playerInsightsArgsSchema = z
  .object({
    region: NormalizedRegionSchema,
    name: RiotNameSchema,
    tag: RiotTagSchema,
    timezone: TimezoneSchema.optional().default('America/Sao_Paulo'),
    sections: z
      .array(InsightsSectionSchema)
      .min(1, 'Informe ao menos 1 seção em sections.')
      .max(5, 'Informe no máximo 5 seções em sections.')
      .optional()
      .default(DEFAULT_INSIGHTS_SECTIONS),
    sync: SyncModeSchema.optional().default('auto'),
  })
  .strict();

const playerInsightsSchemaForJson = z.object({
  region: RegionSchema.describe('Região da conta Valorant (br, na, eu, ap, kr ou latam).'),
  name: RiotNameSchema.describe('Nome do Riot ID antes de # (3 a 16 caracteres).'),
  tag: RiotTagSchema.describe('Tag do Riot ID após # (3 a 5 caracteres alfanuméricos, como texto).'),
  timezone: TimezoneSchema.optional()
    .default('America/Sao_Paulo')
    .describe('Fuso horário IANA para janela recente e horários (padrão: America/Sao_Paulo).'),
  sections: z
    .array(InsightsSectionSchema)
    .min(1)
    .max(5)
    .optional()
    .default(DEFAULT_INSIGHTS_SECTIONS)
    .describe(
      'Seções de insights desejadas (session_fatigue, pool_plan, playstyle_diagnosis, consistency_impact, recent_drivers). Se omitido, retorna todas as 5.',
    ),
  sync: SyncModeSchema.optional()
    .default('auto')
    .describe(
      'auto: atualiza quando stale; cache_only: lê apenas banco/cache sem consumir cota externa.',
    ),
});

const matchHistoryArgsSchema = z.object({
  region: NormalizedRegionSchema,
  name: RiotNameSchema,
  tag: RiotTagSchema,
  timezone: TimezoneSchema.optional().default('America/Sao_Paulo'),
  queue: McpQueueFilterSchema.optional().default('competitive'),
  limit: z
    .number()
    .int('limit deve ser um número inteiro.')
    .min(1, 'limit deve ser entre 1 e 100.')
    .max(100, 'limit deve ser entre 1 e 100.')
    .optional()
    .default(20),
  offset: z
    .number()
    .int('offset deve ser um número inteiro.')
    .min(0, 'offset deve ser entre 0 e 99.')
    .max(99, 'offset deve ser entre 0 e 99.')
    .optional()
    .default(0),
  onlyToday: z.boolean().optional().default(false),
  map: z
    .string()
    .trim()
    .min(1, 'map deve ter entre 1 e 32 caracteres.')
    .max(32, 'map deve ter entre 1 e 32 caracteres.')
    .optional(),
  agent: z
    .string()
    .trim()
    .min(1, 'agent deve ter entre 1 e 32 caracteres.')
    .max(32, 'agent deve ter entre 1 e 32 caracteres.')
    .optional(),
  result: MatchResultFilterSchema.optional(),
  sync: SyncModeSchema.optional().default('auto'),
}).strict();

const matchHistorySchemaForJson = z.object({
  region: RegionSchema.describe('Região da conta Valorant (br, na, eu, ap, kr ou latam).'),
  name: RiotNameSchema.describe('Nome do Riot ID antes de # (3 a 16 caracteres).'),
  tag: RiotTagSchema.describe('Tag do Riot ID após # (3 a 5 caracteres alfanuméricos, como texto).'),
  timezone: TimezoneSchema.optional()
    .default('America/Sao_Paulo')
    .describe('Fuso horário IANA para datas locais e filtro onlyToday (padrão: America/Sao_Paulo).'),
  queue: McpQueueFilterSchema.optional()
    .default('competitive')
    .describe(
      'Fila desejada: competitive (padrão) ou all. A sincronização principal busca apenas partidas competitivas; all exibe outras filas apenas se já estiverem salvas.',
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .default(20)
    .describe('Quantidade de partidas por página (1 a 100; padrão: 20).'),
  offset: z
    .number()
    .int()
    .min(0)
    .max(99)
    .optional()
    .default(0)
    .describe('Deslocamento para paginação sobre as até 100 partidas recentes (padrão: 0).'),
  onlyToday: z
    .boolean()
    .optional()
    .default(false)
    .describe('Quando true, retorna apenas partidas de hoje no timezone informado.'),
  map: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .optional()
    .describe('Filtro opcional por nome do mapa (ex.: Ascent, Bind, Haven).'),
  agent: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .optional()
    .describe('Filtro opcional por nome do agente (ex.: Jett, Omen, Clove).'),
  result: MatchResultFilterSchema.optional().describe(
    'Filtro opcional por resultado: win, loss, draw ou remake.',
  ),
  sync: SyncModeSchema.optional()
    .default('auto')
    .describe('auto: atualiza quando stale; cache_only: lê apenas banco/cache sem consumir cota externa.'),
});

const matchDetailArgsSchema = z
  .object({
    region: NormalizedRegionSchema,
    matchId: MatchIdSchema,
    name: RiotNameSchema.optional(),
    tag: RiotTagSchema.optional(),
    puuid: z
      .string()
      .trim()
      .min(1, 'puuid não pode ser vazio.')
      .max(128, 'puuid deve ter no máximo 128 caracteres.')
      .optional(),
    includeRounds: z.boolean().optional().default(true),
  })
  .strict()
  .superRefine((val, ctx) => {
    const hasName = val.name !== undefined;
    const hasTag = val.tag !== undefined;
    if (hasName !== hasTag) {
      ctx.addIssue({
        code: 'custom',
        path: [hasName ? 'tag' : 'name'],
        message: 'Informe name e tag juntos para identificar o jogador na partida.',
      });
    }
  });

const matchDetailSchemaForJson = z.object({
  region: RegionSchema.describe('Região da partida/conta (br, na, eu, ap, kr ou latam).'),
  matchId: MatchIdSchema.describe(
    'UUID da partida obtido via valorant_match_history, valorant_weekly_report ou valorant_player_analytics.',
  ),
  name: RiotNameSchema.optional().describe(
    'Nome do jogador alvo (opcional; informe junto com tag para separar player, teammates e opponents).',
  ),
  tag: RiotTagSchema.optional().describe(
    'Tag do jogador alvo (opcional; obrigatório quando name for informado).',
  ),
  puuid: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .optional()
    .describe('PUUID do jogador alvo (alternativa opcional a name+tag).'),
  includeRounds: z
    .boolean()
    .optional()
    .default(true)
    .describe(
      'Se true (padrão), inclui a timeline detalhada round a round. Defina false para retorno enxuto apenas com placar e jogadores.',
    ),
});

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

type McpToolDefinition<A extends z.ZodType> = {
  name: string;
  description: string;
  quotaCategory: HenrikQuotaCategory;
  argsSchema: A;
  inputSchemaSource: z.ZodType;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
  run: (args: z.infer<A>, context: McpRequestContext) => Promise<unknown>;
};

function defineTool<A extends z.ZodType>(def: McpToolDefinition<A>) {
  return def;
}

const TOOLS = [
  defineTool({
    name: 'valorant_weekly_report',
    description:
      'Gera o relatório competitivo semanal (em America/Sao_Paulo) de uma conta pública de Valorant: ' +
      'rank e RR atual, RR diário dos últimos 7 dias completos (mais hoje parcial), até 40 partidas competitivas (com matchId) ' +
      'e comparação de métricas dos últimos 7 dias completos contra os 7 anteriores. Aguarda sincronização quando necessário.',
    quotaCategory: 'profile',
    argsSchema: weeklyReportArgsSchema,
    inputSchemaSource: weeklyReportSchemaForJson,
    annotations: READ_ONLY_ANNOTATIONS,
    run: async (args, context) => {
      return getPlayerWeeklyReport({
        region: args.region,
        name: args.name,
        tag: args.tag,
        clientIp: context.clientIp,
        now: context.now,
      });
    },
  }),
  defineTool({
    name: 'valorant_player_overview',
    description:
      'Retorna visão imediata de uma conta pública de Valorant: perfil, elo/RR atual e pico, Resumo de Hoje ' +
      '(RR ganho/perdido/líquido, W/L, streak, combate e deltas vs média), linha do tempo diária de 7 dias, KPIs gerais e evolução de RR. ' +
      'Use sections para selecionar apenas os blocos necessários e sync: "cache_only" em chamadas encadeadas.',
    quotaCategory: 'profile',
    argsSchema: playerOverviewArgsSchema,
    inputSchemaSource: playerOverviewSchemaForJson,
    annotations: READ_ONLY_ANNOTATIONS,
    run: async (args, context) => {
      return getMcpPlayerOverview({
        region: args.region,
        name: args.name,
        tag: args.tag,
        timezone: args.timezone,
        windowSize: args.windowSize,
        sections: args.sections,
        rrHistoryLimit: args.rrHistoryLimit,
        syncMode: args.sync,
        clientIp: context.clientIp,
        now: context.now,
      });
    },
  }),
  defineTool({
    name: 'valorant_player_analytics',
    description:
      'Retorna análises consolidadas de uma conta pública de Valorant: desempenho por agente, desempenho por mapa com melhor agente por mapa, ' +
      'recordes pessoais (com matchId), melhores duos/trios/squads, desempenho por horário/dia da semana e estatísticas por round ' +
      '(KAST%, First Blood/Death, clutches 1vN, plants/defuses e Top 5 armas). Use sections para pedir só os blocos desejados.',
    quotaCategory: 'profile',
    argsSchema: playerAnalyticsArgsSchema,
    inputSchemaSource: playerAnalyticsSchemaForJson,
    annotations: READ_ONLY_ANNOTATIONS,
    run: async (args, context) => {
      return getMcpPlayerAnalytics({
        region: args.region,
        name: args.name,
        tag: args.tag,
        timezone: args.timezone,
        agentsWindowSize: args.agentsWindowSize,
        sections: args.sections,
        syncMode: args.sync,
        clientIp: context.clientIp,
        now: context.now,
      });
    },
  }),
  defineTool({
    name: 'valorant_player_insights',
    description:
      'Retorna insights acionáveis determinísticos de uma conta pública de Valorant: ' +
      'fadiga de sessão e fila no tilt (session_fatigue), plano de pool de mapas e agentes com saldo real de RR (pool_plan), ' +
      'perfil de estilo e diagnóstico do coach calibrado por função (playstyle_diagnosis), ' +
      'consistência de ACS, vitórias vs derrotas e jogos apertados (consistency_impact) e fatores que moveram o RR na semana (recent_drivers). ' +
      'Use sections para pedir apenas os blocos necessários e sync: "cache_only" em chamadas encadeadas.',
    quotaCategory: 'profile',
    argsSchema: playerInsightsArgsSchema,
    inputSchemaSource: playerInsightsSchemaForJson,
    annotations: READ_ONLY_ANNOTATIONS,
    run: async (args, context) => {
      return getMcpPlayerInsights({
        region: args.region,
        name: args.name,
        tag: args.tag,
        timezone: args.timezone,
        sections: args.sections,
        syncMode: args.sync,
        clientIp: context.clientIp,
        now: context.now,
      });
    },
  }),
  defineTool({
    name: 'valorant_match_history',
    description:
      'Lista o histórico de partidas salvas de uma conta pública de Valorant (até 100 partidas), com paginação (limit/offset), ' +
      'filtros por fila, hoje, mapa, agente ou resultado, e matchId explícito para consultar detalhes completos via valorant_match_detail. ' +
      'Nota: a sincronização principal busca apenas partidas competitivas (queue: "all" exibe outras filas somente se já salvas).',
    quotaCategory: 'profile',
    argsSchema: matchHistoryArgsSchema,
    inputSchemaSource: matchHistorySchemaForJson,
    annotations: READ_ONLY_ANNOTATIONS,
    run: async (args, context) => {
      return getMcpMatchHistory({
        region: args.region,
        name: args.name,
        tag: args.tag,
        timezone: args.timezone,
        queue: args.queue,
        limit: args.limit,
        offset: args.offset,
        onlyToday: args.onlyToday,
        map: args.map,
        agent: args.agent,
        result: args.result,
        syncMode: args.sync,
        clientIp: context.clientIp,
        now: context.now,
      });
    },
  }),
  defineTool({
    name: 'valorant_match_detail',
    description:
      'Retorna o detalhe completo de uma partida já sincronizada no ValPulse: placar por time, todos os 10 jogadores ' +
      '(agente, elo, K/D/A, K/D, ACS, HS%, ADR, dano causado/recebido, economia, First Bloods/Deaths, KAST%, clutches, plants/defuses) ' +
      'e timeline round a round (vencedor, tipo de fim, plant/defuse, first blood, abates e clutches). ' +
      'Informe name e tag (ou puuid) para receber a visão separada em player, teammates (indicando quem estava em party) e opponents. ' +
      'Obtenha o matchId antes via valorant_match_history, valorant_weekly_report ou valorant_player_analytics.',
    quotaCategory: 'detail',
    argsSchema: matchDetailArgsSchema,
    inputSchemaSource: matchDetailSchemaForJson,
    annotations: READ_ONLY_ANNOTATIONS,
    run: async (args) => {
      return getMatchDetailForMcp({
        region: args.region,
        matchId: args.matchId,
        name: args.name,
        tag: args.tag,
        puuid: args.puuid,
        includeRounds: args.includeRounds,
      });
    },
  }),
] as const;

type ToolDef = (typeof TOOLS)[number];

export function listMcpTools() {
  return TOOLS.map((tool) => {
    const schema = z.toJSONSchema(tool.inputSchemaSource, {
      io: 'input',
      unrepresentable: 'any',
    }) as Record<string, unknown>;
    delete schema.$schema;
    return {
      name: tool.name,
      description: tool.description,
      inputSchema: schema,
      annotations: tool.annotations,
    };
  });
}

const FIELD_REQUIRED_MESSAGES: Record<string, string> = {
  region: 'Campo obrigatório. Informe a região (br, na, eu, ap, kr ou latam).',
  name: 'Campo obrigatório. Informe o nome do Riot ID (3 a 16 caracteres).',
  tag: 'Campo obrigatório. Informe a tag do Riot ID (3 a 5 caracteres alfanuméricos).',
  matchId: 'Campo obrigatório. Informe o UUID da partida obtido no histórico ou relatório semanal.',
};

function formatExpectedTypeMessage(expected: string | undefined): string {
  switch (expected) {
    case 'string':
      return 'Deve ser um texto válido.';
    case 'number':
      return 'Deve ser um número válido.';
    case 'int':
      return 'Deve ser um número inteiro.';
    case 'boolean':
      return 'Deve ser um valor booleano (true ou false).';
    case 'array':
      return 'Deve ser uma lista válida.';
    default:
      return 'Tipo de valor inválido.';
  }
}

function getValueAtPath(
  root: Record<string, unknown>,
  path: ReadonlyArray<PropertyKey>,
): unknown {
  let current: unknown = root;
  for (const segment of path) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<PropertyKey, unknown>)[segment];
  }
  return current;
}

function formatValidationIssue(
  issue: z.core.$ZodIssue,
  rawArgs: Record<string, unknown>,
): string {
  const path = issue.path.map(String).join('.');
  if (issue.code === 'unrecognized_keys') {
    const keys = (issue as { keys?: string[] }).keys ?? [];
    const label = keys.length === 1 ? 'Parâmetro desconhecido' : 'Parâmetros desconhecidos';
    return `${label}: ${keys.join(', ')}.`;
  }
  if (issue.code === 'invalid_type') {
    const key = typeof issue.path[0] === 'string' ? issue.path[0] : '';
    const value = issue.path.length > 0 ? getValueAtPath(rawArgs, issue.path) : undefined;
    if (value === undefined || value === null) {
      return `${path || '(raiz)'}: ${FIELD_REQUIRED_MESSAGES[key] ?? 'Campo obrigatório.'}`;
    }
    const expected = (issue as { expected?: string }).expected;
    return `${path || '(raiz)'}: ${formatExpectedTypeMessage(expected)}`;
  }
  return `${path || '(raiz)'}: ${issue.message}`;
}

async function callTool(
  tool: ToolDef,
  rawArgs: unknown,
  context: McpRequestContext,
): Promise<{
  content: { type: 'text'; text: string }[];
  structuredContent: unknown;
  isError: boolean;
}> {
  if (
    rawArgs !== undefined &&
    (typeof rawArgs !== 'object' || rawArgs === null || Array.isArray(rawArgs))
  ) {
    return errorResult(
      `Argumentos inválidos para ${tool.name}: informe um objeto JSON com os parâmetros da ferramenta.`,
    );
  }

  const argsObject = (rawArgs ?? {}) as Record<string, unknown>;
  const parsed = tool.argsSchema.safeParse(argsObject);
  if (!parsed.success) {
    return errorResult(
      `Argumentos inválidos para ${tool.name}: ${parsed.error.issues
        .map((i) => formatValidationIssue(i, argsObject))
        .join('; ')}`,
    );
  }

  try {
    const raw = await runWithHenrikQuotaContext(
      { clientIp: context.clientIp, category: tool.quotaCategory },
      () => (tool.run as (a: unknown, c: McpRequestContext) => Promise<unknown>)(parsed.data, context),
    );
    const result = stripSecrets(raw);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      structuredContent: result,
      isError: false,
    };
  } catch (err) {
    logEvent('warn', 'mcp_tool_failed', {
      tool: tool.name,
      code: err instanceof AppError ? err.code : 'UNKNOWN',
      errorName: err instanceof Error ? err.name : 'UnknownError',
    });
    return errorResult(toSafeToolErrorMessage(err));
  }
}

function response(body: unknown): McpDispatchResult {
  return { kind: 'response', status: 200, body };
}

export async function handleMcpJsonRpcRequest(
  payload: unknown,
  context: McpRequestContext = {},
): Promise<McpDispatchResult> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return response(jsonRpcError(null, JSONRPC_ERRORS.invalidRequest, 'Invalid Request'));
  }

  const message = payload as {
    jsonrpc?: unknown;
    id?: unknown;
    method?: unknown;
    params?: unknown;
  };

  if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    const rawId: JsonRpcId =
      typeof message.id === 'string' || typeof message.id === 'number' ? message.id : null;
    return response(jsonRpcError(rawId, JSONRPC_ERRORS.invalidRequest, 'Invalid Request'));
  }

  // Sem `id` é notificação (ex.: notifications/initialized): HTTP 202 sem corpo.
  if (!('id' in message)) {
    return { kind: 'notification' };
  }

  const id: JsonRpcId =
    typeof message.id === 'string' || typeof message.id === 'number' ? message.id : null;

  if (
    message.params !== undefined &&
    (typeof message.params !== 'object' || message.params === null || Array.isArray(message.params))
  ) {
    return response(jsonRpcError(id, JSONRPC_ERRORS.invalidParams, 'Invalid params'));
  }

  const params = (message.params ?? {}) as Record<string, unknown>;

  switch (message.method) {
    case 'initialize':
      return response(
        jsonRpcSuccess(id, {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: MCP_CAPABILITIES,
          serverInfo: MCP_SERVER_INFO,
          instructions: MCP_INSTRUCTIONS,
        }),
      );
    case 'ping':
      return response(jsonRpcSuccess(id, {}));
    case 'tools/list':
      return response(jsonRpcSuccess(id, { tools: listMcpTools() }));
    case 'tools/call': {
      const name = typeof params.name === 'string' ? params.name : '';
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) {
        return response(
          jsonRpcError(id, JSONRPC_ERRORS.invalidParams, 'Unknown tool', {
            name,
          }),
        );
      }
      return response(jsonRpcSuccess(id, await callTool(tool, params.arguments, context)));
    }
    default:
      return response(jsonRpcError(id, JSONRPC_ERRORS.methodNotFound, 'Method not found'));
  }
}
