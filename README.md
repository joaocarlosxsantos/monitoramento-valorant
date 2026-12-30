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

O ValPulse expõe um endpoint MCP stateless (Streamable HTTP, JSON-RPC 2.0) em `POST /api/mcp` sem autenticação (mesmos dados públicos dos endpoints `GET`), pensado para assistentes de IA, automações e briefings diários.

- **Métodos JSON-RPC suportados:** `initialize`, `notifications/*` (`202`), `ping`, `tools/list`, `tools/call`.
- **Métodos HTTP:** apenas `POST` (`GET` e `DELETE` retornam `405`). Corpo limitado a 16 KB, `Cache-Control: no-store` e rate limit por IP (`30 req/min`, `429` com `Retry-After`), mantendo também o limite de cold miss e a reserva de cota HenrikDev por categoria (`profile` vs `detail`).
- **Ferramentas disponíveis (6 tools `valorant_*`, todas `readOnlyHint: true`):**
  1. **`valorant_weekly_report`** (`profile`): relatório competitivo semanal em `America/Sao_Paulo` — rank/RR atual, `dailyRr` dos últimos 7 dias completos (mais hoje parcial, `rrNet: null` quando sem eventos), até 40 partidas competitivas (com `matchId`), comparativo 7d vs 7d anteriores e `drivers` explicativos da semana.
  2. **`valorant_player_overview`** (`profile`): estado atual da conta — perfil, elo/RR atual e pico, Resumo de Hoje (com `deltasVsOverview`), linha do tempo diária 7d, Overview KPIs (`windowSize` 5–100) e série `rr_history` opt-in (`sections`, `sync: "auto" | "cache_only"`).
  3. **`valorant_player_analytics`** (`profile`): análises consolidadas — desempenho por agente, desempenho por mapa já acoplado a `bestAgent` / `bestAgentSmallSample`, recordes pessoais (com `matchId`), melhores duos/trios/squads (`party_stats`), desempenho por horário/dia da semana (`time_performance`) e estatísticas por round + Top 5 armas (`round_stats`).
  4. **`valorant_player_insights`** (`profile`): insights acionáveis determinísticos — fadiga de sessão e fila no tilt (`session_fatigue`), plano de pool de mapas e agentes com RR real (`pool_plan`), diagnóstico de estilo por função (`playstyle_diagnosis`), consistência P20/P50/P80 + vitórias vs derrotas + jogos apertados (`consistency_impact`) e fatores que moveram o RR na semana (`recent_drivers`). Suporta filtro `sections` e `sync: "auto" | "cache_only"`.
  5. **`valorant_match_history`** (`profile`): histórico paginado (`limit` 1–100, `offset` 0–99) e filtrável (`queue`, `onlyToday`, `map`, `agent`, `result`), retornando `matchId` explícito para encadear com `valorant_match_detail`.
  6. **`valorant_match_detail`** (`detail`, teto `16/min` global e `10/min` por IP): detalhe completo de uma partida já sincronizada no banco (anti-proxy: `matchId` fora do DB retorna erro sem chamar a API externa) — placar, 10 jogadores separados em `player`, `teammates` (com `inSameParty`) e `opponents` ao informar `name`+`tag` (ou `puuid`), elo, K/D, dano, economia, FB/FD, KAST%, clutches, plants/defuses e timeline round a round (`includeRounds`). Nenhum `puuid` ou `partyId` cru vaza na resposta.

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
