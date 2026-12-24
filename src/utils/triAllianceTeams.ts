import { Player, PlayerAssignment } from '@/types';

// Tri-Alliance teams of a legion: 4 teams, each with offense and support players

export const TEAM_LABELS = [
  'Team 1 (Right outer)',
  'Team 2 (Right inner)',
  'Team 3 (Left outer)',
  'Team 4 (Left inner)',
];
// Distribution order by power rank: outer teams first, right before left
export const DISTRIBUTION_ORDER = [0, 2, 1, 3];

/**
 * Team layout of a legion: where the strongest teams stand. An order maps each power rank
 * (0 = strongest team) to its position (index in TEAM_LABELS).
 */
export type TeamLayout = 'wings' | 'center' | 'custom';
export const TEAM_LAYOUT_OPTIONS: { value: TeamLayout; label: string; title: string }[] = [
  { value: 'wings', label: 'Strong wings', title: 'The strongest teams on the outer sides' },
  { value: 'center', label: 'Strong center', title: 'The strongest teams on the inner sides' },
  { value: 'custom', label: 'Custom', title: 'Swap any two teams' },
];
export const LAYOUT_ORDERS: Record<Exclude<TeamLayout, 'custom'>, number[]> = {
  // Outer first: right outer, left outer, then right inner, left inner
  wings: DISTRIBUTION_ORDER,
  // Inner first: right inner, left inner, then right outer, left outer
  center: [1, 3, 0, 2],
};
/** The positions from left to right on the battlefield (indexes in TEAM_LABELS) */
export const FIELD_ORDER = [2, 3, 1, 0];

// Most offense players a team can have (teams of 6+ get 3 when generated, smaller teams 2)
export const MAX_OFFENSE = 3;

export type TeamRole = 'offense' | 'support';
export interface Team {
  offense: Player[];
  support: Player[];
}
/** Saved team positions by player id ("Team 1".."Team 4" + offense/support) */
export type Placements = Map<string, Pick<PlayerAssignment, 'position' | 'positionRole'>>;

export const triPower = (player: Player) => Number(player.trialliancePower) || 0;
export const byTriPower = (a: Player, b: Player) => triPower(b) - triPower(a);

export const emptyTeams = (): Team[] => TEAM_LABELS.map(() => ({ offense: [], support: [] }));
export const teamSize = (team: Team) => team.offense.length + team.support.length;
/** Offense first, then support */
export const teamPlayers = (team: Team) => [...team.offense, ...team.support];

/** Total tri-alliance power of a team */
export const teamPower = (team: Team) => teamPlayers(team).reduce((sum, p) => sum + triPower(p), 0);

const sameOrder = (a: number[], b: number[]) => a.length === b.length && a.every((value, i) => value === b[i]);

/** The layout of an order: wings or center when it's theirs, otherwise custom */
export const layoutOf = (order: number[]): TeamLayout =>
  sameOrder(order, LAYOUT_ORDERS.wings) ? 'wings' : sameOrder(order, LAYOUT_ORDERS.center) ? 'center' : 'custom';

/** The order of teams as they stand: the position of the strongest team, then the next one... */
export const orderOfTeams = (teams: Team[]): number[] =>
  teams
    .map((team, position) => ({ position, power: teamPower(team) }))
    // Equal teams (e.g. empty ones) keep the wings order
    .sort(
      (a, b) => b.power - a.power || DISTRIBUTION_ORDER.indexOf(a.position) - DISTRIBUTION_ORDER.indexOf(b.position)
    )
    .map((t) => t.position);

/** Moves the teams (as they are, hand-made moves included) to the positions of the order, strongest first */
export function arrangeTeams(teams: Team[], order: number[]): Team[] {
  const byStrength = orderOfTeams(teams).map((position) => teams[position]);
  const arranged = emptyTeams();
  order.forEach((position, rank) => {
    arranged[position] = byStrength[rank];
  });
  return arranged;
}

/** Swaps the teams of two positions, and the two positions in the order */
export function swapTeams(teams: Team[], order: number[], a: number, b: number): { teams: Team[]; order: number[] } {
  const swapped = [...teams];
  [swapped[a], swapped[b]] = [teams[b], teams[a]];
  return { teams: swapped, order: order.map((position) => (position === a ? b : position === b ? a : position)) };
}

/**
 * Splits a legion into the 4 teams (offense + support), strongest first (by tri-alliance power by default),
 * placed by the order (strong wings by default)
 */
export function splitLegion(
  players: Player[],
  powerOf: (player: Player) => number = triPower,
  order: number[] = DISTRIBUTION_ORDER
): Team[] {
  const sortedPlayers = [...players].sort((a, b) => powerOf(b) - powerOf(a));

  const teams: Player[][] = [[], [], [], []];
  sortedPlayers.forEach((player, index) => {
    teams[order[index % 4]].push(player);
  });

  // Teams of 6+ get 3 offense, smaller teams 2; the rest is support
  return teams.map((team) => {
    const offenseCount = team.length >= 6 ? 3 : 2;
    return {
      offense: team.slice(0, offenseCount),
      support: team.slice(offenseCount),
    };
  });
}

/** Teams from saved positions, or null when any player has none */
export function teamsFromPlacements(players: Player[], placements: Placements): Team[] | null {
  const teams = emptyTeams();
  for (const player of players) {
    const placement = placements.get(String(player.id));
    const match = /^Team ([1-4])$/.exec(placement?.position ?? '');
    const role = placement?.positionRole;
    if (!match || (role !== 'offense' && role !== 'support')) return null;
    teams[Number(match[1]) - 1][role].push(player);
  }
  return teams;
}

/** Saved teams when every player has a position, otherwise generated ones */
export const savedOrGeneratedTeams = (players: Player[], placements: Placements): Team[] =>
  (players.length > 0 ? teamsFromPlacements(players, placements) : null) ?? splitLegion(players);
