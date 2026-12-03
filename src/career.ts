/**
 * The player's career: experience earned across every game, and the job title
 * it has reached. Kept apart from the games' own scores, so resetting a score
 * never takes a title away. Stored on the device only.
 */
import { AsyncStorage } from './storage';
import { useSyncExternalStore } from 'react';
import { track } from './analytics';
import { reportTitle } from './board';
import type { DayTally, Tallied } from './days';
import { TITLES, dailyXp, titleIndexOf, xpFor } from './rewards';
import { useSettings } from './settings';

interface State {
  xp: number;
  /** The highest title the player has been told about, as a place on the ladder. */
  seen: number;
  /** False until what was stored has been read. */
  loaded: boolean;
}

const STORAGE_KEY = 'capcourt.career.v1';
// Where the games' results by day and the daily challenge's history are kept; read once, to start a career off.
const DAYS_KEY = 'capcourt.days.v1';
const DAILY_KEY = 'capcourt.daily.v1';

let state: State = { xp: 0, seen: 0, loaded: false };
const listeners = new Set<() => void>();
const change = (next: Partial<State>, persist = true) => {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
  if (persist && state.loaded) {
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ xp: state.xp, seen: state.seen })).catch(() => {});
  }
};

/** What was played before careers existed, at the base rate: the level each result was made on wasn't kept. */
function backdated(days: string | null, daily: string | null): number {
  let xp = 0;
  try {
    for (const day of Object.values((days ? JSON.parse(days) : {}) as Record<string, Partial<DayTally>>)) {
      for (const [what, count] of Object.entries(day)) xp += xpFor(what as Tallied, count ?? 0) || 0;
    }
    const history = ((daily ? JSON.parse(daily) : {}) as { history?: Record<string, { solvedIn: number | null }> }).history;
    for (const day of Object.values(history ?? {})) if (day.solvedIn !== null) xp += dailyXp(day.solvedIn);
  } catch {
    // Nothing readable: the career starts from what is earned from here on.
  }
  return xp;
}

const read = (key: string) => AsyncStorage.getItem(key).catch(() => null);

void Promise.all([read(STORAGE_KEY), read(DAYS_KEY), read(DAILY_KEY)]).then(([own, days, daily]) => {
  // Anything earned before this was read is added, not lost.
  const early = state.xp;
  let saved: Partial<State> | null = null;
  try {
    saved = own ? (JSON.parse(own) as Partial<State>) : null;
  } catch {
    saved = null;
  }
  // A first run starts from the games already played, and the promotion that comes with them is still to be shown.
  if (saved) change({ xp: (saved.xp ?? 0) + early, seen: saved.seen ?? 0, loaded: true }, early > 0);
  else change({ xp: backdated(days, daily) + early, seen: 0, loaded: true });
  // So the leaderboard has it for a player who joined before titles existed.
  reportTitle(titleIndexOf(state.xp));
});

/** Adds experience. Reaching a new title is told to the leaderboard, if the player is on it. */
export function earn(points: number): void {
  if (!(points > 0)) return;
  const before = titleIndexOf(state.xp);
  change({ xp: state.xp + points });
  const now = titleIndexOf(state.xp);
  if (now > before && state.loaded) {
    // Which title, and nothing of who reached it.
    track('promoted', { title: TITLES[now].id });
    reportTitle(now);
  }
}

/** The player has seen their promotion. */
export const acknowledge = () => change({ seen: titleIndexOf(state.xp) });

/** The title held now, as a place on the ladder, for code outside a component. */
export const titleNow = () => titleIndexOf(state.xp);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The career as it stands; re-renders when experience is earned. */
export function useCareer() {
  const current = useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
  const index = titleIndexOf(current.xp);
  const title = TITLES[index];
  const next: (typeof TITLES)[number] | undefined = TITLES[index + 1];
  return {
    xp: current.xp,
    /** The title held, and its place on the ladder. */
    index,
    title,
    /** The title above, if there is one, and how far towards it the player is, 0 to 1. */
    next,
    progress: next ? (current.xp - title.at) / (next.at - title.at) : 1,
    /** The last title the player was told about; anything above it is a promotion still to be shown. */
    seen: Math.min(current.seen, index),
    promoted: current.loaded && index > current.seen,
  };
}

/**
 * The form the orb takes: the one the player's title has reached, or an
 * earlier one they chose to keep. Never one they haven't reached.
 */
export function useOrbForm(): number {
  const { index } = useCareer();
  const { orbForm } = useSettings();
  return orbForm === null ? index : Math.max(0, Math.min(orbForm, index));
}
