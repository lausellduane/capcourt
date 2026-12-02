/**
 * Challenges between friends. A challenge is ten trades to call, and it
 * travels as a short code: the level, what deals the trades, and the score
 * to beat. Nothing is stored anywhere but on each player's own phone.
 */
import { award } from './badges';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { LEVELS } from '../server/src/levels';
import type { LevelId } from '../server/src/levels';
import { track } from './analytics';
import { clearTallies, tally } from './days';

export const CHALLENGE_SIZE = 10;

export interface Challenge {
  level: LevelId;
  /** What the server deals the ten trades from. */
  seed: string;
  /** Days since the start of 2026 when it was made; the trades are dated then. */
  day: number;
  /** The score to beat, when the challenge comes from someone who has played it. */
  toBeat?: { right: number; seconds: number };
}

const LETTER: Record<LevelId, string> = { rookie: 'R', pro: 'P', allstar: 'A', hof: 'H' };

/** A new challenge at a level, with nothing to beat yet. */
export function newChallenge(level: LevelId, now = new Date()): Challenge {
  const seed = Math.floor(Math.random() * 36 ** 5)
    .toString(36)
    .padStart(5, '0');
  const day = Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(2026, 0, 1)) / 86_400_000);
  return { level, seed, day: Math.max(0, day) };
}

/** The code for a challenge and the score made on it, such as "P-K7Q2M-9A-8-52". */
export const challengeCode = (challenge: Challenge, right: number, seconds: number) =>
  [LETTER[challenge.level], challenge.seed, challenge.day.toString(36), right, Math.min(Math.round(seconds), 5999)]
    .join('-')
    .toUpperCase();

/**
 * Reads a code out of whatever was typed or pasted, which may be the whole
 * shared message. Undefined if there is no code in it.
 */
export function readChallenge(text: string): Challenge | undefined {
  const found = text.toUpperCase().match(/\b([RPAH])-([0-9A-Z]{5})-([0-9A-Z]{1,3})-(\d{1,2})-(\d{1,4})\b/);
  if (!found) return undefined;
  const level = LEVELS.find((option) => LETTER[option.id] === found[1])?.id;
  const right = Number(found[4]);
  if (!level || right > CHALLENGE_SIZE) return undefined;
  return {
    level,
    seed: found[2].toLowerCase(),
    day: parseInt(found[3], 36),
    toBeat: { right, seconds: Number(found[5]) },
  };
}

export type Outcome = 'won' | 'lost' | 'tied';

/** More right wins; level on that, the faster time does. */
export function outcomeOf(mine: { right: number; seconds: number }, theirs: { right: number; seconds: number }): Outcome {
  if (mine.right !== theirs.right) return mine.right > theirs.right ? 'won' : 'lost';
  if (Math.round(mine.seconds) !== Math.round(theirs.seconds)) return mine.seconds < theirs.seconds ? 'won' : 'lost';
  return 'tied';
}

export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`;

// ---- The record ----

export interface ChallengeScore {
  /** Challenges played to the end, with or without a score to beat. */
  played: number;
  won: number;
  lost: number;
  tied: number;
  /** The most right out of ten. */
  best: number;
}

const STORAGE_KEY = 'trademic.challenge.v1';
const EMPTY: ChallengeScore = { played: 0, won: 0, lost: 0, tied: 0, best: 0 };

let score = EMPTY;
const listeners = new Set<() => void>();
const changed = (next: ChallengeScore, persist = true) => {
  score = next;
  for (const listener of listeners) listener();
  if (persist) void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
};

void AsyncStorage.getItem(STORAGE_KEY)
  .then((stored) => {
    if (stored) changed({ ...EMPTY, ...(JSON.parse(stored) as Partial<ChallengeScore>) }, false);
  })
  .catch(() => {});

/** Counts a finished challenge; `outcome` is missing when there was no score to beat. */
export function recordChallenge(right: number, outcome?: Outcome): void {
  changed({
    played: score.played + 1,
    won: score.won + (outcome === 'won' ? 1 : 0),
    lost: score.lost + (outcome === 'lost' ? 1 : 0),
    tied: score.tied + (outcome === 'tied' ? 1 : 0),
    best: Math.max(score.best, right),
  });
  track('challenge_finished', { right, outcome: outcome ?? 'started' });
  award('rival', outcome === 'won');
  tally(outcome === 'won' ? 'challengeWon' : outcome === 'lost' ? 'challengeLost' : outcome === 'tied' ? 'challengeTied' : 'challengeSolo');
}

export const resetChallenges = () => {
  changed(EMPTY);
  clearTallies(['challengeWon', 'challengeLost', 'challengeTied', 'challengeSolo']);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useChallengeScore = () =>
  useSyncExternalStore(
    subscribe,
    () => score,
    () => score,
  );
