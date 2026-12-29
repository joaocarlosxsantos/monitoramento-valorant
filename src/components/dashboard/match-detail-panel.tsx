'use client';

import {
  AlertCircle,
  ArrowUpRight,
  Circle,
  Clock,
  Crosshair,
  Flag,
  Flame,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import { Fragment } from 'react';
import { KiboBadge, KiboSkeleton } from '@/components/ui/kibo-primitives';
import type {
  MatchDetail,
  MatchDetailPlayer,
  MatchDetailRound,
  MatchDetailTeam,
  RoundOutcomeType,
} from '@/domain/types';
import { cn, formatDecimal, formatPercent } from '@/lib/format';

export type MatchDetailState =
  | { status: 'loading' }
  | { status: 'loaded'; detail: MatchDetail }
  | { status: 'error'; message: string; retryAfterSec?: number };

const OUTCOME_LABELS: Record<RoundOutcomeType, string> = {
  elimination: 'Eliminação',
  detonated: 'Explosão',
  defused: 'Defuse',
  time: 'Tempo',
  surrendered: 'Rendição',
  unknown: 'Outro',
};

function OutcomeIcon({
  outcome,
  className,
}: {
  outcome: RoundOutcomeType;
  className?: string;
}) {
  switch (outcome) {
    case 'elimination':
      return <Crosshair className={className} aria-hidden="true" />;
    case 'detonated':
      return <Flame className={className} aria-hidden="true" />;
    case 'defused':
      return <ShieldCheck className={className} aria-hidden="true" />;
    case 'time':
      return <Clock className={className} aria-hidden="true" />;
    case 'surrendered':
      return <Flag className={className} aria-hidden="true" />;
    default:
      return <Circle className={className} aria-hidden="true" />;
  }
}

function isProfileOwner(
  player: MatchDetailPlayer,
  ownerPuuid?: string,
  ownerName?: string,
  ownerTag?: string,
): boolean {
  if (ownerPuuid && player.puuid.toLowerCase() === ownerPuuid.toLowerCase()) {
    return true;
  }
  if (
    ownerName &&
    ownerTag &&
    player.name.toLowerCase() === ownerName.toLowerCase() &&
    player.tag.toLowerCase() === ownerTag.toLowerCase()
  ) {
    return true;
  }
  return false;
}

function RoundTimeline({
  rounds,
  ownerTeam,
}: {
  rounds: MatchDetailRound[];
  ownerTeam: 'Red' | 'Blue' | null;
}) {
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[11px] font-bold uppercase tracking-widest text-slate-300">
          Linha do Tempo dos Rounds
        </h3>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <Crosshair className="h-3 w-3 text-slate-300" aria-hidden="true" />
            Eliminação
          </span>
          <span className="inline-flex items-center gap-1">
            <Flame className="h-3 w-3 text-slate-300" aria-hidden="true" />
            Explosão
          </span>
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="h-3 w-3 text-slate-300" aria-hidden="true" />
            Defuse
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3 text-slate-300" aria-hidden="true" />
            Tempo
          </span>
        </div>
      </div>

      {rounds.length === 0 ? (
        <p className="rounded-lg border border-white/[0.06] bg-[#121721]/70 px-3 py-2.5 text-xs text-slate-400">
          Linha do tempo indisponível para esta partida.
        </p>
      ) : (
        <div
          className="flex flex-wrap items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[#121721]/75 p-2.5"
          role="list"
          aria-label="Linha do tempo dos rounds"
        >
          {rounds.map((round) => {
            const isAllyWin =
              ownerTeam !== null && round.winningTeam !== null && round.winningTeam === ownerTeam;
            const isEnemyWin =
              ownerTeam !== null && round.winningTeam !== null && round.winningTeam !== ownerTeam;
            const outcomeLabel = OUTCOME_LABELS[round.outcome];
            const winnerLabel =
              round.winningTeam === null
                ? 'Sem vencedor'
                : ownerTeam !== null
                  ? isAllyWin
                    ? 'Seu time venceu'
                    : 'Time adversário venceu'
                  : round.winningTeam === 'Red'
                    ? 'Time Vermelho venceu'
                    : 'Time Azul venceu';

            const chipStyle =
              ownerTeam !== null
                ? isAllyWin
                  ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                  : isEnemyWin
                    ? 'border-[#FF4655]/35 bg-[#FF4655]/15 text-[#FF7B86]'
                    : 'border-white/10 bg-white/[0.04] text-slate-400'
                : round.winningTeam === 'Red'
                  ? 'border-[#FF4655]/35 bg-[#FF4655]/15 text-[#FF7B86]'
                  : round.winningTeam === 'Blue'
                    ? 'border-cyan-500/35 bg-cyan-500/15 text-cyan-300'
                    : 'border-white/10 bg-white/[0.04] text-slate-400';

            const showHalfDivider = round.roundNumber === 13;
            const showOvertimeDivider = round.roundNumber === 25;

            return (
              <Fragment key={round.roundNumber}>
                {showHalfDivider && (
                  <span
                    className="mx-0.5 flex h-9 items-center border-l border-dashed border-white/20 pl-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500"
                    title="Troca de lados"
                  >
                    2º
                  </span>
                )}
                {showOvertimeDivider && (
                  <span
                    className="mx-0.5 flex h-9 items-center border-l border-dashed border-amber-400/40 pl-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300/80"
                    title="Prorrogação"
                  >
                    OT
                  </span>
                )}
                <div
                  role="listitem"
                  title={`Round ${round.roundNumber}: ${winnerLabel} (${outcomeLabel})`}
                  aria-label={`Round ${round.roundNumber}: ${winnerLabel}, ${outcomeLabel}`}
                  className={cn(
                    'flex h-10 w-8 flex-col items-center justify-center gap-0.5 rounded-md border font-mono text-[10px] tabular-nums',
                    chipStyle,
                  )}
                >
                  <OutcomeIcon outcome={round.outcome} className="h-3.5 w-3.5" />
                  <span className="leading-none opacity-85">{round.roundNumber}</span>
                </div>
              </Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}

function TeamScoreboard({
  team,
  teamInfo,
  players,
  region,
  isOwnerTeam,
  ownerPuuid,
  ownerName,
  ownerTag,
  isDraw,
}: {
  team: 'Red' | 'Blue';
  teamInfo: MatchDetailTeam | undefined;
  players: MatchDetailPlayer[];
  region: string;
  isOwnerTeam: boolean | null;
  ownerPuuid?: string;
  ownerName?: string;
  ownerTag?: string;
  isDraw: boolean;
}) {
  const title =
    isOwnerTeam === true
      ? 'Seu Time'
      : isOwnerTeam === false
        ? 'Time Adversário'
        : team === 'Red'
          ? 'Time Vermelho'
          : 'Time Azul';

  const resultBadge = isDraw ? (
    <KiboBadge variant="amber" className="px-1.5 py-0 text-[10px]">
      Empate
    </KiboBadge>
  ) : teamInfo?.won ? (
    <KiboBadge variant="emerald" className="px-1.5 py-0 text-[10px]">
      Vitória
    </KiboBadge>
  ) : teamInfo ? (
    <KiboBadge variant="crimson" className="px-1.5 py-0 text-[10px]">
      Derrota
    </KiboBadge>
  ) : null;

  return (
    <div className="overflow-hidden rounded-lg border border-white/[0.07] bg-[#121721]/85">
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] bg-[#161C28]/80 px-3.5 py-2">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              'h-2 w-2 rounded-full',
              isOwnerTeam === true
                ? 'bg-emerald-400'
                : isOwnerTeam === false
                  ? 'bg-[#FF4655]'
                  : team === 'Red'
                    ? 'bg-[#FF4655]'
                    : 'bg-cyan-400',
            )}
            aria-hidden="true"
          />
          <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
            {title}
          </span>
          {resultBadge}
        </div>
        {teamInfo && (
          <span className="font-mono text-xs font-bold text-slate-200 tabular-nums">
            {teamInfo.roundsWon} rounds
          </span>
        )}
      </div>

      {/* Mobile compact layout: all columns visible without horizontal scroll */}
      <div className="divide-y divide-white/[0.05] md:hidden">
        {players.map((p) => {
          const owner = isProfileOwner(p, ownerPuuid, ownerName, ownerTag);
          const hasValidRiotId = p.name.length > 0 && p.tag.length > 0;
          const profileHref = hasValidRiotId
            ? `/player/${encodeURIComponent(region)}/${encodeURIComponent(p.name)}/${encodeURIComponent(p.tag)}`
            : null;

          return (
            <div
              key={p.puuid}
              className={cn(
                'space-y-2 px-3 py-2.5 text-xs',
                owner ? 'bg-cyan-500/10' : '',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  {owner ? (
                    <>
                      <span className="truncate font-semibold text-white">
                        {hasValidRiotId ? `${p.name}#${p.tag}` : p.name || 'Jogador'}
                      </span>
                      <KiboBadge variant="cyan" className="shrink-0 px-1.5 py-0 text-[10px]">
                        Você
                      </KiboBadge>
                    </>
                  ) : profileHref ? (
                    <Link
                      href={profileHref}
                      onClick={(e) => e.stopPropagation()}
                      className="group inline-flex min-w-0 items-center gap-1 font-medium text-slate-200 hover:text-white hover:underline"
                    >
                      <span className="truncate">
                        {p.name}
                        <span className="text-slate-400">#{p.tag}</span>
                      </span>
                      <ArrowUpRight
                        className="h-3 w-3 shrink-0 text-slate-500 transition-colors group-hover:text-cyan-300"
                        aria-hidden="true"
                      />
                    </Link>
                  ) : (
                    <span className="truncate text-slate-400">
                      {p.name || 'Jogador desconhecido'}
                    </span>
                  )}
                </div>
                <span className="shrink-0 text-[11px] font-medium text-slate-400">
                  {p.agentName}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1.5 rounded-md bg-[#0B0F17]/70 px-2 py-1.5 font-mono tabular-nums">
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-slate-500">K/D/A</div>
                  <div className="text-[11px] text-slate-200">
                    {p.kills}/{p.deaths}/{p.assists}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-slate-500">ACS</div>
                  <div className="text-[11px] font-semibold text-slate-100">
                    {formatDecimal(p.acs, 0)}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-slate-500">HS%</div>
                  <div className="text-[11px] text-slate-200">{formatPercent(p.hsPct)}</div>
                </div>
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-slate-500">ADR</div>
                  <div className="text-[11px] text-slate-200">{formatDecimal(p.adr, 0)}</div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop scoreboard table */}
      <table className="hidden w-full border-collapse text-left text-xs md:table">
        <thead>
          <tr className="border-b border-white/[0.05] text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <th className="py-2 pr-2 pl-3.5">Jogador</th>
            <th className="px-2 py-2">Agente</th>
            <th className="px-2 py-2 text-right">K / D / A</th>
            <th className="px-2 py-2 text-right">ACS</th>
            <th className="px-2 py-2 text-right">HS%</th>
            <th className="py-2 pr-3.5 pl-2 text-right">ADR</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.04]">
          {players.map((p) => {
            const owner = isProfileOwner(p, ownerPuuid, ownerName, ownerTag);
            const hasValidRiotId = p.name.length > 0 && p.tag.length > 0;
            const profileHref = hasValidRiotId
              ? `/player/${encodeURIComponent(region)}/${encodeURIComponent(p.name)}/${encodeURIComponent(p.tag)}`
              : null;

            return (
              <tr
                key={p.puuid}
                className={cn(
                  'transition-colors',
                  owner
                    ? 'bg-cyan-500/10 hover:bg-cyan-500/15'
                    : 'hover:bg-white/[0.03]',
                )}
              >
                <td className="py-2 pr-2 pl-3.5">
                  <div className="flex items-center gap-1.5">
                    {owner ? (
                      <>
                        <span className="font-semibold text-white">
                          {hasValidRiotId ? `${p.name}#${p.tag}` : p.name || 'Jogador'}
                        </span>
                        <KiboBadge variant="cyan" className="px-1.5 py-0 text-[10px]">
                          Você
                        </KiboBadge>
                      </>
                    ) : profileHref ? (
                      <Link
                        href={profileHref}
                        onClick={(e) => e.stopPropagation()}
                        className="group inline-flex items-center gap-1 font-medium text-slate-200 hover:text-white hover:underline"
                      >
                        <span>
                          {p.name}
                          <span className="text-slate-400">#{p.tag}</span>
                        </span>
                        <ArrowUpRight
                          className="h-3 w-3 shrink-0 text-slate-500 transition-colors group-hover:text-cyan-300"
                          aria-hidden="true"
                        />
                      </Link>
                    ) : (
                      <span className="text-slate-400">
                        {p.name || 'Jogador desconhecido'}
                      </span>
                    )}
                  </div>
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-slate-300">{p.agentName}</td>
                <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-slate-200 tabular-nums">
                  {p.kills} / <span className="text-slate-400">{p.deaths}</span> / {p.assists}
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-right font-mono font-semibold text-slate-100 tabular-nums">
                  {formatDecimal(p.acs, 0)}
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-slate-200 tabular-nums">
                  {formatPercent(p.hsPct)}
                </td>
                <td className="whitespace-nowrap py-2 pr-3.5 pl-2 text-right font-mono text-slate-200 tabular-nums">
                  {formatDecimal(p.adr, 0)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const PANEL_CONTAINER_CLASS =
  'sticky left-0 box-border w-[calc(100vw-2rem-6px)] max-w-full border-t border-white/[0.06] bg-[#0B0F17]/90 px-3.5 py-4 sm:w-[calc(100vw-3rem-6px)] sm:px-5 md:w-full';

export function MatchDetailPanel({
  state,
  ownerPuuid,
  ownerName,
  ownerTag,
  onRetry,
}: {
  state: MatchDetailState;
  ownerPuuid?: string;
  ownerName?: string;
  ownerTag?: string;
  onRetry: () => void;
}) {
  if (state.status === 'loading') {
    return (
      <div className={cn(PANEL_CONTAINER_CLASS, 'space-y-3')}>
        <div className="flex items-center gap-2 text-xs text-slate-400" role="status">
          <span>Carregando detalhes da partida...</span>
        </div>
        <KiboSkeleton className="h-12 w-full" />
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <KiboSkeleton className="h-44 w-full" />
          <KiboSkeleton className="h-44 w-full" />
        </div>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div
        className={cn(
          PANEL_CONTAINER_CLASS,
          'flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between',
        )}
        role="alert"
      >
        <div className="flex min-w-0 items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF7B86]" aria-hidden="true" />
          <div className="min-w-0 space-y-0.5">
            <p className="break-words text-xs font-medium text-slate-200">{state.message}</p>
            {state.retryAfterSec !== undefined && state.retryAfterSec > 0 && (
              <p className="font-mono text-[11px] text-amber-300">
                Tempo estimado de espera: {state.retryAfterSec}s
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRetry();
          }}
          className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.05] px-3.5 py-2 text-xs font-semibold text-slate-100 transition-colors hover:bg-white/[0.1]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Tentar de novo
        </button>
      </div>
    );
  }

  const { detail } = state;

  if (!detail.available || detail.players.length === 0) {
    return (
      <div className={cn(PANEL_CONTAINER_CLASS, 'py-5 text-center')}>
        <p className="text-sm font-semibold text-slate-200">Detalhe indisponível</p>
        <p className="mt-1 text-xs text-slate-400">
          Esta partida é antiga ou não possui dados completos disponíveis na API.
        </p>
      </div>
    );
  }

  const ownerPlayer = detail.players.find((p) =>
    isProfileOwner(p, ownerPuuid, ownerName, ownerTag),
  );
  const ownerTeam = ownerPlayer?.team ?? null;

  const teamOrder: Array<'Red' | 'Blue'> =
    ownerTeam === 'Blue' ? ['Blue', 'Red'] : ['Red', 'Blue'];
  const teamById = new Map(detail.teams.map((t) => [t.team, t]));
  const redTeam = teamById.get('Red');
  const blueTeam = teamById.get('Blue');
  const isDraw =
    Boolean(redTeam && blueTeam) &&
    redTeam!.roundsWon === blueTeam!.roundsWon &&
    !redTeam!.won &&
    !blueTeam!.won;

  return (
    <div className={cn(PANEL_CONTAINER_CLASS, 'space-y-4')}>
      {detail.isIncomplete && (
        <div className="flex items-center gap-2">
          <KiboBadge variant="amber" className="px-2 py-0.5 text-[11px]">
            Dados parciais
          </KiboBadge>
          <span className="text-xs text-slate-400">
            Algumas informações desta partida não vieram completas da API.
          </span>
        </div>
      )}

      <RoundTimeline rounds={detail.rounds} ownerTeam={ownerTeam} />

      <div className="space-y-3">
        {teamOrder.map((teamId) => {
          const teamPlayers = detail.players.filter((p) => p.team === teamId);
          if (teamPlayers.length === 0) return null;
          return (
            <TeamScoreboard
              key={teamId}
              team={teamId}
              teamInfo={teamById.get(teamId)}
              players={teamPlayers}
              region={detail.region}
              isOwnerTeam={ownerTeam !== null ? teamId === ownerTeam : null}
              ownerPuuid={ownerPuuid}
              ownerName={ownerName}
              ownerTag={ownerTag}
              isDraw={isDraw}
            />
          );
        })}
      </div>
    </div>
  );
}
