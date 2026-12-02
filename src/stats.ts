import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { track } from './analytics';
import type { TradeProposal } from './api';
import { award } from './badges';

import { clearTallies, tally } from './days';
import { keyOf } from './saved';

/** The user's running score. Stored on the device only. */
export interface Stats {
  /** Trades proposed that passed the check, and that didn't. */
  legal: number;
  illegal: number;
  /** Legal trades in a row, up to now; an illegal one sets it back to nothing. */
  streak: number;
  /** The longest streak so far. */
  best: number;
  /** The trades counted most recently, so proposing one again scores nothing. */
  recent: string[];
}

const STORAGE_KEY = 'trademic.stats.v1';
const EMPTY: Stats = { legal: 0, illegal: 0, streak: 0, best: 0, recent: [] };
/** How many trades back a repeat is still recognised. */
const REMEMBERED = 80;

let stats = EMPTY;
const listeners = new Set<() => void>();
const changed = (next: Stats, persist = true) => {
  stats = next;
  for (const listener of listeners) listener();
  if (persist) void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
};

void AsyncStorage.getItem(STORAGE_KEY)
  .then((stored) => {
    if (stored) changed({ ...EMPTY, ...(JSON.parse(stored) as Partial<Stats>) }, false);
  })
  .catch(() => {});

/**
 * Counts a trade the user proposed. A trade already counted lately scores
 * nothing, so a streak can't be built by repeating one that works. Returns
 * whether it counted.
 */
export function recordTrade(proposal: TradeProposal, valid: boolean): boolean {
  const key = keyOf(proposal);
  if (stats.recent.includes(key)) return false;
  const streak = valid ? stats.streak + 1 : 0;
  changed({
    legal: stats.legal + (valid ? 1 : 0),
    illegal: stats.illegal + (valid ? 0 : 1),
    streak,
    best: Math.max(stats.best, streak),
    recent: [key, ...stats.recent].slice(0, REMEMBERED),
  });
  tally(valid ? 'legal' : 'illegal');
  // Whether it was legal and how many teams were in it: nothing of who was traded.
  const teams = new Set(proposal.transfers.flatMap((t) => [t.from, t.to])).size;
  track('trade_checked', { legal: valid, teams });
  award('legal-10', streak >= 10);
  award('four-team', valid && teams >= 4);
  return true;
}

export const resetStats = () => {
  changed(EMPTY);
  clearTallies(['legal', 'illegal']);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The score; re-renders when it changes. */
export const useStats = () =>
  useSyncExternalStore(
    subscribe,
    () => stats,
    () => stats,
  );
