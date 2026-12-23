# ValPulse — Monitoramento de Contas Valorant

Aplicação web pública para acompanhar o **Resumo de Hoje** (saldo de RR ganho x perdido hoje no seu fuso horário), elo atual e estatísticas competitivas estilo Tracker.gg para qualquer conta pública de Valorant.

## Recursos do MVP

- **Busca Pública por Riot ID (`Nome#TAG` + Região):** sem cadastro obrigatório, com histórico de contas recentes salvo apenas no `localStorage` do navegador.
- **Hero "Resumo de Hoje":** saldo líquido de RR hoje, RR ganho vs RR perdido com barra proporcional, W/L/D, streak, K/D, ACS, HS% e ADR com corte diário exato em qualquer fuso IANA.
- **Elo Atual & Peak Rank:** progresso de RR (0–100), indicação de risco de rebaixamento (`0 RR`) e suporte a tiers de topo (`Immortal` / `Radiant` sem teto de 100 RR).
- **Gráfico de Evolução de RR/Elo:** gráfico interativo com recorte (`Hoje`, `Últimas 15`, `Todas`) e tooltip detalhado por partida.
- **Estatísticas Tracker.gg:** abas de Histórico Partida a Partida (com filtro `Somente Hoje`), Agentes (ordenável) e Mapas.
- **Melhores Duos, Trios e Squads:** agregação das partidas competitivas jogadas em grupo (até 200 partidas salvas com `party_members` em `match_player_stats`), separando duos, trios e squads (4+) com destaque de amostra pequena.
- **Proteção de Cota & Resiliência:** sync automático apenas na primeira entrada da sessão (F5 não revalida), cache SWR (TTL 4 min), cooldown manual de 60s no servidor (inclusive após falha), coalescing/lock, circuit breaker, fallback para cache em `429`/`5xx` e rate limit por hash SHA-256 do IP.

## Stack

- **Framework:** Next.js App Router + React 19 + TypeScript (`strict`)
- **Estilização & UI:** Tailwind CSS v4, Recharts (estilo EvilCharts), Framer Motion (estilo Motion Primitives), componentes modulares estilo Kibo UI, Lucide Icons
- **Banco de Dados:** Neon Postgres (`@neondatabase/serverless`) + Drizzle ORM
- **Validação & Testes:** Zod + Vitest

## Setup Local

1. **Instale as dependências:**
   ```bash
   npm install
   ```

2. **Configure o arquivo de ambiente:**
   Copie `.env.example` para `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
   - `HENRIK_API_KEY` é obrigatória: sem ela as consultas retornam um erro de configuração. `DATABASE_URL` é opcional localmente.

3. **Como obter a `HENRIK_API_KEY`:**
   - Acesse a documentação oficial da HenrikDev API em `https://docs.henrikdev.xyz` e gere sua chave no Discord (`#get-a-key` ou dashboard).
   - Adicione `HENRIK_API_KEY=<sua_chave>` no `.env.local` (**nunca** use prefixo `NEXT_PUBLIC_` e nunca versione `.env.local`).

4. **Suba o banco Neon Postgres (opcional localmente, recomendado em produção):**
   - Defina `DATABASE_URL=postgresql://...` no `.env.local`.
   - Envie o schema Drizzle para o banco:
     ```bash
     npm run db:push
     ```

5. **Inicie o servidor de desenvolvimento:**
   ```bash
   npm run dev
   ```
   Abra `http://localhost:3000`.

## Scripts Úteis

| Comando | Descrição |
| :--- | :--- |
| `npm run dev` | Servidor de desenvolvimento Next.js |
| `npm test` | Executa a suíte de testes unitários Vitest |
| `npm run typecheck` | Verificação estática TypeScript (`tsc --noEmit`) |
| `npm run build` | Build de produção Next.js |
| `npm run db:generate` | Gera migrations SQL do Drizzle |
| `npm run db:push` | Sincroniza o schema Drizzle no Neon Postgres |

## Servidor MCP (somente leitura)

O ValPulse expõe um endpoint MCP stateless (Streamable HTTP, JSON-RPC 2.0) em `POST /api/mcp` sem autenticação (mesmos dados públicos de `GET /api/player/...`), pensado para automações e briefings diários.

- **Métodos JSON-RPC suportados:** `initialize`, `notifications/*` (`202`), `ping`, `tools/list`, `tools/call`.
- **Métodos HTTP:** apenas `POST` (`GET` e `DELETE` retornam `405`). Corpo limitado a 16 KB, `Cache-Control: no-store` e rate limit por IP (`429` com `Retry-After`), mantendo também o limite de cold miss.
- **Ferramenta disponível (`valorant_weekly_report`):** recebe `{ region, name, tag }` (validados pelos mesmos schemas de Riot ID), aguarda a sincronização respeitando TTL/lock/cooldown/circuit breaker (retornando dados salvos com `stale: true` se o sync falhar) e devolve em `America/Sao_Paulo`: rank/RR atual, `dailyRr` dos últimos 7 dias completos (mais hoje marcado como parcial, com `rrNet: null` quando não há evento de RR), até 40 partidas competitivas e comparação dos últimos 7 dias completos contra os 7 anteriores (sem remakes, exigindo ao menos 3 partidas por janela).

Exemplo de chamada `tools/call`:

```bash
curl -X POST http://localhost:3000/api/mcp \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "valorant_weekly_report",
      "arguments": { "region": "br", "name": "AstraPlayer", "tag": "BR1" }
    }
  }'
```

## Deploy na Vercel

1. Conecte o repositório na Vercel.
2. Adicione **Neon Postgres** via **Vercel Storage Marketplace** (injeta `DATABASE_URL` automaticamente).
3. Configure as variáveis de ambiente server-side em **Project Settings → Environment Variables**:
   - `HENRIK_API_KEY`
   - `RATE_LIMIT_SALT` (string aleatória de 32 bytes hex)
4. Aplique o schema com `npm run db:push` apontando para o banco de produção.
5. Verifique `/api/health` após o deploy.

## Aviso Legal

Este projeto é independente e **não é afiliado, endossado ou patrocinado pela Riot Games**. Valorant e todas as propriedades associadas são marcas registradas da Riot Games, Inc.
