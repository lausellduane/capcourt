/**
 * What the newer games send to the app besides a trade. Types only, so the
 * app can share them without taking in the rules engine.
 */
import type { CapBefore } from './capView.ts';
import type { TeamId, TradeProposal } from './types.ts';

// ---- Who is it? ----

export interface WhoPuzzle {
  /** The player's id, sent back with each guess. */
  id: string;
  /** What is told about him, vaguest first. */
  clues: string[];
  answer: { name: string; team: string; salary: number };
}

/** What the server makes of a guess. An unclear one costs nothing; `say` tells the player why. */
export type WhoGuess = { result: 'right' } | { result: 'wrong'; heard: string } | { result: 'unclear'; say: string };

// ---- GM mode ----

export type GoalLine = 'tax' | 'first' | 'second';

export interface GmMission {
  team: { id: TeamId; name: string };
  /** The payroll line to get under. */
  line: GoalLine;
  /** How many trades may be made. */
  moves: number;
  /** Players the team will not trade: its best paid, more of them on the harder levels. */
  locked: { id: string; name: string }[];
  /** The fewest trades the server found that do it. */
  par: number;
  /** One way to do it, in words, shown if the player gives up. */
  solution: string[];
  date: string;
}

/** Where the mission's team stands after the trades made so far. */
export interface GmState {
  standing: CapBefore;
  /** How far the payroll still is above the line; zero or less once the mission is done. */
  over: number;
  done: boolean;
  /** The team's players as they are now, best paid first. */
  roster: { id: string; name: string; salary: number; locked: boolean }[];
}

/** What the app sends back with every request: the mission and the trades made in it. */
export interface GmProgress {
  teamId: TeamId;
  line: GoalLine;
  trades: TradeProposal[];
  /** The ids of the players the mission keeps off the table. */
  locked?: string[];
}
