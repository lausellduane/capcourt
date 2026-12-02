import { track } from './analytics';
import { PERFECT_BLITZ, award } from './badges';
import { report } from './board';
import { clearTallies, tally } from './days';
import { levelScores } from './levelScores';
import type { LevelId } from './levelScores';

/** The score in Blitz at one level. Stored on the device only. */
export interface BlitzScore {
  /** Rounds played to the end of the clock. */
  rounds: number;
  /** The most points in one round. */
  best: number;
  /** The last round's points. */
  last: number;
  /** Calls in all. */
  right: number;
  wrong: number;
}

const EMPTY: BlitzScore = { rounds: 0, best: 0, last: 0, right: 0, wrong: 0 };
const store = levelScores('capcourt.blitz.v2', EMPTY, 'capcourt.blitz.v1');

/**
 * A round's points: one for each right call, less one for each wrong one, so
 * tapping without reading comes to nothing. Never below zero.
 */
export const blitzPoints = (right: number, wrong: number) => Math.max(0, right - wrong);

/** Counts a finished round. Returns true when it beat the level's best so far. */
export function recordBlitz(level: LevelId, right: number, wrong: number): boolean {
  const score = store.get(level);
  const points = blitzPoints(right, wrong);
  const record = points > score.best;
  store.set(level, {
    rounds: score.rounds + 1,
    best: Math.max(score.best, points),
    last: points,
    right: score.right + right,
    wrong: score.wrong + wrong,
  });
  track('blitz_round_finished', { level, right, wrong, points, record });
  tally('blitzRight', right, level);
  tally('blitzWrong', wrong, level);
  award('blitz-perfect', wrong === 0 && right >= PERFECT_BLITZ);
  if (record) report('blitz', level, points);
  return record;
}

/** The most points in a round at a level, for the leaderboard. */
export const blitzBest = (level: LevelId) => store.get(level).best;

export const resetBlitz = () => {
  store.reset();
  clearTallies(['blitzRight', 'blitzWrong']);
};

export const useBlitzScores = store.useAll;
export const useBlitzScore = store.use;
