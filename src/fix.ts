import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import type { FixPuzzle } from '../server/src/fixPuzzle';
import type { TradeProposal } from './api';
import { clearTallies, tally } from './days';

export type { FixPuzzle };

/** The score in the fixing game. Stored on the device only. */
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

const STORAGE_KEY = 'trademic.fix.v1';
const EMPTY: FixScore = { fixed: 0, gaveUp: 0, streak: 0, best: 0, firstTry: 0, stars: 0, peeks: 0, unaided: 0 };

let score = EMPTY;
const listeners = new Set<() => void>();
const changed = (next: FixScore, persist = true) => {
  score = next;
  for (const listener of listeners) listener();
  if (persist) void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
};

void AsyncStorage.getItem(STORAGE_KEY)
  .then((stored) => {
    if (stored) changed({ ...EMPTY, ...(JSON.parse(stored) as Partial<FixScore>) }, false);
  })
  .catch(() => {});

/**
 * Three stars for fixing it in as few tries as it has changes to make, two
 * for up to two tries more, one after that. A change made by tapping is a try
 * of its own, so a trade that needs two changes still allows three stars.
 */
export const fixStars = (tries: number, changes = 1) => (tries <= changes ? 3 : tries <= changes + 2 ? 2 : 1);

/**
 * Counts a trade fixed in `tries` tries, when `changes` were needed, and returns
 * the streak it leaves. `peeked` says whether the rosters were shown for it.
 */
export function recordFix(tries: number, changes = 1, peeked = false): number {
  const streak = score.streak + 1;
  changed({
    ...score,
    fixed: score.fixed + 1,
    streak,
    best: Math.max(score.best, streak),
    firstTry: score.firstTry + (tries <= changes ? 1 : 0),
    stars: score.stars + fixStars(tries, changes),
    unaided: score.unaided + (peeked ? 0 : 1),
  });
  tally('fixed');
  return streak;
}

/** Counts the rosters being shown, the moment they are. */
export const recordPeek = () => changed({ ...score, peeks: score.peeks + 1 });

/** Counts a trade the player asked to be shown the fix for. */
export const recordGiveUp = () => {
  changed({ ...score, gaveUp: score.gaveUp + 1, streak: 0 });
  tally('gaveUp');
};

export const resetFix = () => {
  changed(EMPTY);
  clearTallies(['fixed', 'gaveUp']);
};

/** Whether a trade still has the puzzle's main player going where he was going. The server checks the same way. */
export const keeps = (proposal: TradeProposal, keep: FixPuzzle['keep']) =>
  proposal.transfers.some(
    (t) => t.asset.kind === 'player' && t.asset.playerId === keep.playerId && t.from === keep.from && t.to === keep.to,
  );

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useFixScore = () =>
  useSyncExternalStore(
    subscribe,
    () => score,
    () => score,
  );
