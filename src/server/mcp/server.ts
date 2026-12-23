import 'server-only';
import { z } from 'zod';
import {
  PlayerPathParamsSchema,
  RegionSchema,
  RiotNameSchema,
  RiotTagSchema,
} from '@/domain/validators';
import { AppError } from '@/lib/errors';
import { logEvent } from '@/lib/logger';
import { getPlayerWeeklyReport } from '@/services/player-dashboard.service';

export const MCP_PROTOCOL_VERSION = '2025-03-26';
export const MCP_SERVER_INFO = { name: 'valpulse-mcp', version: '1.0.0' };
export const MCP_CAPABILITIES = {
  tools: { listChanged: false },
};

const MCP_INSTRUCTIONS =
  'Servidor MCP somente leitura do ValPulse para monitoramento de contas públicas de Valorant. ' +
  'Use valorant_weekly_report para obter rank atual, RR diário dos últimos 7 dias completos (mais hoje parcial) ' +
  'em America/Sao_Paulo, partidas competitivas e comparação dos últimos 7 dias completos contra os 7 anteriores.';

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
      case 'PLAYER_NOT_FOUND':
        return 'Conta não encontrada. Verifique região, nome e tag.';
      case 'VALIDATION_ERROR':
        return err.message;
      case 'RATE_LIMITED':
      case 'SYNC_COOLDOWN':
        return 'Limite temporário de consultas atingido. Tente novamente em instantes.';
      case 'UPSTREAM_UNAVAILABLE':
        return 'API externa temporariamente indisponível. Tente novamente em instantes.';
      default:
        return 'Não foi possível gerar o relatório semanal agora. Tente novamente em instantes.';
    }
  }
  return 'Não foi possível gerar o relatório semanal agora. Tente novamente em instantes.';
}

const weeklyReportSchemaForJson = z.object({
  region: RegionSchema.describe('Região da conta Valorant (br, na, eu, ap, kr ou latam).'),
  name: RiotNameSchema.describe('Nome do Riot ID antes de # (3 a 16 caracteres).'),
  tag: RiotTagSchema.describe('Tag do Riot ID após # (3 a 5 caracteres alfanuméricos).'),
});

type McpToolDefinition<A extends z.ZodType> = {
  name: string;
  description: string;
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
      'rank e RR atual, RR diário dos últimos 7 dias completos (mais hoje parcial), até 40 partidas competitivas ' +
      'e comparação de métricas dos últimos 7 dias completos contra os 7 anteriores. Aguarda sincronização quando necessário.',
    argsSchema: PlayerPathParamsSchema,
    inputSchemaSource: weeklyReportSchemaForJson,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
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
};

function formatValidationIssue(
  issue: z.core.$ZodIssue,
  rawArgs: Record<string, unknown>,
): string {
  const path = issue.path.join('.');
  if (issue.code === 'invalid_type') {
    const key = typeof issue.path[0] === 'string' ? issue.path[0] : '';
    const value = key ? rawArgs[key] : undefined;
    if (value === undefined || value === null) {
      return `${path || '(raiz)'}: ${FIELD_REQUIRED_MESSAGES[key] ?? 'Campo obrigatório.'}`;
    }
    return `${path || '(raiz)'}: Deve ser um texto válido.`;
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
  if (rawArgs !== undefined && (typeof rawArgs !== 'object' || rawArgs === null || Array.isArray(rawArgs))) {
    return errorResult(`Argumentos inválidos para ${tool.name}: informe um objeto JSON com region, name e tag.`);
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
    const result = stripSecrets(await tool.run(parsed.data, context));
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
