// KvK (Kingdom versus Kingdom) seasons, matches and kingdom info, as saved from kingshot.net
// (kvk_season, kvk_match, kingdom_info). Shared by the server routes and the Kingdom page.
//
// A season's date is its battle day (Saturday, 00:00 UTC). The KvK starts with the preparation
// phase 5 days earlier (Monday 00:00 UTC) and ends when the battle day is over.

const DAY_MS = 24 * 60 * 60 * 1000;
/** Preparation (Monday) starts this many days before the battle day */
export const KVK_PREPARATION_DAYS = 5;

export interface KvkSeason {
  id: number;
  /** Battle day, 00:00 UTC */
  seasonDate: string;
  title: string | null;
  description: string | null;
}

/** One kingdom against another in a season; kingdomB is -1 without an opponent */
export interface KvkMatch {
  id: number;
  seasonId: number;
  kingdomA: number;
  kingdomB: number;
  /** Kingdom that won preparation (null while unknown) */
  prepWinner: number | null;
  /** Kingdom that held the castle after the battle (null while unknown) */
  castleWinner: number | null;
  /** Whether the preparation winner (attacker) took the castle; null until both results are known */
  castleCaptured: boolean | null;
  seasonDate: string | null;
}

/** kingshot.net's Kingdom Tracker info of a kingdom */
export interface KingdomInfo {
  kingdomId: number;
  /** When the kingdom opened (null when kingshot.net doesn't list it) */
  openTime: string | null;
  isExclusive: boolean | null;
  /** Languages of an exclusive kingdom, comma separated; null = all */
  languages: string | null;
}

export const NO_OPPONENT = -1;

export const seasonTitle = (season: Pick<KvkSeason, 'id' | 'title'> | undefined, seasonId: number) =>
  // "KvK #19 (Latest)" -> "KvK #19": "latest" goes stale once saved
  season?.title?.replace(/\s*\(latest\)\s*$/i, '') || `KvK #${seasonId}`;

export const battleDay = (season: Pick<KvkSeason, 'seasonDate'>) => new Date(season.seasonDate);
export const kvkStart = (season: Pick<KvkSeason, 'seasonDate'>) =>
  new Date(battleDay(season).getTime() - KVK_PREPARATION_DAYS * DAY_MS);
export const kvkEnd = (season: Pick<KvkSeason, 'seasonDate'>) => new Date(battleDay(season).getTime() + DAY_MS);

export type KvkPhase = 'upcoming' | 'preparation' | 'battle';

/** The running KvK, or the next one (null when none is scheduled yet) */
export function getCurrentOrNextKvk(
  seasons: KvkSeason[],
  now = new Date(),
): { season: KvkSeason; phase: KvkPhase } | null {
  const next = seasons
    .filter((s) => kvkEnd(s).getTime() > now.getTime())
    .sort((a, b) => battleDay(a).getTime() - battleDay(b).getTime())[0];
  if (!next) return null;
  const phase: KvkPhase =
    now < kvkStart(next) ? 'upcoming' : now < battleDay(next) ? 'preparation' : 'battle';
  return { season: next, phase };
}

/** Whole days and hours from now until `date` (0 when it's passed) */
export function timeUntil(date: Date, now = new Date()): { days: number; hours: number } {
  const ms = Math.max(0, date.getTime() - now.getTime());
  return { days: Math.floor(ms / DAY_MS), hours: Math.floor((ms % DAY_MS) / (60 * 60 * 1000)) };
}

/** Whole days since `date` (UTC) */
export const daysSince = (date: Date, now = new Date()) =>
  Math.max(0, Math.floor((now.getTime() - date.getTime()) / DAY_MS));

/** A match from one kingdom's side */
export interface KvkResult {
  opponent: number | null;
  /** null while unknown */
  prepWon: boolean | null;
  battleWon: boolean | null;
  castle: 'we-captured' | 'they-captured' | 'we-defended' | 'they-defended' | null;
}

export function getKvkResult(match: KvkMatch, kingdomId: number): KvkResult {
  const opponentId = match.kingdomA === kingdomId ? match.kingdomB : match.kingdomA;
  const opponent = opponentId === NO_OPPONENT ? null : opponentId;
  const prepWon = match.prepWinner == null ? null : match.prepWinner === kingdomId;
  const battleWon = match.castleWinner == null ? null : match.castleWinner === kingdomId;
  // The preparation winner attacks; the other kingdom defends its castle
  const castle =
    match.castleCaptured == null || prepWon == null
      ? null
      : match.castleCaptured
        ? prepWon
          ? 'we-captured'
          : 'they-captured'
        : prepWon
          ? 'they-defended'
          : 'we-defended';
  return { opponent, prepWon, battleWon, castle };
}

/** Wins / losses of the matches with a known result */
export function getKvkRecord(matches: KvkMatch[], kingdomId: number) {
  const record = { prep: { won: 0, lost: 0 }, battle: { won: 0, lost: 0 } };
  matches.forEach((match) => {
    const result = getKvkResult(match, kingdomId);
    if (result.opponent == null) return;
    if (result.prepWon != null) record.prep[result.prepWon ? 'won' : 'lost'] += 1;
    if (result.battleWon != null) record.battle[result.battleWon ? 'won' : 'lost'] += 1;
  });
  return record;
}

// ---------------- RULER (King / High King) ----------------

/** A King or High King rules for this long */
export const RULER_TERM_DAYS = 14;
const RULER_TERM_MS = RULER_TERM_DAYS * DAY_MS;

/**
 * Who may rule the kingdom right now:
 *  - king: a player of the kingdom (the usual case)
 *  - highKing: for the first two weeks after a KvK one kingdom won on both preparation and battle,
 *    a High King from the winning kingdom rules both kingdoms; no King can be set in either
 */
export type RulerRule =
  | { kind: 'king' }
  | {
      kind: 'highKing';
      /** Kingdom that won preparation and battle: the High King is one of its players */
      fromKingdom: number;
      /** The other kingdom of the match */
      otherKingdom: number;
      seasonId: number;
      /** End of the High King's term: two weeks after the KvK ended */
      until: string;
    };

export function getRulerRule(matches: KvkMatch[], seasons: KvkSeason[], now = new Date()): RulerRule {
  const seasonsById = new Map(seasons.map((s) => [s.id, s]));
  const match = matches
    .filter((m) => m.kingdomA !== NO_OPPONENT && m.kingdomB !== NO_OPPONENT)
    // One kingdom won both phases
    .filter((m) => m.prepWinner != null && m.prepWinner === m.castleWinner)
    .sort((a, b) => b.seasonId - a.seasonId)
    .find((m) => {
      const season = seasonsById.get(m.seasonId) ?? (m.seasonDate ? { seasonDate: m.seasonDate } : null);
      if (!season) return false;
      return now.getTime() < kvkEnd(season).getTime() + RULER_TERM_MS;
    });
  if (!match || match.prepWinner == null) return { kind: 'king' };

  const season = seasonsById.get(match.seasonId) ?? { seasonDate: match.seasonDate as string };
  const fromKingdom = match.prepWinner;
  return {
    kind: 'highKing',
    fromKingdom,
    otherKingdom: fromKingdom === match.kingdomA ? match.kingdomB : match.kingdomA,
    seasonId: match.seasonId,
    until: new Date(kvkEnd(season).getTime() + RULER_TERM_MS).toISOString(),
  };
}

/** End of a King's term appointed at `from` */
export const kingTermEnd = (from = new Date()) => new Date(from.getTime() + RULER_TERM_MS).toISOString();
