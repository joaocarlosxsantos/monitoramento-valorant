import { z } from 'zod';

export const HenrikAccountResponseSchema = z.object({
  status: z.number().optional(),
  data: z.object({
    puuid: z.string().min(1),
    region: z.string().min(1),
    account_level: z.number().int().nullable().optional(),
    name: z.string().min(1),
    tag: z.string().min(1),
    card: z
      .object({
        small: z.string().nullable().optional(),
        large: z.string().nullable().optional(),
        wide: z.string().nullable().optional(),
      })
      .nullable()
      .optional(),
  }),
});

export const HenrikMmrV3ResponseSchema = z.object({
  status: z.number().optional(),
  data: z.object({
    current: z
      .object({
        tier: z
          .object({
            id: z.number().int(),
            name: z.string(),
          })
          .optional(),
        rr: z.number().int().optional(),
        last_change: z.number().int().optional(),
        elo: z.number().int().optional(),
      })
      .nullable()
      .optional(),
    peak: z
      .object({
        season: z
          .object({
            id: z.string().optional(),
            short: z.string().optional(),
          })
          .nullable()
          .optional(),
        tier: z
          .object({
            id: z.number().int(),
            name: z.string(),
          })
          .nullable()
          .optional(),
      })
      .nullable()
      .optional(),
  }),
});

const HenrikMmrHistoryItemSchema = z.object({
  match_id: z.string().min(1),
  tier: z.object({
    id: z.number().int(),
    name: z.string(),
  }),
  map: z
    .object({
      id: z.string().nullable().optional(),
      name: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  season: z
    .object({
      id: z.string().nullable().optional(),
      short: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  ranking_in_tier: z.number().int().optional(),
  rr: z.number().int().optional(),
  last_change: z.number().int().optional(),
  mmr_change_to_last_game: z.number().int().optional(),
  elo: z.number().int(),
  refunded_rr: z.number().int().optional(),
  date: z.string().optional(),
  date_raw: z.number().optional(),
});

export const HenrikMmrHistoryV2ResponseSchema = z.object({
  status: z.number().optional(),
  data: z
    .union([
      z.array(HenrikMmrHistoryItemSchema),
      z.object({
        history: z.array(HenrikMmrHistoryItemSchema),
      }),
    ]),
});

const HenrikStoredMmrHistoryItemSchema = z.object({
  match_id: z.string().min(1),
  tier: z.object({
    id: z.number().int(),
    name: z.string(),
  }),
  map: z
    .object({
      id: z.string().nullable().optional(),
      name: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  season: z
    .object({
      id: z.string().nullable().optional(),
      short: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  ranking_in_tier: z.number().int().nullable().optional(),
  rr: z.number().int().nullable().optional(),
  last_change: z.number().int().nullable().optional(),
  mmr_change_to_last_game: z.number().int().nullable().optional(),
  elo: z.number().int(),
  refunded_rr: z.number().int().nullable().optional(),
  was_derank_protected: z.boolean().nullable().optional(),
  date: z.string().nullable().optional(),
  date_raw: z.number().nullable().optional(),
});

export const HenrikStoredMmrHistoryV2ResponseSchema = z.object({
  status: z.number().optional(),
  data: z.union([
    z.array(HenrikStoredMmrHistoryItemSchema),
    z.object({
      history: z.array(HenrikStoredMmrHistoryItemSchema),
    }),
  ]),
});

const HenrikMatchPlayerV4Schema = z.object({
  puuid: z.string().min(1),
  name: z.string().nullish(),
  tag: z.string().nullish(),
  party_id: z.string().nullish(),
  team_id: z.string().min(1),
  agent: z
    .object({
      id: z.string().nullable().optional(),
      name: z.string().min(1),
    })
    .optional(),
  character: z.string().optional(),
  tier: z
    .object({
      id: z.number().int(),
      name: z.string().optional(),
    })
    .nullable()
    .optional(),
  stats: z.object({
    score: z.number().int().default(0),
    kills: z.number().int().default(0),
    deaths: z.number().int().default(0),
    assists: z.number().int().default(0),
    headshots: z.number().int().default(0),
    bodyshots: z.number().int().default(0),
    legshots: z.number().int().default(0),
    damage: z
      .object({
        dealt: z.number().int().default(0),
        received: z.number().int().default(0),
      })
      .optional(),
  }),
});

const HenrikMatchTeamV4Schema = z.object({
  team_id: z.string(),
  rounds: z.object({
    won: z.number().int(),
    lost: z.number().int(),
  }),
  won: z.boolean(),
});

const HenrikMatchKillPlayerV4Schema = z.object({
  puuid: z.string().nullish(),
  team: z.string().nullish(),
});

const HenrikMatchKillV4Schema = z.object({
  round: z.number().int().nullish(),
  time_in_round_in_ms: z.number().nullish(),
  killer: HenrikMatchKillPlayerV4Schema.nullish(),
  victim: HenrikMatchKillPlayerV4Schema.nullish(),
  assistants: z
    .array(
      z.object({
        puuid: z.string().nullish(),
      }),
    )
    .nullish(),
  weapon: z
    .object({
      id: z.string().nullish(),
      name: z.string().nullish(),
      type: z.string().nullish(),
    })
    .nullish(),
});

const HenrikMatchRoundPlayerRefV4Schema = z.object({
  player: z
    .object({
      puuid: z.string().nullish(),
    })
    .nullish(),
});

const HenrikMatchRoundV4Schema = z.object({
  id: z.number().int().nullish(),
  winning_team: z.string().nullish(),
  result: z.string().nullish(),
  end_type: z.string().nullish(),
  round_result: z.string().nullish(),
  plant: HenrikMatchRoundPlayerRefV4Schema.nullish(),
  defuse: HenrikMatchRoundPlayerRefV4Schema.nullish(),
  stats: z.array(HenrikMatchRoundPlayerRefV4Schema).nullish(),
});

const HenrikMatchItemV4Schema = z.object({
  metadata: z.object({
    match_id: z.string().min(1),
    map: z.object({
      id: z.string().nullable().optional(),
      name: z.string().min(1),
    }),
    game_length_in_ms: z.number().int().default(0),
    started_at: z.string().min(1),
    is_completed: z.boolean().optional().default(true),
    queue: z.object({
      id: z.string().min(1),
      name: z.string().nullable().optional(),
    }),
    season: z
      .object({
        id: z.string().nullable().optional(),
        short: z.string().nullable().optional(),
      })
      .nullable()
      .optional(),
    platform: z.string().optional(),
    region: z.string().optional(),
  }),
  players: z.array(HenrikMatchPlayerV4Schema),
  teams: z.array(HenrikMatchTeamV4Schema).optional().default([]),
  kills: z.array(HenrikMatchKillV4Schema).optional().default([]),
  rounds: z.array(HenrikMatchRoundV4Schema).optional().default([]),
});

export const HenrikMatchesV4ResponseSchema = z.object({
  status: z.number().optional(),
  data: z.array(HenrikMatchItemV4Schema),
});

const HenrikMatchDetailEconomyMetricSchema = z
  .object({
    overall: z.number().nullish().catch(undefined),
    average: z.number().nullish().catch(undefined),
  })
  .nullish()
  .catch(undefined);

const HenrikMatchDetailPlayerEconomySchema = z
  .object({
    spent: HenrikMatchDetailEconomyMetricSchema,
    loadout_value: HenrikMatchDetailEconomyMetricSchema,
    remaining: HenrikMatchDetailEconomyMetricSchema,
  })
  .nullish()
  .catch(undefined);

const HenrikMatchDetailPlayerV4Schema = HenrikMatchPlayerV4Schema.extend({
  economy: HenrikMatchDetailPlayerEconomySchema,
});

const HenrikMatchDetailRoundActorSchema = z
  .object({
    puuid: z.string().nullish().catch(undefined),
    name: z.string().nullish().catch(undefined),
    tag: z.string().nullish().catch(undefined),
    team: z.string().nullish().catch(undefined),
  })
  .nullish()
  .catch(undefined);

const HenrikMatchDetailRoundPlantV4Schema = z
  .object({
    player: HenrikMatchDetailRoundActorSchema,
    site: z.string().nullish().catch(undefined),
  })
  .nullish()
  .catch(undefined);

const HenrikMatchDetailRoundDefuseV4Schema = z
  .object({
    player: HenrikMatchDetailRoundActorSchema,
  })
  .nullish()
  .catch(undefined);

const HenrikMatchDetailRoundStatEconomySchema = z
  .object({
    loadout_value: z.number().nullish().catch(undefined),
    remaining: z.number().nullish().catch(undefined),
    spent: z.number().nullish().catch(undefined),
  })
  .nullish()
  .catch(undefined);

const HenrikMatchDetailRoundStatV4Schema = z.object({
  player: z
    .object({
      puuid: z.string().nullish().catch(undefined),
    })
    .nullish()
    .catch(undefined),
  economy: HenrikMatchDetailRoundStatEconomySchema,
});

const HenrikMatchDetailRoundV4Schema = HenrikMatchRoundV4Schema.extend({
  end_type: z.string().nullish().catch(undefined),
  round_result: z.string().nullish().catch(undefined),
  plant: HenrikMatchDetailRoundPlantV4Schema,
  defuse: HenrikMatchDetailRoundDefuseV4Schema,
  stats: z.array(HenrikMatchDetailRoundStatV4Schema).nullish().catch(undefined),
});

const HenrikMatchDetailItemV4Schema = HenrikMatchItemV4Schema.extend({
  players: z.array(HenrikMatchDetailPlayerV4Schema).optional().default([]),
  rounds: z.array(HenrikMatchDetailRoundV4Schema).optional().default([]),
});

export const HenrikMatchV4ResponseSchema = z.object({
  status: z.number().optional(),
  data: HenrikMatchDetailItemV4Schema,
});

export type HenrikAccountPayload = z.infer<typeof HenrikAccountResponseSchema>;
export type HenrikMmrV3Payload = z.infer<typeof HenrikMmrV3ResponseSchema>;
export type HenrikMmrHistoryV2Payload = z.infer<typeof HenrikMmrHistoryV2ResponseSchema>;
export type HenrikStoredMmrHistoryV2Payload = z.infer<typeof HenrikStoredMmrHistoryV2ResponseSchema>;
export type HenrikMatchesV4Payload = z.infer<typeof HenrikMatchesV4ResponseSchema>;
export type HenrikMatchV4Payload = z.infer<typeof HenrikMatchV4ResponseSchema>;
