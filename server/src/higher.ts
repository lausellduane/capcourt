/**
 * Players for the "higher or lower" game: a run of them in a random order,
 * each to be compared with the one before, so no two in a row are paid so
 * nearly the same that the answer is a coin toss.
 */
import type { League } from './types.ts';

export interface HigherPlayer {
  id: string;
  name: string;
  team: string;
  salary: number;
}

/** Below this a player is on a minimum deal or close to it, and dozens are paid the same. */
const MIN_SALARY = 2_500_000;
/** Neighbours in the run differ by at least this share of the smaller salary. */
const MIN_GAP = 0.04;

export function higherDeck(league: League, length = 40, random: () => number = Math.random): HigherPlayer[] {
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
  const deck: HigherPlayer[] = [];
  for (const player of pool) {
    if (deck.length >= length) break;
    const last = deck[deck.length - 1];
    if (last && Math.abs(player.salary - last.salary) < Math.min(player.salary, last.salary) * MIN_GAP) continue;
    deck.push(player);
  }
  return deck;
}
