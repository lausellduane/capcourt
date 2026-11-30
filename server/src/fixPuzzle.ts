import type { TeamId } from './types.ts';

/** What a "fix the trade" puzzle carries besides the broken trade itself. */
export interface FixPuzzle {
  /** The move the trade is about. A fix has to leave it in. */
  keep: {
    playerId: string;
    name: string;
    from: TeamId;
    fromName: string;
    to: TeamId;
    toName: string;
  };
  /** The fewest changes that make the trade legal: a player added, left out, or swapped for another. */
  changes: number;
  /** Ways to fix it, in words, shown only if the player gives up. */
  fixes: string[];
  /** Every player each team could put in the deal, best paid first, so nobody has to know a roster by heart. */
  rosters: FixRoster[];
}

export interface FixRoster {
  teamId: TeamId;
  name: string;
  players: { id: string; name: string; salary: number }[];
}
