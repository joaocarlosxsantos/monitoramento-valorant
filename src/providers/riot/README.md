# Riot Official Provider (Roadmap v2 — RSO)

Quando o aplicativo for aprovado no Riot Developer Portal para Production Key + Riot Sign-On (RSO), implemente `RiotOfficialProvider` seguindo a interface `ValorantDataProvider` em `src/providers/types.ts`:

- `account-v1` (`/riot/account/v1/accounts/by-riot-id/{gameName}/{tagLine}`)
- `val-match-v1` (`/val/match/v1/matchlists/by-puuid/{puuid}` e `/val/match/v1/matches/{matchId}`)
- `val-ranked-v1` (`/val/ranked/v1/leaderboards/by-act/{actId}`)

Nenhuma regra de domínio (`src/domain/`) ou componente de interface (`src/components/`) precisa ser alterado.
