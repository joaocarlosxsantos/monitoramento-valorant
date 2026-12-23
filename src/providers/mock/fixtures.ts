import type {
  AccountProfile,
  MatchPlayerRecord,
  MatchRoundStats,
  MmrEvent,
  MmrSnapshot,
  PartyMember,
  Platform,
  Region,
} from '@/domain/types';

const DEMO_DUO_A: PartyMember[] = [{ puuid: 'demo-mate-kaio', name: 'Kaio', tag: 'BR1' }];
const DEMO_DUO_B: PartyMember[] = [{ puuid: 'demo-mate-luna', name: 'Luna', tag: 'VAL' }];
const DEMO_TRIO: PartyMember[] = [
  { puuid: 'demo-mate-kaio', name: 'Kaio', tag: 'BR1' },
  { puuid: 'demo-mate-rafa', name: 'Rafa', tag: '011' },
];
const DEMO_SQUAD: PartyMember[] = [
  { puuid: 'demo-mate-kaio', name: 'Kaio', tag: 'BR1' },
  { puuid: 'demo-mate-luna', name: 'Luna', tag: 'VAL' },
  { puuid: 'demo-mate-rafa', name: 'Rafa', tag: '011' },
  { puuid: 'demo-mate-nina', name: 'Nina', tag: 'GG' },
];

const DEMO_PARTY_BY_SEED: Record<string, PartyMember[]> = {
  'demo-m-01': DEMO_DUO_A,
  'demo-m-02': DEMO_DUO_A,
  'demo-m-03': DEMO_DUO_A,
  'demo-m-04': DEMO_DUO_A,
  'demo-m-05': DEMO_DUO_B,
  'demo-m-06': DEMO_DUO_B,
  'demo-m-07': DEMO_TRIO,
  'demo-m-08': DEMO_TRIO,
  'demo-m-09': DEMO_TRIO,
  'demo-m-10': DEMO_SQUAD,
  'demo-m-11': DEMO_SQUAD,
  'demo-m-12': DEMO_SQUAD,
  'demo-m-13': [],
  'demo-m-14': DEMO_DUO_A,
  'demo-m-15': [],
  'demo-m-16': DEMO_TRIO,
  'demo-m-17': DEMO_SQUAD,
  'demo-m-18': [],
  'demo-m-19': DEMO_DUO_A,
  'demo-m-20': [],
};

interface FixtureMatchSeed {
  id: string;
  hoursAgo: number;
  mapName: string;
  agentName: string;
  won: boolean;
  isDraw?: boolean;
  roundsWon: number;
  roundsLost: number;
  rrDelta: number;
  kills: number;
  deaths: number;
  assists: number;
  score: number;
  headshots: number;
  bodyshots: number;
  legshots: number;
  damageDealt: number;
  damageReceived: number;
}

// 4 matches TODAY (hoursAgo 0.6, 1.5, 2.7, 4.1 -> rrGained: 65, rrLost: 17, rrNet: +48)
// + 16 historical matches across the last 9 days for rich tracker.gg analytics
const DEMO_SEEDS: FixtureMatchSeed[] = [
  {
    id: 'demo-m-01',
    hoursAgo: 0.6,
    mapName: 'Ascent',
    agentName: 'Jett',
    won: true,
    roundsWon: 13,
    roundsLost: 7,
    rrDelta: 24,
    kills: 25,
    deaths: 13,
    assists: 4,
    score: 5720,
    headshots: 21,
    bodyshots: 41,
    legshots: 4,
    damageDealt: 3680,
    damageReceived: 2410,
  },
  {
    id: 'demo-m-02',
    hoursAgo: 1.5,
    mapName: 'Bind',
    agentName: 'Clove',
    won: false,
    roundsWon: 10,
    roundsLost: 13,
    rrDelta: -17,
    kills: 18,
    deaths: 18,
    assists: 8,
    score: 4920,
    headshots: 15,
    bodyshots: 39,
    legshots: 5,
    damageDealt: 3340,
    damageReceived: 3520,
  },
  {
    id: 'demo-m-03',
    hoursAgo: 2.7,
    mapName: 'Haven',
    agentName: 'Jett',
    won: true,
    roundsWon: 13,
    roundsLost: 9,
    rrDelta: 19,
    kills: 21,
    deaths: 15,
    assists: 5,
    score: 5280,
    headshots: 19,
    bodyshots: 44,
    legshots: 3,
    damageDealt: 3420,
    damageReceived: 2890,
  },
  {
    id: 'demo-m-04',
    hoursAgo: 4.1,
    mapName: 'Lotus',
    agentName: 'Omen',
    won: true,
    roundsWon: 13,
    roundsLost: 8,
    rrDelta: 22,
    kills: 22,
    deaths: 14,
    assists: 9,
    score: 5460,
    headshots: 18,
    bodyshots: 40,
    legshots: 4,
    damageDealt: 3510,
    damageReceived: 2640,
  },
  // Previous days
  {
    id: 'demo-m-05',
    hoursAgo: 27,
    mapName: 'Split',
    agentName: 'Jett',
    won: false,
    roundsWon: 9,
    roundsLost: 13,
    rrDelta: -19,
    kills: 16,
    deaths: 17,
    assists: 3,
    score: 4310,
    headshots: 13,
    bodyshots: 38,
    legshots: 5,
    damageDealt: 2890,
    damageReceived: 3310,
  },
  {
    id: 'demo-m-06',
    hoursAgo: 29,
    mapName: 'Sunset',
    agentName: 'Cypher',
    won: true,
    roundsWon: 13,
    roundsLost: 10,
    rrDelta: 20,
    kills: 19,
    deaths: 14,
    assists: 7,
    score: 5060,
    headshots: 16,
    bodyshots: 42,
    legshots: 4,
    damageDealt: 3290,
    damageReceived: 2940,
  },
  {
    id: 'demo-m-07',
    hoursAgo: 51,
    mapName: 'Ascent',
    agentName: 'Sova',
    won: true,
    roundsWon: 13,
    roundsLost: 6,
    rrDelta: 25,
    kills: 20,
    deaths: 10,
    assists: 11,
    score: 5120,
    headshots: 17,
    bodyshots: 36,
    legshots: 3,
    damageDealt: 3310,
    damageReceived: 2150,
  },
  {
    id: 'demo-m-08',
    hoursAgo: 53,
    mapName: 'Abyss',
    agentName: 'Jett',
    won: false,
    roundsWon: 11,
    roundsLost: 13,
    rrDelta: -15,
    kills: 21,
    deaths: 18,
    assists: 4,
    score: 5400,
    headshots: 18,
    bodyshots: 47,
    legshots: 5,
    damageDealt: 3610,
    damageReceived: 3580,
  },
  {
    id: 'demo-m-09',
    hoursAgo: 74,
    mapName: 'Bind',
    agentName: 'Clove',
    won: true,
    roundsWon: 13,
    roundsLost: 11,
    rrDelta: 18,
    kills: 20,
    deaths: 16,
    assists: 9,
    score: 5380,
    headshots: 16,
    bodyshots: 43,
    legshots: 4,
    damageDealt: 3550,
    damageReceived: 3390,
  },
  {
    id: 'demo-m-10',
    hoursAgo: 76,
    mapName: 'Haven',
    agentName: 'Omen',
    won: true,
    roundsWon: 13,
    roundsLost: 8,
    rrDelta: 21,
    kills: 19,
    deaths: 13,
    assists: 10,
    score: 4890,
    headshots: 15,
    bodyshots: 37,
    legshots: 4,
    damageDealt: 3240,
    damageReceived: 2720,
  },
  {
    id: 'demo-m-11',
    hoursAgo: 99,
    mapName: 'Lotus',
    agentName: 'Iso',
    won: false,
    roundsWon: 7,
    roundsLost: 13,
    rrDelta: -21,
    kills: 13,
    deaths: 16,
    assists: 2,
    score: 3620,
    headshots: 11,
    bodyshots: 34,
    legshots: 4,
    damageDealt: 2490,
    damageReceived: 3180,
  },
  {
    id: 'demo-m-12',
    hoursAgo: 102,
    mapName: 'Ascent',
    agentName: 'Jett',
    won: true,
    roundsWon: 14,
    roundsLost: 12,
    rrDelta: 17,
    kills: 27,
    deaths: 19,
    assists: 5,
    score: 6410,
    headshots: 23,
    bodyshots: 51,
    legshots: 6,
    damageDealt: 4120,
    damageReceived: 3690,
  },
  {
    id: 'demo-m-13',
    hoursAgo: 124,
    mapName: 'Split',
    agentName: 'Omen',
    won: false,
    roundsWon: 10,
    roundsLost: 13,
    rrDelta: -18,
    kills: 16,
    deaths: 17,
    assists: 8,
    score: 4540,
    headshots: 14,
    bodyshots: 39,
    legshots: 5,
    damageDealt: 3040,
    damageReceived: 3320,
  },
  {
    id: 'demo-m-14',
    hoursAgo: 127,
    mapName: 'Sunset',
    agentName: 'Cypher',
    won: true,
    roundsWon: 13,
    roundsLost: 7,
    rrDelta: 23,
    kills: 21,
    deaths: 11,
    assists: 6,
    score: 5190,
    headshots: 18,
    bodyshots: 38,
    legshots: 3,
    damageDealt: 3480,
    damageReceived: 2380,
  },
  {
    id: 'demo-m-15',
    hoursAgo: 150,
    mapName: 'Haven',
    agentName: 'Jett',
    won: false,
    roundsWon: 8,
    roundsLost: 13,
    rrDelta: -20,
    kills: 15,
    deaths: 17,
    assists: 3,
    score: 4110,
    headshots: 12,
    bodyshots: 37,
    legshots: 4,
    damageDealt: 2780,
    damageReceived: 3290,
  },
  {
    id: 'demo-m-16',
    hoursAgo: 153,
    mapName: 'Bind',
    agentName: 'Clove',
    won: true,
    roundsWon: 13,
    roundsLost: 9,
    rrDelta: 21,
    kills: 22,
    deaths: 14,
    assists: 9,
    score: 5490,
    headshots: 19,
    bodyshots: 41,
    legshots: 4,
    damageDealt: 3620,
    damageReceived: 2870,
  },
  {
    id: 'demo-m-17',
    hoursAgo: 175,
    mapName: 'Abyss',
    agentName: 'Sova',
    won: true,
    roundsWon: 13,
    roundsLost: 10,
    rrDelta: 19,
    kills: 18,
    deaths: 15,
    assists: 12,
    score: 4980,
    headshots: 15,
    bodyshots: 39,
    legshots: 4,
    damageDealt: 3340,
    damageReceived: 2990,
  },
  {
    id: 'demo-m-18',
    hoursAgo: 179,
    mapName: 'Lotus',
    agentName: 'Omen',
    won: false,
    roundsWon: 11,
    roundsLost: 13,
    rrDelta: -16,
    kills: 17,
    deaths: 17,
    assists: 7,
    score: 4720,
    headshots: 14,
    bodyshots: 40,
    legshots: 5,
    damageDealt: 3190,
    damageReceived: 3420,
  },
  {
    id: 'demo-m-19',
    hoursAgo: 201,
    mapName: 'Ascent',
    agentName: 'Jett',
    won: true,
    roundsWon: 13,
    roundsLost: 8,
    rrDelta: 22,
    kills: 24,
    deaths: 13,
    assists: 4,
    score: 5640,
    headshots: 20,
    bodyshots: 42,
    legshots: 3,
    damageDealt: 3740,
    damageReceived: 2680,
  },
  {
    id: 'demo-m-20',
    hoursAgo: 205,
    mapName: 'Split',
    agentName: 'Cypher',
    won: false,
    roundsWon: 9,
    roundsLost: 13,
    rrDelta: -18,
    kills: 15,
    deaths: 16,
    assists: 6,
    score: 4280,
    headshots: 12,
    bodyshots: 36,
    legshots: 5,
    damageDealt: 2890,
    damageReceived: 3250,
  },
];

function computeTierFromElo(elo: number): { tierId: number; tierName: string; rr: number } {
  const tierId = Math.max(3, Math.min(27, Math.floor(elo / 100) + 3));
  const rr = Math.max(0, elo % 100);
  const names: Record<number, string> = {
    20: 'Diamond 3',
    21: 'Ascendant 1',
    22: 'Ascendant 2',
    23: 'Ascendant 3',
    24: 'Immortal 1',
  };
  return {
    tierId,
    tierName: names[tierId] ?? `Ascendant 2`,
    rr,
  };
}

export function buildDemoAccount(input: {
  name: string;
  tag: string;
  region: Region;
}): AccountProfile {
  const slug = `${input.region}-${input.name.toLowerCase()}-${input.tag.toLowerCase()}`;
  return {
    puuid: `demo-puuid-${slug}`,
    region: input.region,
    platform: 'pc',
    gameName: input.name,
    tagLine: input.tag,
    accountLevel: 184,
    cardSmallUrl: null,
    cardWideUrl: null,
  };
}

function buildDemoRoundStats(seed: FixtureMatchSeed, roundsPlayed: number): MatchRoundStats {
  const vandalKills = Math.max(1, Math.round(seed.kills * 0.52));
  const phantomKills = Math.max(1, Math.round(seed.kills * 0.2));
  const sheriffKills = Math.max(1, Math.round(seed.kills * 0.12));
  const ghostKills = Math.max(1, Math.round(seed.kills * 0.08));
  const remaining = Math.max(0, seed.kills - vandalKills - phantomKills - sheriffKills - ghostKills);
  const weaponKills: Record<string, number> = {
    Vandal: vandalKills,
    Phantom: phantomKills,
    Sheriff: sheriffKills,
    Ghost: ghostKills,
  };
  if (remaining > 0) {
    weaponKills.Operator = remaining;
  }

  return {
    roundsCount: roundsPlayed,
    firstBloods: seed.won ? 3 : 2,
    firstDeaths: seed.won ? 2 : 3,
    kastRounds: Math.min(roundsPlayed, Math.max(1, Math.round(roundsPlayed * (seed.won ? 0.76 : 0.64)))),
    clutchesWon: seed.won ? 1 : 0,
    clutchesAttempted: seed.won ? 2 : 1,
    plants: seed.agentName === 'Omen' || seed.agentName === 'Clove' ? 3 : 1,
    defuses: seed.won ? 1 : 0,
    weaponKills,
  };
}

export function buildDemoDataset(
  account: AccountProfile,
  now: Date = new Date(),
): {
  mmr: MmrSnapshot;
  mmrHistory: MmrEvent[];
  matches: MatchPlayerRecord[];
} {
  // Final current ELO = 1968 (Ascendant 2, 68 RR)
  let runningElo = 1968;
  const mmrHistory: MmrEvent[] = [];
  const matches: MatchPlayerRecord[] = [];

  for (const seed of DEMO_SEEDS) {
    const playedAt = new Date(now.getTime() - seed.hoursAgo * 60 * 60 * 1000).toISOString();
    const tierInfo = computeTierFromElo(runningElo);

    mmrHistory.push({
      matchId: `${account.puuid}-${seed.id}`,
      playedAt,
      seasonId: 'e9a3-demo',
      seasonShort: 'e9a3',
      mapId: null,
      mapName: seed.mapName,
      tierId: tierInfo.tierId,
      tierName: tierInfo.tierName,
      rrAfter: tierInfo.rr,
      eloAfter: runningElo,
      rrDelta: seed.rrDelta,
      refundedRr: 0,
    });

    const roundsPlayed = seed.roundsWon + seed.roundsLost;
    const isDraw = seed.isDraw ?? false;

    matches.push({
      matchId: `${account.puuid}-${seed.id}`,
      puuid: account.puuid,
      region: account.region,
      platform: account.platform as Platform,
      queueId: 'competitive',
      queueName: 'Competitivo',
      seasonId: 'e9a3-demo',
      mapId: null,
      mapName: seed.mapName,
      startedAt: playedAt,
      durationMs: roundsPlayed * 95_000,
      roundsPlayed,
      teamRedRounds: seed.roundsWon,
      teamBlueRounds: seed.roundsLost,
      winningTeam: isDraw ? 'Draw' : seed.won ? 'Red' : 'Blue',
      team: 'Red',
      won: seed.won,
      isDraw,
      isRemake: false,
      agentId: null,
      agentName: seed.agentName,
      agentIconUrl: null,
      tierIdAtMatch: tierInfo.tierId,
      kills: seed.kills,
      deaths: seed.deaths,
      assists: seed.assists,
      score: seed.score,
      headshots: seed.headshots,
      bodyshots: seed.bodyshots,
      legshots: seed.legshots,
      damageDealt: seed.damageDealt,
      damageReceived: seed.damageReceived,
      roundsWon: seed.roundsWon,
      roundsLost: seed.roundsLost,
      partyMembers: DEMO_PARTY_BY_SEED[seed.id] ?? [],
      roundStats: buildDemoRoundStats(seed, roundsPlayed),
    });

    // Step backward in time for previous match ELO
    runningElo -= seed.rrDelta;
  }

  const mmr: MmrSnapshot = {
    currentTierId: 22,
    currentTierName: 'Ascendant 2',
    currentRr: 68,
    currentElo: 1968,
    lastRrChange: DEMO_SEEDS[0]?.rrDelta ?? 24,
    peakTierId: 24,
    peakTierName: 'Immortal 1',
    peakSeasonShort: 'e9a2',
  };

  return { mmr, mmrHistory, matches };
}
