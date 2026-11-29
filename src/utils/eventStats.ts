import { formatCompactPower, formatNumbers } from './formatNumbers';

// Player stats of a completed Tri Alliance battle (one set per legion), as the game
// shows them after the battle: a total and the player with the most (MVP), e.g.
// Total Energy Used 45.4M · MVP Diabolus: 2.9M

export const EVENT_STATS = [
  { key: 'energyUsed', label: 'Total Energy Used', compact: true },
  { key: 'enemySquadsDefeated', label: 'Enemy Squads Defeated', compact: false },
  { key: 'occupiedBuildings', label: 'Occupied Buildings', compact: false },
  { key: 'battleSpeedups', label: 'Total Battle Speedups Used', compact: false },
  { key: 'marchAccelerator1', label: 'Total March Accelerator I Used', compact: false },
  { key: 'marchAccelerator2', label: 'Total March Accelerator II Used', compact: false },
  { key: 'retreats', label: 'Total Retreats', compact: false },
  { key: 'advances', label: 'Total Advances', compact: false },
] as const;

export type EventStatKey = (typeof EVENT_STATS)[number]['key'];

/** One stat of a legion: the total and its MVP (player.id) with their value */
export interface EventStat {
  total: number | null;
  mvp: string | null;
  mvpValue: number | null;
}

/** Saved stats of a legion (alliance_event.legion1Stats / legion2Stats); only stats with a value */
export type LegionStats = Partial<Record<EventStatKey, EventStat>>;

/** Editor state of a stat: inputs kept as strings until save */
export interface EventStatInput {
  total: string;
  mvp: string | null;
  mvpValue: string;
}
export type LegionStatsInput = Record<EventStatKey, EventStatInput>;

const UNITS: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 };

/**
 * "45.4M" / "45,4M" / "2.9m" / "1,233" / "1 233" -> number; null when empty or not a number.
 * With a K/M/B suffix the comma is a decimal mark, without it a thousands separator.
 */
export function parseStatNumber(raw: string): number | null {
  const text = raw.trim().replace(/\s/g, '');
  if (!text) return null;
  const match = /^(\d+(?:[.,]\d+)?)([kmb])?$/i.exec(text) ?? /^(\d{1,3}(?:,\d{3})+)$/.exec(text);
  if (!match) return null;
  const [, number, unit] = match;
  const value = unit ? Number(number.replace(',', '.')) * UNITS[unit.toLowerCase()] : Number(number.replace(/,/g, ''));
  return Number.isFinite(value) ? Math.round(value) : null;
}

export const formatStatValue = (key: EventStatKey, value: number): string =>
  EVENT_STATS.find((s) => s.key === key)?.compact ? formatCompactPower(value) : formatNumbers(value);

/** A saved value back as an input string (compact stats as e.g. "45.4M") */
const toInput = (key: EventStatKey, value: number | null | undefined): string => {
  if (value == null) return '';
  return EVENT_STATS.find((s) => s.key === key)?.compact
    ? formatCompactPower(value).replace(',', '.')
    : String(value);
};

export const toStatsInput = (stats: LegionStats | null | undefined): LegionStatsInput =>
  Object.fromEntries(
    EVENT_STATS.map(({ key }) => [
      key,
      {
        total: toInput(key, stats?.[key]?.total),
        mvp: stats?.[key]?.mvp != null ? String(stats[key]!.mvp) : null,
        mvpValue: toInput(key, stats?.[key]?.mvpValue),
      },
    ]),
  ) as LegionStatsInput;

/** The editor's inputs as saved stats; an MVP who isn't in the legion (any more) is dropped */
export function buildLegionStats(input: LegionStatsInput, memberIds: Set<string>): LegionStats {
  const stats: LegionStats = {};
  EVENT_STATS.forEach(({ key }) => {
    const entry = input[key];
    const mvp = entry.mvp != null && memberIds.has(String(entry.mvp)) ? String(entry.mvp) : null;
    const stat: EventStat = {
      total: parseStatNumber(entry.total),
      mvp,
      mvpValue: mvp ? parseStatNumber(entry.mvpValue) : null,
    };
    if (stat.total !== null || stat.mvp !== null) stats[key] = stat;
  });
  return stats;
}

export const hasStats = (stats: LegionStats | null | undefined) => !!stats && Object.keys(stats).length > 0;

/** A saved jsonb value as stats (anything else as none) */
export const toLegionStats = (value: unknown): LegionStats | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as LegionStats) : null;
