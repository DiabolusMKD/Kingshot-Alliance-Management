import { AllianceEvent, EventPlayer, LegionResultKey } from '@/types';
import { getEventMvps, getMvpTypeLabel, getPlayerMvpTypes } from './swordlandMvps';
import { getRowReliability, RELIABILITY_POINTS } from './reliability';

// ---------------- SSL season statistics ----------------
// One entry per player of the season's roster (registered players, also the ones who never played),
// with what they did in each match: points, substitute / no-show / not assigned, MVPs.

/** A player's part in one match of the season */
export type SeasonMatchEntry =
  /** In the completed match (assigned or substitute) */
  | {
      kind: 'played';
      legion: LegionResultKey;
      isSubstitute: boolean;
      score: number;
      /** e.g. ["Control MVP", "KO MVP"] (older events: ["MVP"]) */
      mvps: string[];
    }
  /** Not in this completed match at all */
  | { kind: 'not-assigned' }
  /** The match isn't completed yet */
  | { kind: 'pending' };

export interface SeasonPlayerStats {
  playerId: string;
  name: string;
  /** Legion they registered for the season in */
  legion: LegionResultKey;
  /** One entry per match of the season, in match order */
  matches: SeasonMatchEntry[];
  /** Completed matches they were assigned to a building in (substitutes not counted) */
  assigned: number;
  /** Completed matches they scored in (assigned or substitute) */
  showedUp: number;
  /** Assigned but scored 0 */
  noShows: number;
  /** Completed matches they were a substitute in */
  substitutes: number;
  /** Completed matches they weren't in at all */
  notAssigned: number;
  /** Points summed over the completed matches */
  totalScore: number;
  /** Average points of the matches they showed up in (0 when none) */
  averageScore: number;
  /** Best match's points (0 when none) */
  bestScore: number;
  /** MVP awards won over the season */
  mvps: number;
  /** MVP label -> times won, e.g. "KO MVP" -> 2 */
  mvpCounts: Map<string, number>;
  /** Reliability points over the completed matches */
  reliability: number;
}

/** MVP awards of a player in a legion of an event: older events' single MVP, or the Swordland types */
function getMvpLabels(event: AllianceEvent, legion: LegionResultKey, playerId: string): string[] {
  const legacy = legion === 'legion_1' ? event.legion1Mvp : event.legion2Mvp;
  return [
    ...(legacy != null && String(legacy) === playerId ? ['MVP'] : []),
    ...getPlayerMvpTypes(getEventMvps(event, legion), playerId).map(getMvpTypeLabel),
  ];
}

/**
 * Statistics of every registered player of a season.
 * `matches` are the season's matches in order (completed or not), `rows` the event_player rows of its
 * completed ones, `roster` who registered (player.id -> legion), `names` current names by player.id
 * (roster players without one were deleted and are left out).
 */
export function summarizeSeason(
  matches: AllianceEvent[],
  rows: EventPlayer[],
  roster: Map<string, LegionResultKey>,
  names: Map<string, string>
): SeasonPlayerStats[] {
  const matchIndex = new Map(matches.map((m, index) => [m.id, index]));
  const isCompleted = (match: AllianceEvent) => match.status === 'completed';

  const byPlayer = new Map<string, SeasonPlayerStats>();
  roster.forEach((legion, playerId) => {
    const name = names.get(playerId);
    if (name == null) return;
    byPlayer.set(playerId, {
      playerId,
      name,
      legion,
      matches: matches.map((m): SeasonMatchEntry => (isCompleted(m) ? { kind: 'not-assigned' } : { kind: 'pending' })),
      assigned: 0,
      showedUp: 0,
      noShows: 0,
      substitutes: 0,
      notAssigned: 0,
      totalScore: 0,
      averageScore: 0,
      bestScore: 0,
      mvps: 0,
      mvpCounts: new Map(),
      reliability: 0,
    });
  });

  rows.forEach((row) => {
    const entry = row.playerId != null ? byPlayer.get(String(row.playerId)) : undefined;
    const index = matchIndex.get(row.alliance_event_id);
    if (!entry || index == null || !isCompleted(matches[index])) return;

    const score = row.score ?? 0;
    const mvps = getMvpLabels(matches[index], row.legion, entry.playerId);
    entry.matches[index] = { kind: 'played', legion: row.legion, isSubstitute: row.isSubstitute, score, mvps };

    if (row.isSubstitute) entry.substitutes += 1;
    else {
      entry.assigned += 1;
      if (score <= 0) entry.noShows += 1;
    }
    if (score > 0) entry.showedUp += 1;
    entry.bestScore = Math.max(entry.bestScore, score);
    entry.totalScore += score;
    entry.reliability += getRowReliability(row);
    entry.mvps += mvps.length;
    mvps.forEach((label) => entry.mvpCounts.set(label, (entry.mvpCounts.get(label) ?? 0) + 1));
  });

  // Registered players missing from a completed match lose reliability points (as in Player Reliability)
  byPlayer.forEach((entry) => {
    entry.notAssigned = entry.matches.filter((m) => m.kind === 'not-assigned').length;
    entry.reliability += entry.notAssigned * RELIABILITY_POINTS.seasonNotAssigned;
    entry.averageScore = entry.showedUp > 0 ? Math.round(entry.totalScore / entry.showedUp) : 0;
  });

  return [...byPlayer.values()];
}
