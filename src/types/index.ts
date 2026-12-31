import type { JailTrial } from '@/utils/jailTrials';
import type { TriColor } from '@/utils/triAllianceColors';
import type { LegionStats } from '@/utils/eventStats';

export interface Kingdom {
  id: number;
  /** player.id of the King (a player of this kingdom); has the King features via a King key */
  kingPlayerId?: number | null;
  /** player.id of the High King (from the kingdom that won the last KvK on both phases); no extra permissions */
  highKingPlayerId?: number | null;
  /** End of the King's / High King's two-week term */
  rulerUntil?: string | null;
  created_at?: string;
}

/** One offender in the kingdom Jail (kingdom_jail): one player per trial, at most six */
export interface JailEntry {
  id: number;
  kingdomId: number;
  playerId: number; // player.id
  trial: JailTrial;
  created_at?: string;
}

export interface Alliance {
  id: number;
  name: string;
  nameTag: string;
  description?: string | null;
  allianceImageUrl?: string | null;
  kingdomId: number;
  /** Game's alliance id (MightPulse aid): stays the same when the tag / name change */
  gameAllianceId?: number | null;
  /** Rank by power in the kingdom (1 = strongest), from the game */
  powerRank?: number | null;
  /** Leader's in-game player id (player.playerId) */
  leaderPlayerId?: string | number | null;
  /** Last pull from MightPulse (Add / Update Alliance); limited to one per cooldown */
  gameSyncedAt?: string | null;
  created_at?: string;
}

export interface Player {
  id: string; // player.id (a bigint in the database, compare as String(id))
  playerId: string;
  name: string;
  aliasName: string;
  swordlandPower: number;
  trialliancePower: number;
  power: number;
  allianceId?: string | null; // Set to NULL when removing from alliance
  level?: number;
  levelRendered?: string;
  levelRenderedDetailed?: string;
  levelImage?: string;
  profilePhoto?: string;
  marchSize?: number;
  numberOfMarches?: number;
  /** Rank in the alliance from the game: 'Leader', 'R4', 'R3', 'R2', 'R1' */
  allianceRank?: string | null;
  /** Total kills, from the game */
  kills?: number | null;
  /** Mystic Trial score, typed in (the game API doesn't have it); null when unknown */
  mysticTrialScore?: number | null;
  kingdomId: number;
  created_at?: string;
  updated_at?: string;
}

export interface Legion {
  none: Player[];
  legion1: Player[];
  legion2: Player[];
  substituteLegion1: Player[];
  substituteLegion2: Player[];
}

export interface AllianceLegion {
  none: Player[];
  legion1: Player[];
  legion2: Player[];
}

// Event Management Types
export type EventType = 'swordland' | 'tri-alliance';
export type EventStatus = 'not-started' | 'ongoing' | 'completed';
/** Swordland variant: standard (own alliance) or SSL - Swordland Summit League (whole kingdom) */
export type EventVariant = 'standard' | 'sls';

export interface AllianceEvent {
  id?: number;
  allianceId: number;
  eventId: number;
  startsAt?: string;
  rules?: string;
  status: EventStatus;
  /** Missing on rows created before the eventVariant column existed -> standard */
  eventVariant?: EventVariant;
  /** Plain-text note of the event's creator */
  notes?: string | null;
  /** Legacy JSON of the assignments: only read by the migration, players live in event_player */
  assignments?: string | null;
  /** Swordland: power the assignments are built from */
  powerMode?: 'swordland' | 'power' | null;
  /** Legion start times (UTC), e.g. "14:00"; the weekday comes from startsAt */
  legion1StartTime?: string | null;
  legion2StartTime?: string | null;
  /** "win" | "lose" (Swordland) or "1st" | "2nd" | "3rd" (Tri Alliance) */
  legion1Result?: string | null;
  legion2Result?: string | null;
  /** Tri Alliance: our color in each legion's battle */
  legion1Color?: TriColor | null;
  legion2Color?: TriColor | null;
  /** player.id of each legion's MVP */
  legion1Mvp?: string | null;
  legion2Mvp?: string | null;
  /** Swordland: player.id of each legion's Control / Loot / Gathering / KO MVP */
  legion1ControlMvp?: string | null;
  legion1LootMvp?: string | null;
  legion1GatheringMvp?: string | null;
  legion1KoMvp?: string | null;
  legion2ControlMvp?: string | null;
  legion2LootMvp?: string | null;
  legion2GatheringMvp?: string | null;
  legion2KoMvp?: string | null;
  /** Player stats of each legion's battle (totals + MVPs), see eventStats */
  legion1Stats?: LegionStats | null;
  legion2Stats?: LegionStats | null;
  /** SSL: the season (swordland_season.id) this event belongs to */
  seasonId?: number | null;
  /** Embedded count of event_player rows (when selected) */
  event_player?: { count: number }[];
  createdAt?: string;
  updatedAt?: string;
}

/** One player in one event (event_player): the saved assignments of an event */
export interface EventPlayer {
  id?: number;
  /** player.id (bigint, arrives as a number); null once the player was deleted */
  playerId: number | string | null;
  /** Name when the player was added (shown after the player is deleted) */
  playerName?: string | null;
  alliance_event_id: number;
  /** The player's alliance / kingdom when added to the event - never overwritten */
  playerAllianceId?: number | null;
  playerKingdomId?: number | null;
  legion: LegionResultKey;
  isSubstitute: boolean;
  /** Swordland building / Tri Alliance team */
  position: string | null;
  positionRole: 'leader' | 'support' | 'offense' | null;
  powerAtEvent: number | null;
  powerType: 'swordland' | 'power' | 'tri_alliance' | null;
  /** Points */
  score: number | null;
  /** Completed events: score > 0 */
  didShowUp: boolean | null;
  /** Completed events: +10 showed up, -10 assigned but no-show, +5 substitute showed up, 0 substitute no-show */
  reliability?: number | null;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

/** An alliance a legion fights in a Swordland (1 per legion) / Tri Alliance (2 per legion) event */
export interface EventOpponent {
  id: number;
  alliance_event_id: number;
  legion: LegionResultKey;
  /** Server (kingdom) of the opponent */
  kingdomId: number;
  /** Tag as entered (case-sensitive) */
  allianceTag: string;
  /** The opponent's alliance in the app (imported from the game); null once it was deleted */
  allianceId: number | null;
  registeredCombatants: number;
  /** 0 - 20 */
  registeredSubstitutes: number;
  /** Tri Alliance: the opponent's color in the battle (decides which side fights whom) */
  color?: TriColor | null;
  /** Tri Alliance: the opponent's final place once the event is completed */
  place?: TriAlliancePlace | null;
  /** Which of the opponent's own legions we fought (null when not set) */
  opponentLegion?: LegionResultKey | null;
  createdAt?: string;
  updatedAt?: string;
}

/** A season of SSL (Swordland Summit League) events of one alliance */
export interface SwordlandSeason {
  id: number;
  allianceId: number;
  name: string;
  createdAt?: string;
}

// Assignment structure for storing legion assignments
export interface PlayerAssignment {
  playerId: string;
  legion: string; // 'legion1', 'legion2', 'building1', 'building2', etc.
  name: string;
  power: number;
  triAlliancePower?: number;
  swordlandPower?: number;
  /** Total power (Swordland saves Swordland power in `power`) */
  totalPower?: number;
  /** Swordland building / Tri Alliance team when saved */
  position?: string;
  positionRole?: 'leader' | 'support' | 'offense';
  points?: number;
}

// Results of a completed event (editor state): legion result/MVP live on alliance_event,
// the points on event_player
export type LegionResultKey = 'legion_1' | 'legion_2';

/** Final place in a Tri Alliance battle */
export type TriAlliancePlace = '1st' | '2nd' | '3rd';
export const TRI_ALLIANCE_PLACES: { value: TriAlliancePlace; label: string }[] = [
  { value: '1st', label: '1st place' },
  { value: '2nd', label: '2nd place' },
  { value: '3rd', label: '3rd place' },
];

/** Swordland MVP awards (one player per type and legion, losers included) */
export type SwordlandMvpType = 'control' | 'loot' | 'gathering' | 'ko';
export type SwordlandMvps = Partial<Record<SwordlandMvpType, string>>;

export interface LegionResult {
  status: string | null; // "win" | "lose" (Swordland) or "1st" | "2nd" | "3rd" (Tri Alliance)
  mvp: string | null; // player id (Tri Alliance; older Swordland events)
  /** Swordland: player id per MVP type */
  mvps?: SwordlandMvps;
  /** Player stats of the battle (totals + MVPs) */
  stats?: LegionStats;
  players_points: Record<string, number>[]; // [{ [playerId]: points }]
}

export type EventResults = Record<LegionResultKey, LegionResult>;

export interface EventAssignments {
  eventType: EventType;
  eventId?: number;
  assignments: PlayerAssignment[];
  createdAt?: string;
  updatedAt?: string;
}

export interface BuildingAssignment {
  leader: Player | null;
  support: Player[];
  manual: boolean;
}
export interface LegionBuildingData {
  buildings: Record<string, BuildingAssignment>;
  substitutes: Player[];
}

// Gift codes
export type GiftCodeStatus = 'active' | 'inactive';

/** `count` x `amount` of an in-game item (e.g. 100 x 1000 wood, 20 x 5 min speedup). See utils/items. */
export interface ItemQuantity {
  item: string; // item slug, e.g. "gem", "general-speedup" (public/images/items/<slug>.webp)
  count: number;
  amount?: number;
}

/** What a gift code gives, as listed on kingshot.net */
export type GiftCodeReward = { kind: 'items'; items: ItemQuantity[] } | { kind: 'text'; text: string };

export interface GiftCode {
  id: number;
  code: string;
  status: GiftCodeStatus;
  expires_at: string | null;
  reward?: GiftCodeReward | null; // null = not listed yet
  created_at?: string;
  updated_at?: string;
}

export interface GiftCodeRedemption {
  id: number;
  giftCodeId: number;
  playerId: number; // player.id (NOT the in-game player.playerId)
  status: 'redeemed' | null;
  reason: string | null;
  redeemed_at: string | null;
  last_attempt_at: string | null;
  created_at?: string;
  updated_at?: string;
}

/** Result of redeeming one code for one player (see /api/gift-codes/redemptions) */
export interface GiftCodeRedeemResult {
  giftCodeId: number;
  outcome: 'redeemed' | 'failed' | 'retry';
  reason: string | null; // e.g. RECEIVED, TIME_ERROR, CDK_NOT_FOUND, RATE_LIMITED
}
