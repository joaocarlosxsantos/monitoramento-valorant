export type Region = 'br' | 'na' | 'eu' | 'ap' | 'kr' | 'latam';
export type Platform = 'pc' | 'console';
export type QueueMode = 'competitive' | 'unrated' | 'swiftplay' | 'deathmatch' | 'all';
export type QueueFilter = 'competitive' | 'all';

export type DataSource = 'db' | 'synced' | 'cache-fallback';
export type SyncStatus = 'fresh' | 'stale' | 'syncing' | 'error';

export interface AccountProfile {
  puuid: string;
  region: Region;
  platform: Platform;
  gameName: string;
  tagLine: string;
  accountLevel: number | null;
  cardSmallUrl: string | null;
  cardWideUrl: string | null;
}

export interface MmrSnapshot {
  currentTierId: number;
  currentTierName: string;
  currentRr: number;
  currentElo: number;
  lastRrChange: number;
  peakTierId: number | null;
  peakTierName: string | null;
  peakSeasonShort: string | null;
}

export interface MmrEvent {
  matchId: string;
  playedAt: string; // ISO UTC
  seasonId: string | null;
  seasonShort: string | null;
  mapId: string | null;
  mapName: string | null;
  tierId: number;
  tierName: string;
  rrAfter: number;
  eloAfter: number;
  rrDelta: number;
  refundedRr: number;
}

export interface PartyMember {
  puuid: string;
  name: string;
  tag: string;
}

export type PartyCategory = 'duo' | 'trio' | 'squad';

export interface PartyMemberPublic {
  name: string;
  tag: string;
}

export interface PartyGroupStat {
  category: PartyCategory;
  partySize: number;
  members: PartyMemberPublic[];
  matchesCount: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number | null;
  isSmallSample: boolean;
}

export interface PartyStatsSummary {
  analyzedMatchesCount: number;
  soloMatchesCount: number;
  duos: PartyGroupStat[];
  trios: PartyGroupStat[];
  squads: PartyGroupStat[];
}

export type TimePeriodId = 'dawn' | 'morning' | 'afternoon' | 'night';

export interface TimeBucketStat {
  id: string;
  label: string;
  sublabel?: string;
  matchesCount: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number | null;
  kd: number | null;
  acs: number | null;
  isSmallSample: boolean;
}

export interface TimePerformanceSummary {
  timezone: string;
  analyzedMatchesCount: number;
  periods: TimeBucketStat[];
  weekdays: TimeBucketStat[];
  bestPeriod: TimeBucketStat | null;
  worstPeriod: TimeBucketStat | null;
  bestWeekday: TimeBucketStat | null;
  worstWeekday: TimeBucketStat | null;
}

export interface MatchRoundStats {
  roundsCount: number;
  firstBloods: number;
  firstDeaths: number;
  kastRounds: number;
  clutchesWon: number;
  clutchesAttempted: number;
  plants: number;
  defuses: number;
  weaponKills: Record<string, number>;
}

export interface WeaponKillStat {
  weaponName: string;
  kills: number;
  sharePct: number;
}

export interface RoundStatsSummary {
  analyzedMatchesCount: number;
  totalRounds: number;
  kastPct: number | null;
  firstBloods: number;
  firstDeaths: number;
  firstBloodRatePct: number | null;
  fkFdRatio: number | null;
  clutchesWon: number;
  clutchesAttempted: number;
  clutchWinRatePct: number | null;
  plants: number;
  defuses: number;
  topWeapons: WeaponKillStat[];
}

export interface MatchPlayerRecord {
  matchId: string;
  puuid: string;
  region: Region;
  platform: Platform;
  queueId: string;
  queueName: string | null;
  seasonId: string | null;
  mapId: string | null;
  mapName: string;
  startedAt: string; // ISO UTC
  durationMs: number;
  roundsPlayed: number;
  teamRedRounds: number;
  teamBlueRounds: number;
  winningTeam: 'Red' | 'Blue' | 'Draw' | null;
  team: 'Red' | 'Blue';
  won: boolean;
  isDraw: boolean;
  isRemake: boolean;
  agentId: string | null;
  agentName: string;
  agentIconUrl: string | null;
  tierIdAtMatch: number | null;
  kills: number;
  deaths: number;
  assists: number;
  score: number;
  headshots: number;
  bodyshots: number;
  legshots: number;
  damageDealt: number;
  damageReceived: number;
  roundsWon: number;
  roundsLost: number;
  partyMembers: PartyMember[] | null;
  roundStats: MatchRoundStats | null;
}

export interface RankSummary {
  currentTierId: number;
  currentTierName: string;
  currentRr: number;
  currentElo: number;
  lastRrChange: number;
  rrProgressPct: number;
  rrToPromote: number | null;
  atDemotionRisk: boolean;
  isTopTier: boolean;
  peakTierId: number | null;
  peakTierName: string | null;
  peakSeasonShort: string | null;
}

export interface CombatMetrics {
  matchesCount: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number | null;
  kd: number | null;
  kda: number | null;
  acs: number | null;
  hsPct: number | null;
  adr: number | null;
  damageDeltaPerRound: number | null;
}

export interface StreakInfo {
  type: 'win' | 'loss' | 'none';
  count: number;
}

export interface MatchHistoryItem {
  matchId: string;
  playedAt: string;
  localDate: string;
  localTimeLabel: string;
  isToday: boolean;
  queueId: string;
  mapName: string;
  agentName: string;
  agentIconUrl: string | null;
  won: boolean;
  isDraw: boolean;
  isRemake: boolean;
  roundsWon: number;
  roundsLost: number;
  scoreLine: string;
  kills: number;
  deaths: number;
  assists: number;
  kd: number | null;
  acs: number | null;
  hsPct: number | null;
  adr: number | null;
  damageDeltaPerRound: number | null;
  rrDelta: number | null;
  rrAfter: number | null;
  eloAfter: number | null;
  tierName: string | null;
}

export type RoundOutcomeType =
  | 'elimination'
  | 'detonated'
  | 'defused'
  | 'time'
  | 'surrendered'
  | 'unknown';

export interface MatchDetailPlayerEconomy {
  avgLoadoutValue: number | null;
  avgSpent: number | null;
  avgRemaining: number | null;
}

export interface MatchDetailPlayerRoundImpact {
  firstBloods: number;
  firstDeaths: number;
  kastPct: number | null;
  clutchesWon: number;
  clutchesAttempted: number;
  plants: number;
  defuses: number;
}

export interface MatchDetailPlayer {
  puuid: string;
  name: string;
  tag: string;
  team: 'Red' | 'Blue';
  agentId: string | null;
  agentName: string;
  agentIconUrl: string | null;
  tierId: number | null;
  tierName?: string | null;
  partyId?: string | null;
  kills: number;
  deaths: number;
  assists: number;
  kd?: number | null;
  score: number;
  acs: number | null;
  hsPct: number | null;
  adr: number | null;
  headshots?: number;
  bodyshots?: number;
  legshots?: number;
  damageDealt?: number | null;
  damageReceived?: number | null;
  damageDeltaPerRound?: number | null;
  economy?: MatchDetailPlayerEconomy | null;
  roundImpact?: MatchDetailPlayerRoundImpact | null;
}

export interface MatchDetailTeam {
  team: 'Red' | 'Blue';
  won: boolean;
  roundsWon: number;
  roundsLost: number;
}

export interface MatchDetailRoundPlant {
  by: string | null;
  team: 'Red' | 'Blue' | null;
  site: string | null;
}

export interface MatchDetailRoundDefuse {
  by: string | null;
  team: 'Red' | 'Blue' | null;
}

export interface MatchDetailRoundFirstBlood {
  killer: string | null;
  killerTeam: 'Red' | 'Blue' | null;
  victim: string | null;
  victimTeam: 'Red' | 'Blue' | null;
  weapon: string | null;
}

export interface MatchDetailRoundClutch {
  player: string;
  team: 'Red' | 'Blue';
  vsCount: number;
  won: boolean;
}

export interface MatchDetailRound {
  roundNumber: number;
  winningTeam: 'Red' | 'Blue' | null;
  outcome: RoundOutcomeType;
  rawResult: string | null;
  plant?: MatchDetailRoundPlant | null;
  defuse?: MatchDetailRoundDefuse | null;
  firstBlood?: MatchDetailRoundFirstBlood | null;
  killsCount?: number;
  killsByPuuid?: Record<string, number>;
  diedPuuids?: string[];
  clutch?: MatchDetailRoundClutch | null;
}

export interface MatchDetail {
  matchId: string;
  region: Region;
  available: boolean;
  isIncomplete: boolean;
  mapName: string;
  startedAt?: string | null;
  durationMs?: number | null;
  queueId?: string | null;
  queueName?: string | null;
  roundsPlayed: number;
  teams: MatchDetailTeam[];
  players: MatchDetailPlayer[];
  rounds: MatchDetailRound[];
}

export interface TodaySummary extends CombatMetrics {
  localDate: string;
  timezone: string;
  rrGained: number;
  rrLost: number;
  rrNet: number;
  eloStartOfDay: number | null;
  eloEndOfDay: number | null;
  streak: StreakInfo;
  partialStats: boolean;
  matches: MatchHistoryItem[];
}

export interface OverviewSummary extends CombatMetrics {
  windowSize: number;
  streak: StreakInfo;
}

export interface RrHistoryPoint {
  matchId: string;
  playedAt: string;
  localDate: string;
  localTimeLabel: string;
  isToday: boolean;
  eloAfter: number;
  rrAfter: number;
  rrDelta: number;
  tierId: number;
  tierName: string;
  mapName: string;
  agentName: string | null;
  scoreLine: string | null;
  outcome: 'win' | 'loss' | 'draw' | 'remake';
  kd: number | null;
  acs: number | null;
}

export interface AgentPerformance extends CombatMetrics {
  agentName: string;
  agentIconUrl: string | null;
  avgKills: number | null;
  avgDeaths: number | null;
  avgAssists: number | null;
}

export interface MapPerformance extends CombatMetrics {
  mapName: string;
  avgRoundsWon: number | null;
  avgRoundsLost: number | null;
}

export interface BestAgentOnMap {
  agentName: string;
  agentIconUrl: string | null;
  matchesCount: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number | null;
  acs: number | null;
}

export interface MapBestAgentEntry {
  mapName: string;
  totalMapMatches: number;
  bestAgent: BestAgentOnMap | null;
  isSmallSample: boolean;
}

export interface BestAgentByMapSummary {
  analyzedMatchesCount: number;
  minMatches: number;
  byMap: Record<string, MapBestAgentEntry>;
}

export interface PersonalRecordItem {
  value: number;
  mapName: string;
  agentName: string;
  playedAt: string; // ISO UTC
  localDate: string; // YYYY-MM-DD
  matchId: string;
}

export interface PersonalRecordsSummary {
  analyzedMatchesCount: number;
  timezone: string;
  mostKills: PersonalRecordItem | null;
  highestAcs: PersonalRecordItem | null;
  highestHsPct: PersonalRecordItem | null;
  longestWinStreak: PersonalRecordItem | null;
}

export interface DashboardMeta {
  dataSource: DataSource;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  nextManualSyncAt: string | null;
  timezone: string;
  canonicalRegion: Region;
  staleReason: string | null;
  analyticsFallback?: boolean;
}

export interface DailyRrEntry {
  localDate: string; // YYYY-MM-DD
  isToday: boolean;
  rrNet: number | null;
  matchesCount: number;
}

export interface RrDailyTimeline {
  timezone: string;
  days: DailyRrEntry[];
  totalRrNet: number | null;
  totalMatchesCount: number;
}

export interface MatchesPagination {
  limit: number;
  maxLimit: number;
  hasMore: boolean;
}

export interface HistoryBackfillMeta {
  fetchedCount: number;
  start: number;
  nextStart: number;
  reachedEnd: boolean;
}

export interface HistoryBackfillResponse {
  dashboard: PlayerDashboardResponse;
  backfill: HistoryBackfillMeta;
}

export type SessionBucketRange = '1-2' | '3-4' | '5+';

export interface SessionFatigueBucket {
  range: SessionBucketRange;
  matchesCount: number;
  winRate: number | null;
  kd: number | null;
  acs: number | null;
  rrNet: number | null;
  rrKnownMatchesCount: number;
  isSmallSample: boolean;
}

export interface SessionTiltQueueMetrics {
  afterLossQuickCount: number;
  winRateAfterLossQuick: number | null;
  rrNetAfterLossQuick: number | null;
  rrKnownAfterLossQuickCount: number;
  baselineWinRate: number | null;
}

export interface SessionFatigueInsight {
  analyzedMatchesCount: number;
  sessionsCount: number;
  rrCoverageCount: number;
  currentSessionMatchesCount: number;
  buckets: SessionFatigueBucket[];
  tiltQueue: SessionTiltQueueMetrics;
  recommendedMaxMatchesPerSession: number | null;
  estimatedRrSavedIfStopped: number | null;
  verdict: string | null;
}

export type PoolConcentrationVerdict = 'focado' | 'equilibrado' | 'disperso';
export type PoolItemClassification = 'pillar' | 'needs_adjustment' | 'rr_drain';

export interface PoolRecommendationItem {
  name: string;
  bestPair?: string | null;
  matchesCount: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number | null;
  acs: number | null;
  kd: number | null;
  rrNet: number | null;
  rrKnownMatchesCount: number;
  classification: PoolItemClassification;
  reasonPtBr: string;
  isSmallSample: boolean;
}

export interface PoolGroupRecommendations {
  pillars: PoolRecommendationItem[];
  needsAdjustment: PoolRecommendationItem[];
  rrDrains: PoolRecommendationItem[];
}

export interface PoolPlanInsight {
  analyzedMatchesCount: number;
  rrCoverageCount: number;
  poolConcentration: {
    uniqueAgentsLast20: number;
    top2AgentsSharePct: number | null;
    verdict: PoolConcentrationVerdict | null;
  };
  maps: PoolGroupRecommendations;
  agents: PoolGroupRecommendations;
}

export type PrimaryPlaystyleRole = 'duelist' | 'initiator' | 'controller' | 'sentinel' | 'flex';

export interface PlaystyleStrengthItem {
  code: string;
  title: string;
  evidence: string;
}

export interface PlaystyleFocusItem {
  code: string;
  title: string;
  evidence: string;
  actionTip: string;
}

export interface PlaystyleDiagnosisInsight {
  analyzedMatchesCount: number;
  roundStatsMatchesCount: number;
  primaryRole: PrimaryPlaystyleRole;
  roleSharePct: number;
  pillars: {
    opening: number | null;
    combatImpact: number | null;
    kastDiscipline: number | null;
    clutchClosing: number | null;
    consistency: number | null;
  };
  strengths: PlaystyleStrengthItem[];
  focusAreas: PlaystyleFocusItem[];
}

export type AcsConsistencyLabel = 'muito_consistente' | 'regular' | 'oscilante';

export interface ConsistencyImpactInsight {
  analyzedMatchesCount: number;
  acsDistribution: {
    p20: number | null;
    p50: number | null;
    p80: number | null;
    stdDev: number | null;
    label: AcsConsistencyLabel | null;
  };
  winVsLoss: {
    winsCount: number;
    lossesCount: number;
    acsInWins: number | null;
    acsInLosses: number | null;
    kdInWins: number | null;
    kdInLosses: number | null;
    kastInWins: number | null;
    kastInLosses: number | null;
    diagnosisPtBr: string | null;
  };
  closeMatches: {
    matchesCount: number;
    wins: number;
    losses: number;
    draws: number;
    winRate: number | null;
    isSmallSample: boolean;
  };
}

export type RecentDriverCategory = 'map' | 'agent' | 'party' | 'time' | 'session' | 'combat';

export interface RecentDriverItem {
  category: RecentDriverCategory;
  summaryPtBr: string;
  impactRr: number | null;
}

export interface RecentDriversSummary {
  windowLabel: string;
  matchesCount: number;
  rrNet: number | null;
  positiveDrivers: RecentDriverItem[];
  negativeDrivers: RecentDriverItem[];
}

export interface PlayerInsightsSummary {
  sessionFatigue: SessionFatigueInsight;
  poolPlan: PoolPlanInsight;
  playstyleDiagnosis: PlaystyleDiagnosisInsight;
  consistencyImpact: ConsistencyImpactInsight;
  recentDrivers: RecentDriversSummary;
}

export interface PlayerDashboardResponse {
  meta: DashboardMeta;
  account: AccountProfile;
  rank: RankSummary;
  todaySummary: TodaySummary;
  rrTimeline: RrDailyTimeline;
  overview: OverviewSummary;
  rrHistory: RrHistoryPoint[];
  agents: AgentPerformance[];
  maps: MapPerformance[];
  bestAgentByMap: BestAgentByMapSummary;
  personalRecords: PersonalRecordsSummary;
  partyStats: PartyStatsSummary;
  timePerformance: TimePerformanceSummary;
  roundStats: RoundStatsSummary;
  insights: PlayerInsightsSummary;
  recentMatches: MatchHistoryItem[];
  matchesPagination: MatchesPagination;
}
