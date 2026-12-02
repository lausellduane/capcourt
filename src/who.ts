import { track } from './analytics';
import { award } from './badges';
import { report } from './board';
import { clearTallies, tally } from './days';
import { levelScores } from './levelScores';
import type { LevelId } from './levelScores';

/** The score in Who is it? at one level. Stored on the device only. */
export interface WhoScore {
  /** Players named, and players given up on. */
  right: number;
  wrong: number;
  /** Players named in a row, up to now. */
  streak: number;
  best: number;
  /** Points in all: more for a player named on fewer clues. */
  points: number;
}

const EMPTY: WhoScore = { right: 0, wrong: 0, streak: 0, best: 0, points: 0 };
const store = levelScores('capcourt.who.v1', EMPTY);

/** What naming him is worth after seeing `shown` of `clues` clues: the lot on the first, one on the last. */
export const whoPoints = (shown: number, clues: number) => Math.max(1, clues - shown + 1);

/** Counts a player named, and returns the streak it leaves. `first` says he was named on the first clue. */
export function recordNamed(level: LevelId, points: number, first = false): number {
  const score = store.get(level);
  const streak = score.streak + 1;
  store.set(level, {
    ...score,
    right: score.right + 1,
    streak,
    best: Math.max(score.best, streak),
    points: score.points + points,
  });
  tally('whoRight', 1, level);
  track('player_named', { level, points, streak });
  award('who-first', first);
  award('who-hof', first && level === 'hof');
  if (streak > score.best) report('who', level, streak);
  return streak;
}

/** Counts a player given up on. */
export function recordGivenUp(level: LevelId): void {
  const score = store.get(level);
  store.set(level, { ...score, wrong: score.wrong + 1, streak: 0 });
  tally('whoWrong');
  track('who_given_up', { level });
}

/** The longest streak at a level, for the leaderboard. */
export const whoBest = (level: LevelId) => store.get(level).best;

export const resetWho = () => {
  store.reset();
  clearTallies(['whoRight', 'whoWrong']);
};

export const useWhoScores = store.useAll;
export const useWhoScore = store.use;
