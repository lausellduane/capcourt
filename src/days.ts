/**
 * What was played each day, for the calendar: trades proposed, verdicts
 * guessed and trades fixed. The games keep their own running scores; this is
 * only the same results filed by date. Stored on the device only.
 */
import { AsyncStorage } from './storage';
import { useSyncExternalStore } from 'react';
import type { LevelId } from '../server/src/levels';
import { earn } from './career';
import { noteUse } from './checkin';
import { today } from './daily';
import { xpFor } from './rewards';

export interface DayTally {
  /** Trades proposed on the Trade tab that passed, and that didn't. */
  legal: number;
  illegal: number;
  /** Guess the verdict: right and wrong calls, across every level. */
  right: number;
  wrong: number;
  /** Fix the trade: trades fixed, and given up on. */
  fixed: number;
  gaveUp: number;
  /** Higher or lower: right and wrong calls. */
  higherRight: number;
  higherWrong: number;
  /** Blitz: right and wrong calls, in rounds played to the end. */
  blitzRight: number;
  blitzWrong: number;
  /** Who is it?: players named, and players given up on. */
  whoRight: number;
  whoWrong: number;
  /** Challenges played against a friend's score: won, lost and tied. */
  challengeWon: number;
  challengeLost: number;
  challengeTied: number;
  /** Challenges played with no score to beat. */
  challengeSolo: number;
  /** GM mode: missions done, and missions lost or given up. */
  gmWon: number;
  gmLost: number;
  /** Cap Room: stars earned filling boards, and boards busted. */
  roomStars: number;
  roomBust: number;
}

export type Tallied = keyof DayTally;

const STORAGE_KEY = 'capcourt.days.v1';
export const NO_GAMES: DayTally = {
  legal: 0, illegal: 0, right: 0, wrong: 0, fixed: 0, gaveUp: 0, higherRight: 0, higherWrong: 0, blitzRight: 0,
  blitzWrong: 0,
  whoRight: 0,
  whoWrong: 0,
  challengeWon: 0,
  challengeLost: 0,
  challengeTied: 0,
  challengeSolo: 0,
  gmWon: 0,
  gmLost: 0,
  roomStars: 0,
  roomBust: 0,
};

let days: Record<string, DayTally> = {};
const listeners = new Set<() => void>();
const changed = (next: Record<string, DayTally>, persist = true) => {
  days = next;
  for (const listener of listeners) listener();
  if (persist) void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
};

// Anything counted before the stored days were read is added to them, not lost.
void AsyncStorage.getItem(STORAGE_KEY)
  .then((stored) => {
    if (!stored) return;
    const saved = JSON.parse(stored) as Record<string, Partial<DayTally>>;
    const next: Record<string, DayTally> = {};
    for (const date of new Set([...Object.keys(saved), ...Object.keys(days)])) {
      const early = { ...NO_GAMES, ...days[date] };
      const kept = { ...NO_GAMES, ...saved[date] };
      next[date] = Object.fromEntries(
        (Object.keys(NO_GAMES) as Tallied[]).map((key) => [key, kept[key] + early[key]]),
      ) as unknown as DayTally;
    }
    changed(next, Object.keys(days).length > 0);
  })
  .catch(() => {});

/**
 * Adds to today's count of something: one, unless told how many. It earns
 * career experience as well, more on a harder level.
 */
export function tally(what: Tallied, by = 1, level?: LevelId): void {
  if (by <= 0) return;
  earn(xpFor(what, by, level));
  noteUse();
  const date = today();
  const day = { ...NO_GAMES, ...days[date] };
  changed({ ...days, [date]: { ...day, [what]: day[what] + by } });
}

/** Forgets one game's results on every day, when that game's score is reset. */
export function clearTallies(what: Tallied[]): void {
  const next: Record<string, DayTally> = {};
  for (const [date, day] of Object.entries(days)) {
    const cleared = { ...day };
    for (const key of what) cleared[key] = 0;
    if (Object.values(cleared).some((n) => n > 0)) next[date] = cleared;
  }
  changed(next);
}

/** Whether anything besides the daily challenge was played that day. */
export const playedAny = (day: DayTally | undefined) => day !== undefined && Object.values(day).some((n) => n > 0);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Every day's results, by date; re-renders when one changes. */
export const useDays = () =>
  useSyncExternalStore(
    subscribe,
    () => days,
    () => days,
  );
