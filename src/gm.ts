import { track } from './analytics';
import { award } from './badges';
import { report } from './board';
import { clearTallies, tally } from './days';
import { levelScores } from './levelScores';
import type { LevelId } from './levelScores';

/** The score in GM mode at one level. Stored on the device only. */
export interface GmScore {
  won: number;
  lost: number;
  /** Missions done in a row, up to now. */
  streak: number;
  best: number;
  /** Stars earned in all: up to three a mission. */
  stars: number;
  /** Hints asked for. */
  hints: number;
}

const EMPTY: GmScore = { won: 0, lost: 0, streak: 0, best: 0, stars: 0, hints: 0 };
const store = levelScores('trademic.gm.v1', EMPTY);

/** Three stars for doing it in as few trades as the server needed, two for one more, one after that. */
export const gmStars = (trades: number, par: number) => (trades <= par ? 3 : trades === par + 1 ? 2 : 1);

/** Counts a mission done in `trades` trades and returns the streak it leaves. */
export function recordMission(level: LevelId, trades: number, par: number): number {
  const score = store.get(level);
  const streak = score.streak + 1;
  store.set(level, {
    ...score,
    won: score.won + 1,
    streak,
    best: Math.max(score.best, streak),
    stars: score.stars + gmStars(trades, par),
  });
  tally('gmWon', 1, level);
  track('mission_done', { level, trades, par, streak });
  award('gm-par', gmStars(trades, par) === 3);
  if (streak > score.best) report('gm', level, streak);
  return streak;
}

/** Counts a mission that ran out of trades or was given up. */
export function recordMissionLost(level: LevelId): void {
  const score = store.get(level);
  store.set(level, { ...score, lost: score.lost + 1, streak: 0 });
  tally('gmLost');
  track('mission_lost', { level });
}

export const recordGmHint = (level: LevelId) => {
  store.set(level, { ...store.get(level), hints: store.get(level).hints + 1 });
  track('hint_used', { game: 'gm', level });
};

/** The longest streak at a level, for the leaderboard. */
export const gmBest = (level: LevelId) => store.get(level).best;

export const resetGm = () => {
  store.reset();
  clearTallies(['gmWon', 'gmLost']);
};

export const useGmScores = store.useAll;
export const useGmScore = store.use;
