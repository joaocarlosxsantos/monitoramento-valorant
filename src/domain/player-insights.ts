import { AGENT_ROLE_LABELS_PT_BR, getAgentRole } from './agent-roles';
import { selectValidCompetitiveMatches } from './map-agent-records';
import { computeCombatMetrics, computeSingleMatchMetrics } from './metrics';
import { buildRoundStatsSummary } from './round-stats';
import {
  DEFAULT_TIMEZONE,
  getTodayLocalDate,
  isValidTimezone,
  shiftLocalDateKey,
  toLocalDateKey,
  toLocalHour,
} from './timezone';
import type {
  AcsConsistencyLabel,
  ConsistencyImpactInsight,
  MatchPlayerRecord,
  MmrEvent,
  PlayerInsightsSummary,
  PlaystyleDiagnosisInsight,
  PlaystyleFocusItem,
  PlaystyleStrengthItem,
  PoolConcentrationVerdict,
  PoolGroupRecommendations,
  PoolItemClassification,
  PoolPlanInsight,
  PoolRecommendationItem,
  PrimaryPlaystyleRole,
  RecentDriverCategory,
  RecentDriverItem,
  RecentDriversSummary,
  SessionBucketRange,
  SessionFatigueBucket,
  SessionFatigueInsight,
} from './types';

const MINUTE_MS = 60 * 1000;
const SESSION_REST_GAP_MAX_MS = 45 * MINUTE_MS;
const SESSION_START_GAP_FALLBACK_MAX_MS = 90 * MINUTE_MS;
const ACTIVE_SESSION_RECENCY_MS = 90 * MINUTE_MS;
const TILT_QUEUE_REST_MAX_MS = 20 * MINUTE_MS;
const TILT_QUEUE_START_FALLBACK_MAX_MS = 55 * MINUTE_MS;

const SESSION_MIN_MATCHES = 15;
const SESSION_MIN_SESSIONS = 4;
const SESSION_MIN_COMPARISON_BUCKET_MATCHES = 20;
const SESSION_MIN_RR_EXCESS_MATCHES = 3;

const POOL_MIN_DECIDED_MATCHES = 3;
const POOL_CONCENTRATION_MIN_MATCHES = 5;
const POOL_SMALL_SAMPLE_THRESHOLD = 5;
const POOL_MAX_ITEMS_PER_GROUP = 2;

const PLAYSTYLE_MIN_MATCHES = 10;
const PLAYSTYLE_MIN_ROUND_STATS_MATCHES = 8;

const CONSISTENCY_MIN_MATCHES = 10;
const WIN_LOSS_MIN_PER_SIDE = 4;
const CLOSE_MATCH_ROUND_DIFF = 3;
const CLOSE_MATCH_SMALL_SAMPLE = 4;

const RECENT_DRIVERS_MIN_MATCHES = 3;
const RECENT_DRIVERS_WINDOW_DAYS = 7;

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatSignedRr(rr: number): string {
  return rr >= 0 ? `+${rr}` : `${rr}`;
}

function buildRrMap(mmrEvents?: MmrEvent[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const ev of mmrEvents ?? []) {
    if (!map.has(ev.matchId)) {
      map.set(ev.matchId, ev.rrDelta);
    }
  }
  return map;
}

function sumRrForMatches(
  matches: MatchPlayerRecord[],
  rrByMatchId: Map<string, number>,
): { rrNet: number | null; rrKnownMatchesCount: number } {
  let sum = 0;
  let known = 0;
  for (const m of matches) {
    const delta = rrByMatchId.get(m.matchId);
    if (delta !== undefined) {
      sum += delta;
      known += 1;
    }
  }
  return {
    rrNet: known > 0 ? sum : null,
    rrKnownMatchesCount: known,
  };
}

function sortChronologicalAsc(matches: MatchPlayerRecord[]): MatchPlayerRecord[] {
  return [...matches].sort((a, b) => {
    const diff = new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime();
    if (diff !== 0) return diff;
    return a.matchId.localeCompare(b.matchId);
  });
}

interface SessionTaggedMatch {
  match: MatchPlayerRecord;
  sessionId: number;
  sessionIndex: number; // 1-based position within session
  afterLossQuick: boolean;
}

function groupIntoSessions(chronological: MatchPlayerRecord[]): {
  tagged: SessionTaggedMatch[];
  sessions: MatchPlayerRecord[][];
} {
  const tagged: SessionTaggedMatch[] = [];
  const sessions: MatchPlayerRecord[][] = [];

  let currentSession: MatchPlayerRecord[] = [];
  let sessionId = 0;

  for (let i = 0; i < chronological.length; i++) {
    const curr = chronological[i]!;
    const currStartMs = new Date(curr.startedAt).getTime();

    if (i === 0) {
      currentSession = [curr];
      sessions.push(currentSession);
      tagged.push({ match: curr, sessionId, sessionIndex: 1, afterLossQuick: false });
      continue;
    }

    const prev = chronological[i - 1]!;
    const prevStartMs = new Date(prev.startedAt).getTime();
    const hasDuration = prev.durationMs > 0;
    const restGapMs = hasDuration
      ? Math.max(0, currStartMs - (prevStartMs + prev.durationMs))
      : null;
    const startGapMs = Math.max(0, currStartMs - prevStartMs);

    const sameSession =
      restGapMs !== null
        ? restGapMs <= SESSION_REST_GAP_MAX_MS
        : startGapMs <= SESSION_START_GAP_FALLBACK_MAX_MS;

    if (sameSession) {
      currentSession.push(curr);
    } else {
      sessionId += 1;
      currentSession = [curr];
      sessions.push(currentSession);
    }

    const prevWasLoss = !prev.won && !prev.isDraw;
    const afterLossQuick =
      prevWasLoss &&
      (restGapMs !== null
        ? restGapMs < TILT_QUEUE_REST_MAX_MS
        : startGapMs < TILT_QUEUE_START_FALLBACK_MAX_MS);

    tagged.push({
      match: curr,
      sessionId,
      sessionIndex: currentSession.length,
      afterLossQuick,
    });
  }

  return { tagged, sessions };
}

function getSessionBucketRange(sessionIndex: number): SessionBucketRange {
  if (sessionIndex <= 2) return '1-2';
  if (sessionIndex <= 4) return '3-4';
  return '5+';
}

function computeBucketRoundRates(matches: MatchPlayerRecord[]): {
  kastPct: number | null;
  fdRatePct: number | null;
} {
  let totalRounds = 0;
  let kastRounds = 0;
  let firstDeaths = 0;
  for (const m of matches) {
    if (!m.roundStats || m.roundStats.roundsCount <= 0) continue;
    totalRounds += m.roundStats.roundsCount;
    kastRounds += m.roundStats.kastRounds;
    firstDeaths += m.roundStats.firstDeaths;
  }
  if (totalRounds === 0) return { kastPct: null, fdRatePct: null };
  return {
    kastPct: roundTo((kastRounds / totalRounds) * 100, 1),
    fdRatePct: roundTo((firstDeaths / totalRounds) * 100, 1),
  };
}

export function computeSessionFatigueInsight(input: {
  matches: MatchPlayerRecord[];
  mmrEvents?: MmrEvent[];
  now?: Date;
}): SessionFatigueInsight {
  const now = input.now ?? new Date();
  const rrByMatchId = buildRrMap(input.mmrEvents);
  const valid = selectValidCompetitiveMatches(input.matches, input.mmrEvents);
  const chronological = sortChronologicalAsc(valid);
  const { tagged, sessions } = groupIntoSessions(chronological);

  const rrCoverageCount = valid.filter((m) => rrByMatchId.has(m.matchId)).length;

  // Current active session (last match finished < 90 min before `now`)
  let currentSessionMatchesCount = 0;
  const lastSession = sessions[sessions.length - 1];
  if (lastSession && lastSession.length > 0) {
    const lastMatch = lastSession[lastSession.length - 1]!;
    const lastStartMs = new Date(lastMatch.startedAt).getTime();
    const lastEndMs = lastMatch.durationMs > 0 ? lastStartMs + lastMatch.durationMs : lastStartMs;
    const elapsedMs = now.getTime() - lastEndMs;
    if (elapsedMs >= -15 * MINUTE_MS && elapsedMs < ACTIVE_SESSION_RECENCY_MS) {
      currentSessionMatchesCount = lastSession.length;
    }
  }

  const bucketMatchesMap = new Map<SessionBucketRange, MatchPlayerRecord[]>([
    ['1-2', []],
    ['3-4', []],
    ['5+', []],
  ]);
  for (const item of tagged) {
    bucketMatchesMap.get(getSessionBucketRange(item.sessionIndex))?.push(item.match);
  }

  const ranges: SessionBucketRange[] = ['1-2', '3-4', '5+'];
  const buckets: SessionFatigueBucket[] = ranges.map((range) => {
    const list = bucketMatchesMap.get(range) ?? [];
    const combat = computeCombatMetrics(list);
    const rr = sumRrForMatches(list, rrByMatchId);
    return {
      range,
      matchesCount: combat.matchesCount,
      winRate: combat.winRate,
      kd: combat.kd,
      acs: combat.acs,
      rrNet: rr.rrNet,
      rrKnownMatchesCount: rr.rrKnownMatchesCount,
      isSmallSample: combat.matchesCount > 0 && combat.matchesCount < 5,
    };
  });

  // Tilt queue (< 20 min after a loss)
  const afterLossQuickMatches = tagged.filter((t) => t.afterLossQuick).map((t) => t.match);
  const baselineMatches = tagged.filter((t) => !t.afterLossQuick).map((t) => t.match);
  const tiltCombat = computeCombatMetrics(afterLossQuickMatches);
  const baselineCombat = computeCombatMetrics(
    baselineMatches.length > 0 ? baselineMatches : valid,
  );
  const tiltRr = sumRrForMatches(afterLossQuickMatches, rrByMatchId);

  const tiltQueue = {
    afterLossQuickCount: afterLossQuickMatches.length,
    winRateAfterLossQuick: tiltCombat.winRate,
    rrNetAfterLossQuick: tiltRr.rrNet,
    rrKnownAfterLossQuickCount: tiltRr.rrKnownMatchesCount,
    baselineWinRate: baselineCombat.winRate,
  };

  let recommendedMaxMatchesPerSession: number | null = null;
  let estimatedRrSavedIfStopped: number | null = null;
  let verdict: string | null = null;

  const b12 = buckets[0]!;
  const b34 = buckets[1]!;
  const b5p = buckets[2]!;

  const hasMinBaseSample =
    valid.length >= SESSION_MIN_MATCHES && sessions.length >= SESSION_MIN_SESSIONS;

  const canCompare34 =
    b12.matchesCount >= SESSION_MIN_COMPARISON_BUCKET_MATCHES &&
    b34.matchesCount >= SESSION_MIN_COMPARISON_BUCKET_MATCHES;
  const canCompare5p =
    b12.matchesCount >= SESSION_MIN_COMPARISON_BUCKET_MATCHES &&
    b5p.matchesCount >= SESSION_MIN_COMPARISON_BUCKET_MATCHES;

  if (hasMinBaseSample && !canCompare34 && !canCompare5p) {
    verdict = `Amostra insuficiente por faixa de sessão para sugerir um teto confiável (mínimo de ${SESSION_MIN_COMPARISON_BUCKET_MATCHES} partidas por faixa comparada).`;
  } else if (hasMinBaseSample && (canCompare34 || canCompare5p)) {
    const rr12Rates = computeBucketRoundRates(bucketMatchesMap.get('1-2') ?? []);
    const rr34Rates = computeBucketRoundRates(bucketMatchesMap.get('3-4') ?? []);
    const rr5pRates = computeBucketRoundRates(bucketMatchesMap.get('5+') ?? []);

    const countIndividualDrops = (
      later: SessionFatigueBucket,
      laterRates: { kastPct: number | null; fdRatePct: number | null },
    ): number => {
      let drops = 0;
      if (b12.acs !== null && later.acs !== null && b12.acs - later.acs >= 12) drops += 1;
      if (b12.kd !== null && later.kd !== null && b12.kd - later.kd >= 0.12) drops += 1;
      if (
        rr12Rates.kastPct !== null &&
        laterRates.kastPct !== null &&
        rr12Rates.kastPct - laterRates.kastPct >= 3
      ) {
        drops += 1;
      }
      if (
        rr12Rates.fdRatePct !== null &&
        laterRates.fdRatePct !== null &&
        laterRates.fdRatePct - rr12Rates.fdRatePct >= 2.5
      ) {
        drops += 1;
      }
      return drops;
    };

    const wrDrop34 =
      canCompare34 && b12.winRate !== null && b34.winRate !== null
        ? roundTo(b12.winRate - b34.winRate, 1)
        : null;
    const wrDrop5p =
      canCompare5p && b12.winRate !== null && b5p.winRate !== null
        ? roundTo(b12.winRate - b5p.winRate, 1)
        : null;

    const drops34 = canCompare34 ? countIndividualDrops(b34, rr34Rates) : 0;
    const drops5p = canCompare5p ? countIndividualDrops(b5p, rr5pRates) : 0;
    const perfDrop34 = drops34 >= 2;
    const perfDrop5p = drops5p >= 2;

    if (wrDrop34 !== null && wrDrop34 >= 10 && perfDrop34) {
      recommendedMaxMatchesPerSession = 2;
      verdict = `Tendência de queda a partir da 3ª partida seguida (WR de ${b12.winRate}% para ${b34.winRate}% com queda individual consistente). Fazer pausa após 2 jogos tende a preservar rendimento.`;
    } else if (wrDrop5p !== null && wrDrop5p >= 10 && perfDrop5p) {
      recommendedMaxMatchesPerSession = wrDrop34 !== null && wrDrop34 >= 5 ? 3 : 4;
      verdict = `Tendência de queda em maratonas de 5+ partidas seguidas (WR de ${b12.winRate}% para ${b5p.winRate}% com queda de impacto). Teto sugerido: até ${recommendedMaxMatchesPerSession} jogos por sessão.`;
    } else if (
      (wrDrop34 !== null && wrDrop34 >= 10 && !perfDrop34) ||
      (wrDrop5p !== null && wrDrop5p >= 10 && !perfDrop5p)
    ) {
      verdict =
        'Seu WR cai em sessões mais longas, mas seu desempenho individual (ACS/K/D) permanece estável — pode refletir apenas continuar jogando após derrotas, não fadiga mecânica.';
    } else if (perfDrop34 || perfDrop5p) {
      verdict =
        'Seu WR se manteve em sessões mais longas, mas há sinal de queda individual (ACS/K/D/KAST) — vale fazer pausas curtas entre jogos.';
    } else {
      verdict =
        'Seu rendimento permanece estável ao longo das sessões — sem sinal claro de queda por fadiga.';
    }

    if (recommendedMaxMatchesPerSession !== null) {
      const cap = recommendedMaxMatchesPerSession;
      const excessMatches = tagged.filter((t) => t.sessionIndex > cap).map((t) => t.match);
      const excessRr = sumRrForMatches(excessMatches, rrByMatchId);
      if (
        excessRr.rrKnownMatchesCount >= SESSION_MIN_RR_EXCESS_MATCHES &&
        excessRr.rrNet !== null &&
        excessRr.rrNet < 0
      ) {
        estimatedRrSavedIfStopped = Math.abs(excessRr.rrNet);
        if (verdict && excessRr.rrKnownMatchesCount < excessMatches.length) {
          verdict += ` (RR conhecido em ${excessRr.rrKnownMatchesCount} de ${excessMatches.length} jogos excedentes.)`;
        }
      }
    }
  }

  return {
    analyzedMatchesCount: valid.length,
    sessionsCount: sessions.length,
    rrCoverageCount,
    currentSessionMatchesCount,
    buckets,
    tiltQueue,
    recommendedMaxMatchesPerSession,
    estimatedRrSavedIfStopped,
    verdict,
  };
}

function findBestPair(
  groupMatches: MatchPlayerRecord[],
  pairExtractor: (m: MatchPlayerRecord) => string,
): string | null {
  const byPair = new Map<string, MatchPlayerRecord[]>();
  for (const m of groupMatches) {
    const key = pairExtractor(m);
    const list = byPair.get(key);
    if (list) list.push(m);
    else byPair.set(key, [m]);
  }
  let best: { name: string; winRate: number; acs: number; count: number } | null = null;
  for (const [name, list] of byPair.entries()) {
    if (list.length < 2) continue;
    const combat = computeCombatMetrics(list);
    if (combat.winRate === null) continue;
    const acs = combat.acs ?? -1;
    if (
      !best ||
      combat.winRate > best.winRate ||
      (combat.winRate === best.winRate && acs > best.acs) ||
      (combat.winRate === best.winRate && acs === best.acs && list.length > best.count)
    ) {
      best = { name, winRate: combat.winRate, acs, count: list.length };
    }
  }
  return best?.name ?? null;
}

function classifyPoolEntities(input: {
  valid: MatchPlayerRecord[];
  rrByMatchId: Map<string, number>;
  entityType: 'map' | 'agent';
  overallAcs: number | null;
}): PoolGroupRecommendations {
  const { valid, rrByMatchId, entityType, overallAcs } = input;
  const grouped = new Map<string, MatchPlayerRecord[]>();

  for (const m of valid) {
    const key = entityType === 'map' ? m.mapName : m.agentName;
    const list = grouped.get(key);
    if (list) list.push(m);
    else grouped.set(key, [m]);
  }

  const pillars: PoolRecommendationItem[] = [];
  const needsAdjustment: PoolRecommendationItem[] = [];
  const rrDrains: PoolRecommendationItem[] = [];

  for (const [name, list] of grouped.entries()) {
    const combat = computeCombatMetrics(list);
    const decided = combat.wins + combat.losses;
    if (decided < POOL_MIN_DECIDED_MATCHES || combat.winRate === null) continue;

    const rr = sumRrForMatches(list, rrByMatchId);
    const isSmallSample = list.length < POOL_SMALL_SAMPLE_THRESHOLD;
    const samplePrefix = isSmallSample ? 'Sinal inicial: ' : '';
    const bestPair = findBestPair(list, (m) =>
      entityType === 'map' ? m.agentName : m.mapName,
    );

    const hasHighIndividualImpact =
      (combat.acs !== null && overallAcs !== null && combat.acs >= overallAcs + 8) ||
      (combat.kd !== null && combat.kd >= 1.05);

    const isPillar =
      (combat.winRate >= 55 && (rr.rrNet === null || rr.rrNet >= 0)) ||
      (rr.rrNet !== null && rr.rrNet >= 20 && combat.winRate >= 50);

    const isNeedsAdjustment = !isPillar && combat.winRate < 48 && hasHighIndividualImpact;

    const isDrain =
      !isPillar &&
      !isNeedsAdjustment &&
      (rr.rrNet === null || rr.rrNet < 0) &&
      ((rr.rrNet !== null && rr.rrNet <= -15 && combat.winRate < 50) || combat.winRate <= 42);

    let classification: PoolItemClassification | null = null;
    let reasonPtBr = '';
    const partialRrNote =
      rr.rrNet !== null && rr.rrKnownMatchesCount < combat.matchesCount
        ? ` (RR conhecido em ${rr.rrKnownMatchesCount} de ${combat.matchesCount})`
        : '';
    const rrLabel =
      rr.rrNet !== null ? `${formatSignedRr(rr.rrNet)} RR${partialRrNote}` : `${combat.winRate}% WR`;

    if (isPillar) {
      classification = 'pillar';
      const pairNote = bestPair
        ? entityType === 'map'
          ? ` Melhor combo com ${bestPair}.`
          : ` Destaque no mapa ${bestPair}.`
        : '';
      reasonPtBr = `${samplePrefix}Ponto forte com ${rrLabel} (${combat.wins}V-${combat.losses}D).${pairNote}`;
    } else if (isNeedsAdjustment) {
      classification = 'needs_adjustment';
      reasonPtBr = `${samplePrefix}Bom impacto individual (ACS ${combat.acs ?? '-'}, K/D ${combat.kd ?? '-'}), mas WR de ${combat.winRate}% — foco em fechar rounds coletivos.`;
    } else if (isDrain) {
      classification = 'rr_drain';
      if (entityType === 'map') {
        // Never tell the player to "avoid playing the map" (Valorant competitive has no map pick).
        reasonPtBr =
          rr.rrNet !== null
            ? `${samplePrefix}Maior perda de saldo (${rrLabel}, ${combat.wins}V-${combat.losses}D) — revise agente ou posicionamento neste mapa.`
            : `${samplePrefix}WR baixo (${combat.winRate}%, ${combat.wins}V-${combat.losses}D) — revise agente ou posicionamento neste mapa.`;
      } else {
        reasonPtBr =
          rr.rrNet !== null
            ? `${samplePrefix}Desempenho negativo (${rrLabel}, ${combat.wins}V-${combat.losses}D) — evite ou reduza este agente na fila competitiva.`
            : `${samplePrefix}WR baixo (${combat.winRate}%, ${combat.wins}V-${combat.losses}D) — evite ou reduza este agente na fila competitiva.`;
      }
    }

    if (!classification) continue;

    const item: PoolRecommendationItem = {
      name,
      bestPair,
      matchesCount: combat.matchesCount,
      wins: combat.wins,
      losses: combat.losses,
      draws: combat.draws,
      winRate: combat.winRate,
      acs: combat.acs,
      kd: combat.kd,
      rrNet: rr.rrNet,
      rrKnownMatchesCount: rr.rrKnownMatchesCount,
      classification,
      reasonPtBr,
      isSmallSample,
    };

    if (classification === 'pillar') pillars.push(item);
    else if (classification === 'needs_adjustment') needsAdjustment.push(item);
    else rrDrains.push(item);
  }

  pillars.sort((a, b) => {
    const aHasRr = a.rrNet !== null;
    const bHasRr = b.rrNet !== null;
    if (aHasRr !== bHasRr) return aHasRr ? -1 : 1;
    if (aHasRr && bHasRr && b.rrNet! !== a.rrNet!) return b.rrNet! - a.rrNet!;
    const wrDiff = (b.winRate ?? -1) - (a.winRate ?? -1);
    if (wrDiff !== 0) return wrDiff;
    if (b.matchesCount !== a.matchesCount) return b.matchesCount - a.matchesCount;
    return a.name.localeCompare(b.name, 'pt-BR');
  });

  needsAdjustment.sort((a, b) => {
    const acsDiff = (b.acs ?? -1) - (a.acs ?? -1);
    if (acsDiff !== 0) return acsDiff;
    if (b.matchesCount !== a.matchesCount) return b.matchesCount - a.matchesCount;
    return a.name.localeCompare(b.name, 'pt-BR');
  });

  rrDrains.sort((a, b) => {
    const aHasRr = a.rrNet !== null;
    const bHasRr = b.rrNet !== null;
    if (aHasRr !== bHasRr) return aHasRr ? -1 : 1;
    if (aHasRr && bHasRr && a.rrNet! !== b.rrNet!) return a.rrNet! - b.rrNet!;
    const wrDiff = (a.winRate ?? 101) - (b.winRate ?? 101);
    if (wrDiff !== 0) return wrDiff;
    if (b.matchesCount !== a.matchesCount) return b.matchesCount - a.matchesCount;
    return a.name.localeCompare(b.name, 'pt-BR');
  });

  return {
    pillars: pillars.slice(0, POOL_MAX_ITEMS_PER_GROUP),
    needsAdjustment: needsAdjustment.slice(0, POOL_MAX_ITEMS_PER_GROUP),
    rrDrains: rrDrains.slice(0, POOL_MAX_ITEMS_PER_GROUP),
  };
}

export function computePoolPlanInsight(input: {
  matches: MatchPlayerRecord[];
  mmrEvents?: MmrEvent[];
}): PoolPlanInsight {
  const rrByMatchId = buildRrMap(input.mmrEvents);
  const valid = selectValidCompetitiveMatches(input.matches, input.mmrEvents);
  const newestFirst = [...valid].sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
  );
  const rrCoverageCount = valid.filter((m) => rrByMatchId.has(m.matchId)).length;

  const last20 = newestFirst.slice(0, 20);
  const agentCounts = new Map<string, number>();
  for (const m of last20) {
    agentCounts.set(m.agentName, (agentCounts.get(m.agentName) ?? 0) + 1);
  }
  const sortedCounts = Array.from(agentCounts.values()).sort((a, b) => b - a);
  const uniqueAgentsLast20 = agentCounts.size;
  const top2Count = (sortedCounts[0] ?? 0) + (sortedCounts[1] ?? 0);
  const top2AgentsSharePct =
    last20.length > 0 ? roundTo((top2Count / last20.length) * 100, 1) : null;

  let verdict: PoolConcentrationVerdict | null = null;
  if (last20.length >= POOL_CONCENTRATION_MIN_MATCHES) {
    if (
      uniqueAgentsLast20 <= 3 ||
      (top2AgentsSharePct !== null && top2AgentsSharePct >= 75)
    ) {
      verdict = 'focado';
    } else if (
      uniqueAgentsLast20 >= 6 ||
      (top2AgentsSharePct !== null && top2AgentsSharePct < 50)
    ) {
      verdict = 'disperso';
    } else {
      verdict = 'equilibrado';
    }
  }

  const overallCombat = computeCombatMetrics(valid);

  return {
    analyzedMatchesCount: valid.length,
    rrCoverageCount,
    poolConcentration: {
      uniqueAgentsLast20,
      top2AgentsSharePct,
      verdict,
    },
    maps: classifyPoolEntities({
      valid,
      rrByMatchId,
      entityType: 'map',
      overallAcs: overallCombat.acs,
    }),
    agents: classifyPoolEntities({
      valid,
      rrByMatchId,
      entityType: 'agent',
      overallAcs: overallCombat.acs,
    }),
  };
}

function computeAcsStats(matches: MatchPlayerRecord[]): {
  values: number[];
  mean: number | null;
  stdDev: number | null;
} {
  const values: number[] = [];
  for (const m of matches) {
    const single = computeSingleMatchMetrics(m);
    if (single.acs !== null) values.push(single.acs);
  }
  if (values.length === 0) return { values, mean: null, stdDev: null };
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return {
    values,
    mean: roundTo(mean, 1),
    stdDev: roundTo(Math.sqrt(variance), 1),
  };
}

function percentile(sortedAsc: number[], p: number): number | null {
  if (sortedAsc.length === 0) return null;
  if (sortedAsc.length === 1) return roundTo(sortedAsc[0]!, 1);
  const idx = (p / 100) * (sortedAsc.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return roundTo(sortedAsc[lo]!, 1);
  const weight = idx - lo;
  return roundTo(sortedAsc[lo]! * (1 - weight) + sortedAsc[hi]! * weight, 1);
}

export function computePlaystyleDiagnosisInsight(input: {
  matches: MatchPlayerRecord[];
  mmrEvents?: MmrEvent[];
}): PlaystyleDiagnosisInsight {
  const valid = selectValidCompetitiveMatches(input.matches, input.mmrEvents);
  const roundSummary = buildRoundStatsSummary(valid, input.mmrEvents);

  // Primary role detection via static agent-roles map
  const roleCounts = new Map<Exclude<PrimaryPlaystyleRole, 'flex'>, number>([
    ['duelist', 0],
    ['initiator', 0],
    ['controller', 0],
    ['sentinel', 0],
  ]);

  for (const m of valid) {
    const role = getAgentRole(m.agentName);
    if (role !== 'unknown') {
      roleCounts.set(role, (roleCounts.get(role) ?? 0) + 1);
    }
  }

  let topRole: Exclude<PrimaryPlaystyleRole, 'flex'> | null = null;
  let topCount = 0;
  for (const [role, count] of roleCounts.entries()) {
    if (count > topCount) {
      topRole = role;
      topCount = count;
    }
  }

  const roleSharePct = valid.length > 0 ? roundTo((topCount / valid.length) * 100, 1) : 0;
  const primaryRole: PrimaryPlaystyleRole =
    topRole !== null && roleSharePct >= 45 ? topRole : 'flex';

  if (valid.length < PLAYSTYLE_MIN_MATCHES) {
    return {
      analyzedMatchesCount: valid.length,
      roundStatsMatchesCount: roundSummary.analyzedMatchesCount,
      primaryRole,
      roleSharePct,
      pillars: {
        opening: null,
        combatImpact: null,
        kastDiscipline: null,
        clutchClosing: null,
        consistency: null,
      },
      strengths: [],
      focusAreas: [],
    };
  }

  const combat = computeCombatMetrics(valid);
  const acsStats = computeAcsStats(valid);

  // Pillar: combatImpact (0..100)
  const adrScore =
    combat.adr !== null ? clamp(((combat.adr - 85) / 95) * 100, 0, 100) : 50;
  const kdScore = combat.kd !== null ? clamp(((combat.kd - 0.55) / 0.95) * 100, 0, 100) : 50;
  const ddScore =
    combat.damageDeltaPerRound !== null
      ? clamp(((combat.damageDeltaPerRound + 35) / 70) * 100, 0, 100)
      : 50;
  const combatImpact = Math.round(clamp(adrScore * 0.45 + kdScore * 0.35 + ddScore * 0.2, 0, 100));

  // Pillar: consistency (0..100) based on coefficient of variation of ACS
  const consistency =
    acsStats.mean !== null && acsStats.mean > 0 && acsStats.stdDev !== null
      ? Math.round(clamp(100 - (acsStats.stdDev / acsStats.mean - 0.12) * 260, 0, 100))
      : null;

  const hasRoundSample =
    roundSummary.analyzedMatchesCount >= PLAYSTYLE_MIN_ROUND_STATS_MATCHES &&
    roundSummary.totalRounds > 0;

  const fdRatePct =
    hasRoundSample && roundSummary.totalRounds > 0
      ? roundTo((roundSummary.firstDeaths / roundSummary.totalRounds) * 100, 1)
      : null;

  let opening: number | null = null;
  let kastDiscipline: number | null = null;
  let clutchClosing: number | null = null;

  if (hasRoundSample) {
    const fkFd = roundSummary.fkFdRatio ?? 0.8;
    const fkFdScore = clamp(((fkFd - 0.4) / 1.1) * 100, 0, 100);
    // Support roles are penalized more for high first deaths
    const fdPenalty =
      (primaryRole === 'controller' || primaryRole === 'sentinel') && fdRatePct !== null
        ? Math.max(0, (fdRatePct - 10) * 4)
        : 0;
    opening = Math.round(clamp(fkFdScore - fdPenalty, 0, 100));

    if (roundSummary.kastPct !== null) {
      kastDiscipline = Math.round(clamp(((roundSummary.kastPct - 52) / 28) * 100, 0, 100));
    }

    if (roundSummary.clutchesAttempted >= 3 && roundSummary.clutchWinRatePct !== null) {
      clutchClosing = Math.round(clamp((roundSummary.clutchWinRatePct / 38) * 100, 0, 100));
    }
  }

  const strengths: PlaystyleStrengthItem[] = [];
  const focusAreas: PlaystyleFocusItem[] = [];
  const roleLabel = AGENT_ROLE_LABELS_PT_BR[primaryRole];

  // Strengths (up to 3)
  if (
    (combat.adr !== null && combat.adr >= 145) ||
    (combat.damageDeltaPerRound !== null && combat.damageDeltaPerRound >= 10)
  ) {
    const ddText =
      combat.damageDeltaPerRound !== null
        ? ` (${combat.damageDeltaPerRound >= 0 ? '+' : ''}${combat.damageDeltaPerRound} dano líquido/round)`
        : '';
    strengths.push({
      code: 'STRONG_COMBAT_IMPACT',
      title: 'Impacto sólido em combate',
      evidence: `ADR ${combat.adr ?? '-'}${ddText} e K/D ${combat.kd ?? '-'} mantêm pressão constante.`,
    });
  }

  if (hasRoundSample && roundSummary.kastPct !== null && roundSummary.kastPct >= 73) {
    strengths.push({
      code: 'HIGH_KAST',
      title: 'Alta participação nos rounds (KAST)',
      evidence: `KAST de ${roundSummary.kastPct}% em ${roundSummary.analyzedMatchesCount} partidas com dados de round.`,
    });
  }

  if (
    hasRoundSample &&
    roundSummary.fkFdRatio !== null &&
    roundSummary.fkFdRatio >= 1.15 &&
    (roundSummary.firstBloodRatePct ?? 0) >= 9
  ) {
    strengths.push({
      code: 'STRONG_OPENING',
      title: 'Abertura eficiente de duelos',
      evidence: `FK/FD de ${roundSummary.fkFdRatio} com ${roundSummary.firstBloods} First Bloods contra ${roundSummary.firstDeaths} First Deaths.`,
    });
  }

  if (
    hasRoundSample &&
    roundSummary.clutchesAttempted >= 4 &&
    roundSummary.clutchWinRatePct !== null &&
    roundSummary.clutchWinRatePct >= 28
  ) {
    strengths.push({
      code: 'CLUTCH_CLOSER',
      title: 'Bom fechamento em situações de clutch',
      evidence: `${roundSummary.clutchesWon}/${roundSummary.clutchesAttempted} clutches vencidos (${roundSummary.clutchWinRatePct}%).`,
    });
  }

  if (consistency !== null && consistency >= 75) {
    strengths.push({
      code: 'HIGH_CONSISTENCY',
      title: 'Boa regularidade',
      evidence: `Desvio padrão de ACS em ${acsStats.stdDev} sobre média de ${acsStats.mean}.`,
    });
  }

  if (combat.hsPct !== null && combat.hsPct >= 24) {
    strengths.push({
      code: 'HIGH_HS_PRECISION',
      title: 'Boa precisão de mira (HS%)',
      evidence: `HS% de ${combat.hsPct}% nas últimas ${valid.length} partidas competitivas.`,
    });
  }

  // Focus areas (up to 2) — role-calibrated!
  if (hasRoundSample && fdRatePct !== null) {
    const fkFd = roundSummary.fkFdRatio ?? 0;
    const isSupportRole = primaryRole === 'controller' || primaryRole === 'sentinel';
    const isDuelist = primaryRole === 'duelist';

    if (isSupportRole && fdRatePct > 12) {
      focusAreas.push({
        code: 'HIGH_FIRST_DEATH_SUPPORT',
        title: `First Deaths altas como ${roleLabel}`,
        evidence: `Você morre primeiro em ${fdRatePct}% dos rounds (FK/FD ${roundSummary.fkFdRatio ?? '-'}).`,
        actionTip: `Como ${roleLabel}, jogue na 2ª linha de contato para manter utilitários vivos para o time.`,
      });
    } else if (isDuelist && fkFd < 0.8 && fdRatePct > 13) {
      focusAreas.push({
        code: 'NEGATIVE_OPENING_DUELIST',
        title: 'Baixa conversão nos duelos de entrada',
        evidence: `FK/FD de ${roundSummary.fkFdRatio ?? '-'} com ${fdRatePct}% de First Deaths como Duelista.`,
        actionTip: 'Sincronize a entrada com flashes/utilitário de iniciador para garantir trade.',
      });
    } else if (!isSupportRole && !isDuelist && fdRatePct > 13.5 && fkFd < 0.85) {
      focusAreas.push({
        code: 'HIGH_FIRST_DEATH_GENERAL',
        title: 'Excesso de mortes iniciais sem vantagem',
        evidence: `First Death em ${fdRatePct}% dos rounds com FK/FD de ${roundSummary.fkFdRatio ?? '-'}.`,
        actionTip: 'Evite aberturas isoladas no início do round sem aliado para trocar.',
      });
    }
  }

  if (hasRoundSample && roundSummary.kastPct !== null && roundSummary.kastPct < 68) {
    focusAreas.push({
      code: 'LOW_KAST',
      title: 'KAST abaixo do ideal',
      evidence: `KAST de ${roundSummary.kastPct}% indica rounds sem abate, assistência, sobrevivência ou troca.`,
      actionTip: 'Jogue mais próximo de um aliado nas entradas e retakes para converter mortes em trades.',
    });
  }

  if (combat.adr !== null && combat.adr < 120 && (combat.kd ?? 1) < 0.95) {
    focusAreas.push({
      code: 'LOW_COMBAT_IMPACT',
      title: 'Impacto de dano abaixo da média',
      evidence: `ADR ${combat.adr} e K/D ${combat.kd ?? '-'} nas últimas ${valid.length} partidas.`,
      actionTip: 'Priorize trocas favoráveis com vantagem numérica ou de utilitário antes de buscar duelos secos.',
    });
  }

  if (
    hasRoundSample &&
    roundSummary.clutchesAttempted >= 5 &&
    roundSummary.clutchWinRatePct !== null &&
    roundSummary.clutchWinRatePct < 15
  ) {
    focusAreas.push({
      code: 'LOW_CLUTCH_CONVERSION',
      title: 'Dificuldade para fechar clutches',
      evidence: `${roundSummary.clutchesWon}/${roundSummary.clutchesAttempted} clutches vencidos (${roundSummary.clutchWinRatePct}%).`,
      actionTip: 'Isole duelos 1v1 usando tempo da spike e evite abrir ângulo para dois inimigos simultâneos.',
    });
  }

  if (consistency !== null && consistency <= 35) {
    focusAreas.push({
      code: 'HIGH_VOLATILITY',
      title: 'Alta oscilação entre partidas',
      evidence: `Desvio padrão de ACS em ${acsStats.stdDev} sobre média de ${acsStats.mean}.`,
      actionTip: 'Padronize rotina de aquecimento e reduza a pool de agentes para estabilizar o piso de desempenho.',
    });
  }

  return {
    analyzedMatchesCount: valid.length,
    roundStatsMatchesCount: roundSummary.analyzedMatchesCount,
    primaryRole,
    roleSharePct,
    pillars: {
      opening,
      combatImpact,
      kastDiscipline,
      clutchClosing,
      consistency,
    },
    strengths: strengths.slice(0, 3),
    focusAreas: focusAreas.slice(0, 2),
  };
}

export function computeConsistencyImpactInsight(input: {
  matches: MatchPlayerRecord[];
  mmrEvents?: MmrEvent[];
}): ConsistencyImpactInsight {
  const valid = selectValidCompetitiveMatches(input.matches, input.mmrEvents);
  const acsStats = computeAcsStats(valid);
  const sortedAcs = [...acsStats.values].sort((a, b) => a - b);

  const hasAcsSample = sortedAcs.length >= CONSISTENCY_MIN_MATCHES;
  let label: AcsConsistencyLabel | null = null;
  if (hasAcsSample && acsStats.stdDev !== null) {
    if (acsStats.stdDev <= 38) label = 'muito_consistente';
    else if (acsStats.stdDev <= 58) label = 'regular';
    else label = 'oscilante';
  }

  const wins = valid.filter((m) => !m.isDraw && m.won);
  const losses = valid.filter((m) => !m.isDraw && !m.won);
  const winsCombat = computeCombatMetrics(wins);
  const lossesCombat = computeCombatMetrics(losses);
  const winsRound = buildRoundStatsSummary(wins, input.mmrEvents);
  const lossesRound = buildRoundStatsSummary(losses, input.mmrEvents);

  let diagnosisPtBr: string | null = null;
  if (
    wins.length >= WIN_LOSS_MIN_PER_SIDE &&
    losses.length >= WIN_LOSS_MIN_PER_SIDE &&
    winsCombat.acs !== null &&
    lossesCombat.acs !== null
  ) {
    const acsDrop = roundTo(winsCombat.acs - lossesCombat.acs, 1);
    if (acsDrop >= 55) {
      diagnosisPtBr = `Nas derrotas seu ACS cai ${acsDrop} pts (${winsCombat.acs} para ${lossesCombat.acs}) — quando a partida começa mal, seu rendimento despenca junto.`;
    } else if (acsDrop <= 20 && (lossesCombat.kd ?? 0) >= 1.0) {
      diagnosisPtBr = `Mesmo nas derrotas você sustenta ACS ${lossesCombat.acs} e K/D ${lossesCombat.kd} — seu impacto individual se mantém; o gargalo está em fechar rounds coletivos.`;
    } else {
      diagnosisPtBr = `Diferença de ${acsDrop} pts de ACS entre vitórias (${winsCombat.acs}) e derrotas (${lossesCombat.acs}), dentro da variação esperada por economia de rounds.`;
    }
  }

  const closeList = valid.filter(
    (m) => Math.abs(m.roundsWon - m.roundsLost) <= CLOSE_MATCH_ROUND_DIFF || m.roundsPlayed > 24,
  );
  const closeCombat = computeCombatMetrics(closeList);

  return {
    analyzedMatchesCount: valid.length,
    acsDistribution: {
      p20: hasAcsSample ? percentile(sortedAcs, 20) : null,
      p50: hasAcsSample ? percentile(sortedAcs, 50) : null,
      p80: hasAcsSample ? percentile(sortedAcs, 80) : null,
      stdDev: hasAcsSample ? acsStats.stdDev : null,
      label,
    },
    winVsLoss: {
      winsCount: wins.length,
      lossesCount: losses.length,
      acsInWins: winsCombat.acs,
      acsInLosses: lossesCombat.acs,
      kdInWins: winsCombat.kd,
      kdInLosses: lossesCombat.kd,
      kastInWins: winsRound.kastPct,
      kastInLosses: lossesRound.kastPct,
      diagnosisPtBr,
    },
    closeMatches: {
      matchesCount: closeCombat.matchesCount,
      wins: closeCombat.wins,
      losses: closeCombat.losses,
      draws: closeCombat.draws,
      winRate: closeCombat.winRate,
      isSmallSample: closeCombat.matchesCount < CLOSE_MATCH_SMALL_SAMPLE,
    },
  };
}

interface CandidateDriver extends RecentDriverItem {
  score: number;
}

const PERIOD_LABELS: Record<string, string> = {
  dawn: 'na madrugada (00h–06h)',
  morning: 'pela manhã (06h–12h)',
  afternoon: 'à tarde (12h–18h)',
  night: 'à noite (18h–24h)',
};

function classifyHourPeriod(localHour: number): 'dawn' | 'morning' | 'afternoon' | 'night' {
  if (localHour < 6) return 'dawn';
  if (localHour < 12) return 'morning';
  if (localHour < 18) return 'afternoon';
  return 'night';
}

const CATEGORY_PRIORITY: Record<RecentDriverCategory, number> = {
  map: 6,
  agent: 5,
  session: 4,
  time: 3,
  party: 2,
  combat: 1,
};

function selectTopDistinctDrivers(candidates: CandidateDriver[], limit: number): RecentDriverItem[] {
  const sorted = [...candidates].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return CATEGORY_PRIORITY[b.category] - CATEGORY_PRIORITY[a.category];
  });
  const picked: RecentDriverItem[] = [];
  const usedCategories = new Set<RecentDriverCategory>();
  for (const c of sorted) {
    if (usedCategories.has(c.category)) continue;
    usedCategories.add(c.category);
    picked.push({
      category: c.category,
      summaryPtBr: c.summaryPtBr,
      impactRr: c.impactRr,
    });
    if (picked.length >= limit) break;
  }
  return picked;
}

export function computeRecentDriversSummary(input: {
  matches: MatchPlayerRecord[];
  mmrEvents?: MmrEvent[];
  timezone: string;
  now?: Date;
}): RecentDriversSummary {
  const safeTz = isValidTimezone(input.timezone) ? input.timezone : DEFAULT_TIMEZONE;
  const now = input.now ?? new Date();
  const todayLocalDate = getTodayLocalDate(safeTz, now);
  const windowStartDate = shiftLocalDateKey(todayLocalDate, -RECENT_DRIVERS_WINDOW_DAYS);
  const rrByMatchId = buildRrMap(input.mmrEvents);

  const validAll = selectValidCompetitiveMatches(input.matches, input.mmrEvents);
  const windowMatches = validAll.filter((m) => {
    const localDate = toLocalDateKey(m.startedAt, safeTz);
    return localDate >= windowStartDate && localDate <= todayLocalDate;
  });

  const windowRr = sumRrForMatches(windowMatches, rrByMatchId);
  const windowLabel = 'Últimos 7 dias + hoje';

  if (windowMatches.length < RECENT_DRIVERS_MIN_MATCHES) {
    return {
      windowLabel,
      matchesCount: windowMatches.length,
      rrNet: windowRr.rrNet,
      positiveDrivers: [],
      negativeDrivers: [],
    };
  }

  const positiveCandidates: CandidateDriver[] = [];
  const negativeCandidates: CandidateDriver[] = [];

  // 1. Map drivers (exige >= 2 partidas no mapa)
  const byMap = new Map<string, MatchPlayerRecord[]>();
  for (const m of windowMatches) {
    const list = byMap.get(m.mapName);
    if (list) list.push(m);
    else byMap.set(m.mapName, [m]);
  }
  for (const [mapName, list] of byMap.entries()) {
    if (list.length < 2) continue;
    const combat = computeCombatMetrics(list);
    const rr = sumRrForMatches(list, rrByMatchId);
    const partialNote =
      rr.rrNet !== null && rr.rrKnownMatchesCount < list.length
        ? ` (RR conhecido em ${rr.rrKnownMatchesCount} de ${list.length})`
        : '';
    if (rr.rrNet !== null && rr.rrNet >= 18) {
      positiveCandidates.push({
        category: 'map',
        summaryPtBr: `${formatSignedRr(rr.rrNet)} RR em ${mapName} (${combat.wins}V-${combat.losses}D)${partialNote}.`,
        impactRr: rr.rrNet,
        score: rr.rrNet + 10,
      });
    } else if (rr.rrNet !== null && rr.rrNet <= -18) {
      negativeCandidates.push({
        category: 'map',
        summaryPtBr: `${formatSignedRr(rr.rrNet)} RR em ${mapName} (${combat.wins}V-${combat.losses}D)${partialNote}.`,
        impactRr: rr.rrNet,
        score: Math.abs(rr.rrNet) + 10,
      });
    } else if (combat.winRate !== null && combat.winRate >= 75) {
      positiveCandidates.push({
        category: 'map',
        summaryPtBr: `${combat.wins}V-${combat.losses}D em ${mapName} (${combat.winRate}% WR).`,
        impactRr: rr.rrNet,
        score: combat.wins * 10,
      });
    } else if (combat.winRate !== null && combat.winRate <= 25) {
      negativeCandidates.push({
        category: 'map',
        summaryPtBr: `${combat.wins}V-${combat.losses}D em ${mapName} (${combat.winRate}% WR).`,
        impactRr: rr.rrNet,
        score: combat.losses * 10,
      });
    }
  }

  // 2. Agent drivers (exige >= 2 partidas com o agente)
  const byAgent = new Map<string, MatchPlayerRecord[]>();
  for (const m of windowMatches) {
    const list = byAgent.get(m.agentName);
    if (list) list.push(m);
    else byAgent.set(m.agentName, [m]);
  }
  for (const [agentName, list] of byAgent.entries()) {
    if (list.length < 2) continue;
    const combat = computeCombatMetrics(list);
    const rr = sumRrForMatches(list, rrByMatchId);
    const partialNote =
      rr.rrNet !== null && rr.rrKnownMatchesCount < list.length
        ? ` (RR conhecido em ${rr.rrKnownMatchesCount} de ${list.length})`
        : '';
    if (rr.rrNet !== null && rr.rrNet >= 18) {
      positiveCandidates.push({
        category: 'agent',
        summaryPtBr: `${formatSignedRr(rr.rrNet)} RR jogando de ${agentName} (${combat.wins}V-${combat.losses}D)${partialNote}.`,
        impactRr: rr.rrNet,
        score: rr.rrNet + 8,
      });
    } else if (rr.rrNet !== null && rr.rrNet <= -18) {
      negativeCandidates.push({
        category: 'agent',
        summaryPtBr: `${formatSignedRr(rr.rrNet)} RR jogando de ${agentName} (${combat.wins}V-${combat.losses}D)${partialNote}.`,
        impactRr: rr.rrNet,
        score: Math.abs(rr.rrNet) + 8,
      });
    } else if (combat.winRate !== null && combat.winRate >= 75) {
      positiveCandidates.push({
        category: 'agent',
        summaryPtBr: `${combat.wins}V-${combat.losses}D de ${agentName} (${combat.winRate}% WR).`,
        impactRr: rr.rrNet,
        score: combat.wins * 9,
      });
    } else if (combat.winRate !== null && combat.winRate <= 25) {
      negativeCandidates.push({
        category: 'agent',
        summaryPtBr: `${combat.wins}V-${combat.losses}D de ${agentName} (${combat.winRate}% WR).`,
        impactRr: rr.rrNet,
        score: combat.losses * 9,
      });
    }
  }

  // 3. Time-of-day drivers
  const byPeriod = new Map<string, MatchPlayerRecord[]>();
  for (const m of windowMatches) {
    const period = classifyHourPeriod(toLocalHour(m.startedAt, safeTz));
    const list = byPeriod.get(period);
    if (list) list.push(m);
    else byPeriod.set(period, [m]);
  }
  for (const [period, list] of byPeriod.entries()) {
    if (list.length < 2) continue;
    const combat = computeCombatMetrics(list);
    const rr = sumRrForMatches(list, rrByMatchId);
    const label = PERIOD_LABELS[period] ?? period;
    if (rr.rrNet !== null && rr.rrNet >= 20) {
      positiveCandidates.push({
        category: 'time',
        summaryPtBr: `${formatSignedRr(rr.rrNet)} RR jogando ${label} (${combat.wins}V-${combat.losses}D).`,
        impactRr: rr.rrNet,
        score: rr.rrNet + 4,
      });
    } else if (rr.rrNet !== null && rr.rrNet <= -20) {
      negativeCandidates.push({
        category: 'time',
        summaryPtBr: `${formatSignedRr(rr.rrNet)} RR jogando ${label} (${combat.wins}V-${combat.losses}D).`,
        impactRr: rr.rrNet,
        score: Math.abs(rr.rrNet) + 4,
      });
    }
  }

  // 4. Session fatigue driver (3rd+ consecutive match in window)
  const { tagged } = groupIntoSessions(sortChronologicalAsc(windowMatches));
  const lateMatches = tagged.filter((t) => t.sessionIndex >= 3).map((t) => t.match);
  if (lateMatches.length >= 2) {
    const lateCombat = computeCombatMetrics(lateMatches);
    const lateRr = sumRrForMatches(lateMatches, rrByMatchId);
    if (lateRr.rrNet !== null && lateRr.rrNet <= -20) {
      negativeCandidates.push({
        category: 'session',
        summaryPtBr: `${formatSignedRr(lateRr.rrNet)} RR a partir da 3ª partida seguida na sessão (${lateCombat.wins}V-${lateCombat.losses}D).`,
        impactRr: lateRr.rrNet,
        score: Math.abs(lateRr.rrNet) + 6,
      });
    } else if (lateRr.rrNet !== null && lateRr.rrNet >= 20) {
      positiveCandidates.push({
        category: 'session',
        summaryPtBr: `${formatSignedRr(lateRr.rrNet)} RR mantendo ritmo forte a partir da 3ª partida seguida (${lateCombat.wins}V-${lateCombat.losses}D).`,
        impactRr: lateRr.rrNet,
        score: lateRr.rrNet + 3,
      });
    }
  }

  // 5. Party driver (solo vs group)
  const soloMatches = windowMatches.filter((m) => m.partyMembers !== null && m.partyMembers.length === 0);
  const groupMatches = windowMatches.filter((m) => m.partyMembers !== null && m.partyMembers.length > 0);
  for (const [label, list] of [
    ['em grupo', groupMatches],
    ['solo', soloMatches],
  ] as const) {
    if (list.length < 2) continue;
    const combat = computeCombatMetrics(list);
    const rr = sumRrForMatches(list, rrByMatchId);
    if (rr.rrNet !== null && rr.rrNet >= 20) {
      positiveCandidates.push({
        category: 'party',
        summaryPtBr: `${formatSignedRr(rr.rrNet)} RR jogando ${label} (${combat.wins}V-${combat.losses}D).`,
        impactRr: rr.rrNet,
        score: rr.rrNet + 2,
      });
    } else if (rr.rrNet !== null && rr.rrNet <= -20) {
      negativeCandidates.push({
        category: 'party',
        summaryPtBr: `${formatSignedRr(rr.rrNet)} RR jogando ${label} (${combat.wins}V-${combat.losses}D).`,
        impactRr: rr.rrNet,
        score: Math.abs(rr.rrNet) + 2,
      });
    }
  }

  // 6. Combat driver (window ACS / KAST vs overall baseline)
  const windowCombat = computeCombatMetrics(windowMatches);
  const baselineCombat = computeCombatMetrics(validAll);
  const windowRound = buildRoundStatsSummary(windowMatches, input.mmrEvents);
  const baselineRound = buildRoundStatsSummary(validAll, input.mmrEvents);

  if (
    windowRound.analyzedMatchesCount >= 3 &&
    windowRound.kastPct !== null &&
    baselineRound.kastPct !== null
  ) {
    const kastDelta = roundTo(windowRound.kastPct - baselineRound.kastPct, 1);
    if (kastDelta >= 4) {
      positiveCandidates.push({
        category: 'combat',
        summaryPtBr: `KAST subiu +${kastDelta}pp vs sua média (${windowRound.kastPct}%).`,
        impactRr: null,
        score: kastDelta * 3,
      });
    } else if (kastDelta <= -4) {
      negativeCandidates.push({
        category: 'combat',
        summaryPtBr: `KAST caiu ${kastDelta}pp vs sua média (${windowRound.kastPct}%).`,
        impactRr: null,
        score: Math.abs(kastDelta) * 3,
      });
    }
  } else if (windowCombat.acs !== null && baselineCombat.acs !== null) {
    const acsDelta = roundTo(windowCombat.acs - baselineCombat.acs, 1);
    if (acsDelta >= 15) {
      positiveCandidates.push({
        category: 'combat',
        summaryPtBr: `ACS subiu +${acsDelta} pts vs sua média (${windowCombat.acs}).`,
        impactRr: null,
        score: acsDelta,
      });
    } else if (acsDelta <= -15) {
      negativeCandidates.push({
        category: 'combat',
        summaryPtBr: `ACS caiu ${acsDelta} pts vs sua média (${windowCombat.acs}).`,
        impactRr: null,
        score: Math.abs(acsDelta),
      });
    }
  }

  return {
    windowLabel,
    matchesCount: windowMatches.length,
    rrNet: windowRr.rrNet,
    positiveDrivers: selectTopDistinctDrivers(positiveCandidates, 2),
    negativeDrivers: selectTopDistinctDrivers(negativeCandidates, 2),
  };
}

export function buildPlayerInsightsSummary(input: {
  matches: MatchPlayerRecord[];
  mmrEvents?: MmrEvent[];
  timezone: string;
  now?: Date;
}): PlayerInsightsSummary {
  const safeTz = isValidTimezone(input.timezone) ? input.timezone : DEFAULT_TIMEZONE;
  const now = input.now ?? new Date();

  return {
    sessionFatigue: computeSessionFatigueInsight({
      matches: input.matches,
      mmrEvents: input.mmrEvents,
      now,
    }),
    poolPlan: computePoolPlanInsight({
      matches: input.matches,
      mmrEvents: input.mmrEvents,
    }),
    playstyleDiagnosis: computePlaystyleDiagnosisInsight({
      matches: input.matches,
      mmrEvents: input.mmrEvents,
    }),
    consistencyImpact: computeConsistencyImpactInsight({
      matches: input.matches,
      mmrEvents: input.mmrEvents,
    }),
    recentDrivers: computeRecentDriversSummary({
      matches: input.matches,
      mmrEvents: input.mmrEvents,
      timezone: safeTz,
      now,
    }),
  };
}
