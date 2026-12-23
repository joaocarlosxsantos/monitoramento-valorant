import { isRemakeMatch } from './metrics';
import type {
  MatchPlayerRecord,
  MmrEvent,
  PartyCategory,
  PartyGroupStat,
  PartyMember,
  PartyMemberPublic,
  PartyStatsSummary,
} from './types';

const MIN_RANKED_MATCHES = 3;
const MAX_GROUPS_PER_CATEGORY = 5;

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function classifyPartyCategory(partySize: number): PartyCategory {
  if (partySize === 2) return 'duo';
  if (partySize === 3) return 'trio';
  return 'squad';
}

function formatMembersSortKey(members: PartyMemberPublic[]): string {
  return members
    .map((m) => `${m.name}#${m.tag}`.toLowerCase())
    .join(',');
}

function comparePartyGroups(a: PartyGroupStat, b: PartyGroupStat): number {
  if (a.isSmallSample !== b.isSmallSample) {
    return a.isSmallSample ? 1 : -1;
  }
  const winRateDiff = (b.winRate ?? -1) - (a.winRate ?? -1);
  if (winRateDiff !== 0) return winRateDiff;
  if (b.matchesCount !== a.matchesCount) return b.matchesCount - a.matchesCount;
  if (b.wins !== a.wins) return b.wins - a.wins;
  return formatMembersSortKey(a.members).localeCompare(formatMembersSortKey(b.members), 'pt-BR');
}

interface MutableGroupBucket {
  category: PartyCategory;
  partySize: number;
  latestMemberInfo: Map<string, PartyMemberPublic>;
  matchesCount: number;
  wins: number;
  losses: number;
  draws: number;
}

export function aggregatePartyStats(input: {
  matches: MatchPlayerRecord[];
  mmrEvents?: MmrEvent[];
}): PartyStatsSummary {
  const rrDeltaByMatchId = new Map<string, number>();
  for (const ev of input.mmrEvents ?? []) {
    rrDeltaByMatchId.set(ev.matchId, ev.rrDelta);
  }

  // Deduplicate by matchId and keep only non-remake competitive matches with known partyMembers.
  const uniqueMatches = new Map<string, MatchPlayerRecord>();
  for (const m of input.matches) {
    if (m.queueId.toLowerCase() !== 'competitive') continue;
    if (m.partyMembers === null) continue;
    if (isRemakeMatch(m, rrDeltaByMatchId.get(m.matchId))) continue;
    if (!uniqueMatches.has(m.matchId)) {
      uniqueMatches.set(m.matchId, m);
    }
  }

  // Newest first so the first non-empty name/tag seen per teammate PUUID is the most recent.
  const analyzed = Array.from(uniqueMatches.values()).sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
  );

  let soloMatchesCount = 0;
  const buckets = new Map<string, MutableGroupBucket>();

  for (const match of analyzed) {
    const rawMembers = match.partyMembers ?? [];
    const dedupedTeammates = new Map<string, PartyMember>();
    for (const tm of rawMembers) {
      const key = tm.puuid.trim().toLowerCase();
      if (!key || dedupedTeammates.has(key)) continue;
      dedupedTeammates.set(key, tm);
    }

    if (dedupedTeammates.size === 0) {
      soloMatchesCount += 1;
      continue;
    }

    const sortedPuuids = Array.from(dedupedTeammates.keys()).sort();
    const groupKey = sortedPuuids.join('|');
    const partySize = sortedPuuids.length + 1;
    const category = classifyPartyCategory(partySize);

    let bucket = buckets.get(groupKey);
    if (!bucket) {
      bucket = {
        category,
        partySize,
        latestMemberInfo: new Map<string, PartyMemberPublic>(),
        matchesCount: 0,
        wins: 0,
        losses: 0,
        draws: 0,
      };
      buckets.set(groupKey, bucket);
    }

    for (const [puuidLower, tm] of dedupedTeammates.entries()) {
      const existing = bucket.latestMemberInfo.get(puuidLower);
      const name = tm.name.trim();
      const tag = tm.tag.trim();
      if (!existing) {
        bucket.latestMemberInfo.set(puuidLower, { name, tag });
      } else if (!existing.name && name) {
        bucket.latestMemberInfo.set(puuidLower, { name, tag: tag || existing.tag });
      }
    }

    bucket.matchesCount += 1;
    if (match.isDraw) {
      bucket.draws += 1;
    } else if (match.won) {
      bucket.wins += 1;
    } else {
      bucket.losses += 1;
    }
  }

  const duos: PartyGroupStat[] = [];
  const trios: PartyGroupStat[] = [];
  const squads: PartyGroupStat[] = [];

  for (const bucket of buckets.values()) {
    const decided = bucket.wins + bucket.losses;
    const winRate = decided > 0 ? roundTo((bucket.wins / decided) * 100, 1) : null;
    const members: PartyMemberPublic[] = Array.from(bucket.latestMemberInfo.values())
      .map((m) => ({
        name: m.name || 'Desconhecido',
        tag: m.tag,
      }))
      .sort((a, b) =>
        `${a.name}#${a.tag}`.localeCompare(`${b.name}#${b.tag}`, 'pt-BR', { sensitivity: 'base' }),
      );

    const stat: PartyGroupStat = {
      category: bucket.category,
      partySize: bucket.partySize,
      members,
      matchesCount: bucket.matchesCount,
      wins: bucket.wins,
      losses: bucket.losses,
      draws: bucket.draws,
      winRate,
      isSmallSample: bucket.matchesCount < MIN_RANKED_MATCHES,
    };

    if (stat.category === 'duo') {
      duos.push(stat);
    } else if (stat.category === 'trio') {
      trios.push(stat);
    } else {
      squads.push(stat);
    }
  }

  return {
    analyzedMatchesCount: analyzed.length,
    soloMatchesCount,
    duos: duos.sort(comparePartyGroups).slice(0, MAX_GROUPS_PER_CATEGORY),
    trios: trios.sort(comparePartyGroups).slice(0, MAX_GROUPS_PER_CATEGORY),
    squads: squads.sort(comparePartyGroups).slice(0, MAX_GROUPS_PER_CATEGORY),
  };
}
