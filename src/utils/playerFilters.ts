import { Player } from '@/types';

/** Table filters for players; each one is ANDed with the others and the search. */

export interface PlayerFilterOption {
  value: string;
  label: string;
  matches: (player: Player) => boolean;
}

const hasRank = (player: Player, ...ranks: string[]) =>
  player.allianceId != null && ranks.includes(player.allianceRank ?? '');

/** Alliance rank: Leadership = the Leader (R5) and the R4s */
export const RANK_FILTERS: PlayerFilterOption[] = [
  { value: 'leadership', label: 'Leadership (R5 and R4s)', matches: (p) => hasRank(p, 'Leader', 'R4') },
  { value: 'leader', label: 'Leader', matches: (p) => hasRank(p, 'Leader') },
  ...(['R4', 'R3', 'R2', 'R1'] as const).map((rank) => ({
    value: rank,
    label: rank,
    matches: (p: Player) => hasRank(p, rank),
  })),
];

const M = 1_000_000;
const powerBetween = (min: number, max: number) => (p: Player) => {
  const power = p.power ?? 0;
  return power >= min && power <= max;
};

/** Power ranges (bounds included) */
export const POWER_FILTERS: PlayerFilterOption[] = [
  { value: 'lt100', label: '< 100.000.000', matches: (p) => (p.power ?? 0) < 100 * M },
  { value: '100-300', label: '100.000.000 - 300.000.000', matches: powerBetween(100 * M, 300 * M) },
  { value: '300-500', label: '300.000.001 - 500.000.000', matches: powerBetween(300 * M + 1, 500 * M) },
  { value: '500-800', label: '500.000.001 - 800.000.000', matches: powerBetween(500 * M + 1, 800 * M) },
  { value: 'gt800', label: '> 800.000.000', matches: (p) => (p.power ?? 0) > 800 * M },
];

/** The option's test, or always true when nothing (or an unknown value) is picked */
export const filterBy = (options: PlayerFilterOption[], value: string) =>
  options.find((option) => option.value === value)?.matches ?? (() => true);
