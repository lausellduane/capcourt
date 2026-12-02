import { track } from './analytics';
import { award } from './badges';
import { report } from './board';
import { clearTallies, tally } from './days';
import { levelScores } from './levelScores';
import type { LevelId } from './levelScores';

/** The score in the higher-or-lower game at one level. Stored on the device only. */
export interface HigherScore {
  right: number;
  wrong: number;
  /** Right answers in the run going on now; a wrong one ends the run. */
  streak: number;
  /** The longest run so far. */
  best: number;
  /** Runs finished. */
  runs: number;
}

const EMPTY: HigherScore = { right: 0, wrong: 0, streak: 0, best: 0, runs: 0 };
const store = levelScores('capcourt.higher.v2', EMPTY, 'capcourt.higher.v1');

/** Counts an answer and returns the run it leaves. */
export function recordHigher(level: LevelId, correct: boolean): number {
  const score = store.get(level);
  const streak = correct ? score.streak + 1 : 0;
  store.set(level, {
    right: score.right + (correct ? 1 : 0),
    wrong: score.wrong + (correct ? 0 : 1),
    streak,
    best: Math.max(score.best, streak),
    runs: score.runs + (correct ? 0 : 1),
  });
  tally(correct ? 'higherRight' : 'higherWrong', 1, level);
  // A wrong call ends the run, so `run` is then how long it lasted.
  track('higher_called', { level, correct, run: correct ? streak : score.streak });
  award('higher-15', streak >= 15);
  if (streak > score.best) report('higher', level, streak);
  return streak;
}

/** The longest run at a level, for the leaderboard. */
export const higherBest = (level: LevelId) => store.get(level).best;

export const resetHigher = () => {
  store.reset();
  clearTallies(['higherRight', 'higherWrong']);
};

export const useHigherScores = store.useAll;
export const useHigherScore = store.use;
