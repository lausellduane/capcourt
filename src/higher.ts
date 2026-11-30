import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { clearTallies, tally } from './days';

/** The score in the higher-or-lower game. Stored on the device only. */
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

const STORAGE_KEY = 'trademic.higher.v1';
const EMPTY: HigherScore = { right: 0, wrong: 0, streak: 0, best: 0, runs: 0 };

let score = EMPTY;
const listeners = new Set<() => void>();
const changed = (next: HigherScore, persist = true) => {
  score = next;
  for (const listener of listeners) listener();
  if (persist) void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
};

void AsyncStorage.getItem(STORAGE_KEY)
  .then((stored) => {
    if (stored) changed({ ...EMPTY, ...(JSON.parse(stored) as Partial<HigherScore>) }, false);
  })
  .catch(() => {});

/** Counts an answer and returns the run it leaves. */
export function recordHigher(correct: boolean): number {
  const streak = correct ? score.streak + 1 : 0;
  changed({
    right: score.right + (correct ? 1 : 0),
    wrong: score.wrong + (correct ? 0 : 1),
    streak,
    best: Math.max(score.best, streak),
    runs: score.runs + (correct ? 0 : 1),
  });
  tally(correct ? 'higherRight' : 'higherWrong');
  return streak;
}

export const resetHigher = () => {
  changed(EMPTY);
  clearTallies(['higherRight', 'higherWrong']);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useHigherScore = () =>
  useSyncExternalStore(
    subscribe,
    () => score,
    () => score,
  );
