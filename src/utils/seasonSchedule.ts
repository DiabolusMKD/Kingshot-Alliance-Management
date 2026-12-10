import { AllianceEvent } from '@/types';

// ---------------- SSL season schedule ----------------
// A season has up to 6 matches, one per week: matches 1-5 on Sunday, the 6th on Friday.

export const SEASON_MAX_MATCHES = 6;

const DAY_MS = 24 * 60 * 60 * 1000;
/** From the 1st match (Sunday) to the 6th (Friday of the 6th week): 5 weeks - 2 days */
const SEASON_LENGTH_DAYS = 5 * 7 - 2;

const startTime = (event: AllianceEvent) => (event.startsAt ? new Date(event.startsAt).getTime() : Infinity);

/** The season's matches, first to last */
export function getSeasonMatches(events: AllianceEvent[], seasonId: number): AllianceEvent[] {
  return events.filter((e) => e.seasonId === seasonId).sort((a, b) => startTime(a) - startTime(b));
}

export const isSeasonFull = (events: AllianceEvent[], seasonId: number) =>
  events.filter((e) => e.seasonId === seasonId).length >= SEASON_MAX_MATCHES;

/**
 * Start (1st match) and end (6th match, the Friday 5 weeks later) of a season, known as soon as
 * its first match is scheduled. A first match that isn't on a Sunday counts from the Sunday after it.
 */
export function getSeasonDateRange(
  events: AllianceEvent[],
  seasonId: number,
): { start: Date; end: Date } | null {
  const first = getSeasonMatches(events, seasonId).find((e) => e.startsAt);
  if (!first?.startsAt) return null;
  const start = new Date(first.startsAt);
  if (Number.isNaN(start.getTime())) return null;
  const daysToSunday = (7 - start.getUTCDay()) % 7;
  const end = new Date(start.getTime() + (daysToSunday + SEASON_LENGTH_DAYS) * DAY_MS);
  return { start, end };
}

const formatDay = (date: Date) =>
  date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** "Season Dec 6, 2026 - Jan 8, 2027" (falls back to the season's name without a dated match) */
export function formatSeasonTitle(events: AllianceEvent[], seasonId: number, fallback = 'Season'): string {
  const range = getSeasonDateRange(events, seasonId);
  return range ? `Season ${formatDay(range.start)} - ${formatDay(range.end)}` : fallback;
}
