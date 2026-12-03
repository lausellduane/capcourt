/**
 * Boards for the Cap Room game: some cap room, some open roster spots, and
 * more players than spots. The player of the game fills the spots without
 * being shown what anyone is paid, trying to use as much of the room as
 * possible without going over it.
 */
import type { LevelId } from './levels.ts';
import type { League } from './types.ts';

export interface RoomPlayer {
  id: string;
  name: string;
  team: string;
  salary: number;
}

export interface RoomBoard {
  /** The cap room to spend, in dollars. */
  room: number;
  /** How many players must be signed: no more and no fewer. */
  spots: number;
  /** The players on offer, in no order that gives their pay away. */
  players: RoomPlayer[];
  /** The ids of the set that uses the most room without going over, and what it costs. */
  best: string[];
  bestTotal: number;
}

/** Below this a player is on a minimum deal or close to it, and dozens are paid the same. */
const MIN_SALARY = 2_500_000;

/**
 * How big a board is at each level, and how much of the room the best set
 * leaves unused at most: the tighter that is, the fewer sets fit.
 */
const SHAPE: Record<LevelId, { spots: number; players: number; slack: number }> = {
  rookie: { spots: 2, players: 6, slack: 0.06 },
  pro: { spots: 3, players: 8, slack: 0.04 },
  allstar: { spots: 3, players: 10, slack: 0.02 },
  hof: { spots: 4, players: 12, slack: 0.01 },
};

/** Every way of choosing `size` of `count` things, as lists of positions. */
function choices(count: number, size: number): number[][] {
  const out: number[][] = [];
  const walk = (start: number, picked: number[]) => {
    if (picked.length === size) return void out.push(picked);
    for (let i = start; i < count; i++) walk(i + 1, [...picked, i]);
  };
  walk(0, []);
  return out;
}

/** The set of `spots` players that costs the most without costing more than `room`. */
export function bestFit(players: RoomPlayer[], spots: number, room: number): { ids: string[]; total: number } | undefined {
  let best: { ids: string[]; total: number } | undefined;
  for (const picked of choices(players.length, spots)) {
    const total = picked.reduce((sum, i) => sum + players[i].salary, 0);
    if (total <= room && (!best || total > best.total)) best = { ids: picked.map((i) => players[i].id), total };
  }
  return best;
}

export function roomBoard(league: League, random: () => number = Math.random, level: LevelId = 'pro'): RoomBoard {
  const shape = SHAPE[level];
  const pool: RoomPlayer[] = Object.values(league.teams).flatMap((team) =>
    team.roster
      .filter((p) => !p.twoWay && p.salary >= MIN_SALARY)
      .map((p) => ({ id: p.id, name: p.name, team: team.name, salary: p.salary })),
  );
  // Fisher-Yates.
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  // No two on a board are paid exactly the same: which of them was "right" would be a coin toss.
  const players: RoomPlayer[] = [];
  for (const player of pool) {
    if (players.length === shape.players) break;
    if (!players.some((p) => p.salary === player.salary)) players.push(player);
  }

  // The room is set from the board itself: a set somewhere in the upper middle of what every
  // set would cost is the one to find, so that plenty of sets fit and plenty go over.
  const totals = choices(players.length, shape.spots)
    .map((picked) => picked.reduce((sum, i) => sum + players[i].salary, 0))
    .sort((a, b) => a - b);
  const target = totals[Math.floor(totals.length * (0.55 + random() * 0.25))];
  // A little more than that set costs, rounded to a tenth of a million as cap room is spoken of.
  const room = Math.ceil((target * (1 + random() * shape.slack)) / 100_000) * 100_000;
  const best = bestFit(players, shape.spots, room)!;
  return { room, spots: shape.spots, players, best: best.ids, bestTotal: best.total };
}
