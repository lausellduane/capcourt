import type { FixPuzzle } from '../server/src/fixPuzzle';
import type { TradeProposal } from './api';
import { track } from './analytics';
import { award } from './badges';
import { report } from './board';
import { clearTallies, tally } from './days';
import { levelScores } from './levelScores';
import type { LevelId } from './levelScores';

export type { FixPuzzle };

/** The score in the fixing game at one level. Stored on the device only. */
export interface FixScore {
  fixed: number;
  gaveUp: number;
  /** Trades fixed in a row, up to now. */
  streak: number;
  best: number;
  /** Trades fixed without a wasted try. */
  firstTry: number;
  /** Stars earned in all: up to three a trade. */
  stars: number;
  /** Times the rosters were asked for. */
  peeks: number;
  /** Trades fixed without looking at the rosters. */
  unaided: number;
}

const EMPTY: FixScore = { fixed: 0, gaveUp: 0, streak: 0, best: 0, firstTry: 0, stars: 0, peeks: 0, unaided: 0 };
const store = levelScores('capcourt.fix.v2', EMPTY, 'capcourt.fix.v1');

/**
 * Three stars for fixing it in as few tries as it has changes to make, two
 * for up to two tries more, one after that. A change made by tapping is a try
 * of its own, so a trade that needs two changes still allows three stars.
 */
export const fixStars = (tries: number, changes = 1) => (tries <= changes ? 3 : tries <= changes + 2 ? 2 : 1);

/**
 * Counts a trade fixed in `tries` tries, when `changes` were needed, and returns
 * the streak it leaves. `peeked` says whether the rosters were asked for.
 */
export function recordFix(level: LevelId, tries: number, changes = 1, peeked = false): number {
  const score = store.get(level);
  const streak = score.streak + 1;
  store.set(level, {
    ...score,
    fixed: score.fixed + 1,
    streak,
    best: Math.max(score.best, streak),
    firstTry: score.firstTry + (tries <= changes ? 1 : 0),
    stars: score.stars + fixStars(tries, changes),
    unaided: score.unaided + (peeked ? 0 : 1),
  });
  tally('fixed', 1, level);
  track('trade_fixed', { level, tries, changes, rosters_shown: peeked, streak });
  award('fix-5', streak >= 5);
  if (streak > score.best) report('fix', level, streak);
  return streak;
}

/** Counts the rosters being shown, the moment they are. */
export const recordPeek = (level: LevelId) => {
  store.set(level, { ...store.get(level), peeks: store.get(level).peeks + 1 });
  track('hint_used', { game: 'fix', level });
};

/** Counts a trade the player asked to be shown the fix for. */
export const recordGiveUp = (level: LevelId) => {
  const score = store.get(level);
  store.set(level, { ...score, gaveUp: score.gaveUp + 1, streak: 0 });
  tally('gaveUp');
  track('fix_given_up', { level });
};

/** The longest streak at a level, for the leaderboard. */
export const fixBest = (level: LevelId) => store.get(level).best;

export const resetFix = () => {
  store.reset();
  clearTallies(['fixed', 'gaveUp']);
};

/** Whether a trade still has the puzzle's main player going where he was going. The server checks the same way. */
export const keeps = (proposal: TradeProposal, keep: FixPuzzle['keep']) =>
  proposal.transfers.some(
    (t) => t.asset.kind === 'player' && t.asset.playerId === keep.playerId && t.from === keep.from && t.to === keep.to,
  );

export const useFixScores = store.useAll;
export const useFixScore = store.use;
