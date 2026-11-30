/**
 * Players for the "higher or lower" game: a run of them in a random order,
 * each to be compared with the one before, so no two in a row are paid so
 * nearly the same that the answer is a coin toss.
 */
import type { LevelId } from './levels.ts';
import type { League } from './types.ts';

export interface HigherPlayer {
  id: string;
  name: string;
  team: string;
  salary: number;
}


/** Below this a player is on a minimum deal or close to it, and dozens are paid the same. */
const MIN_SALARY = 2_500_000;

/**
 * How far apart in pay two players in a row are, as a share of the smaller
 * salary: at least the first number, and where there is a second, no more
 * than that. A wide gap is easy to call; a narrow one is not.
 */
const GAPS: Record<LevelId, [number, number]> = {
  rookie: [0.6, Infinity],
  pro: [0.2, Infinity],
  allstar: [0.05, 0.5],
  hof: [0.02, 0.15],
};

const gap = (a: number, b: number) => Math.abs(a - b) / Math.min(a, b);

/**
 * A run of players for a level. `after` is the salary of the man the run
 * follows on from, when it continues one already going.
 */
export function higherDeck(
  league: League,
  length = 40,
  random: () => number = Math.random,
  level: LevelId = 'pro',
  after?: number,
): HigherPlayer[] {
  const pool: HigherPlayer[] = Object.values(league.teams).flatMap((team) =>
    team.roster
      .filter((p) => !p.twoWay && p.salary >= MIN_SALARY)
      .map((p) => ({ id: p.id, name: p.name, team: team.name, salary: p.salary })),
  );
  // Fisher-Yates.
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const [least, most] = GAPS[level];
  const deck: HigherPlayer[] = [];
  let last = after;
  while (deck.length < length && pool.length > 0) {
    let index = last === undefined ? 0 : pool.findIndex((p) => gap(p.salary, last!) >= least && gap(p.salary, last!) <= most);
    if (index < 0) {
      // Nobody left is that close: the nearest man who is still far enough apart to call.
      const far = pool.map((p, i) => ({ i, by: gap(p.salary, last!) })).filter((c) => c.by >= least);
      if (far.length === 0) break;
      index = far.sort((a, b) => a.by - b.by)[0].i;
    }
    const [player] = pool.splice(index, 1);
    deck.push(player);
    last = player.salary;
  }
  return deck;
}
