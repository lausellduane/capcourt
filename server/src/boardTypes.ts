/**
 * The leaderboards, as the app and the server both know them. Plain data
 * and types only, so the app can share it without taking in the server.
 */
import type { LevelId } from './levels.ts';

export interface BoardKind {
  id: string;
  name: string;
  /** What the number is, after it: "12 points", "7 in a row". */
  unit: (value: number) => string;
  /** One board for each level, or a single one. */
  byLevel: boolean;
  /** Fewer is better, as with tries; otherwise more is. */
  lowerIsBetter?: boolean;
  /** The most a real score could be: anything above it is refused. */
  most: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const inARow = (n: number) => `${n} in a row`;

export const BOARDS: BoardKind[] = [
  { id: 'daily', name: 'Daily challenge', unit: (n) => plural(n, 'try', 'tries'), byLevel: false, lowerIsBetter: true, most: 99 },
  { id: 'dailySolved', name: 'Days solved', unit: (n) => plural(n, 'day', 'days'), byLevel: false, most: 5000 },
  { id: 'blitz', name: 'Blitz', unit: (n) => plural(n, 'point', 'points'), byLevel: true, most: 60 },
  { id: 'higher', name: 'Higher or lower', unit: inARow, byLevel: true, most: 400 },
  { id: 'guess', name: 'Guess the verdict', unit: inARow, byLevel: true, most: 1000 },
  { id: 'fix', name: 'Fix the trade', unit: inARow, byLevel: true, most: 1000 },
  { id: 'who', name: 'Who is it?', unit: inARow, byLevel: true, most: 1000 },
  { id: 'gm', name: 'GM mode', unit: inARow, byLevel: true, most: 1000 },
  { id: 'room', name: 'Cap Room', unit: inARow, byLevel: true, most: 1000 },
];

export const boardKind = (id: string) => BOARDS.find((board) => board.id === id);

/** The top of the app's career ladder: a job title is its place on it, from 0. */
export const TITLE_MOST = 5;

export interface BoardRow {
  rank: number;
  name: string;
  /** The player's job title in the app, as its place on the career ladder. */
  title: number;
  value: number;
  /** This row is the player asking. */
  you: boolean;
}

export interface BoardView {
  /** The best of the board, in order. */
  top: BoardRow[];
  /** Where the player asking stands, when they are on the board but below the rows shown. */
  you?: BoardRow;
  /** How many players are on it. */
  players: number;
}

export type { LevelId };
