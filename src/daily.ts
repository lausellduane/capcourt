/**
 * The daily challenge on this device: today's challenge once fetched, how
 * many tries it has taken, and the run of days solved.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';
import type { DailyChallenge } from '../server/src/dailyChallenge';
import { API_URL } from './api';
import type { TradeProposal } from './api';
import { track } from './analytics';
import { award } from './badges';
import { reportDaily } from './board';
import { earn } from './career';
import { dailyXp } from './rewards';
import { keyOf } from './saved';

export type { DailyChallenge };

/** One day's challenge as the player met it, kept for the calendar. */
export interface DayRecord {
  /** Who had to go where, in the words shown that day. */
  player: string;
  from: string;
  to: string;
  tries: number;
  /** How many tries it took, or null if it wasn't solved. */
  solvedIn: number | null;
}

/** What is kept between visits. */
interface Progress {
  /** Every day a challenge was seen, by date. */
  history: Record<string, DayRecord>;
  /** The day the tries below belong to. */
  date: string | null;
  tries: number;
  /** How many tries it took, once solved. */
  solvedIn: number | null;
  /** Trades already tried today, so saying one again isn't another try. */
  tried: string[];
  /** Days solved in a row, as of `lastSolved`. */
  streak: number;
  lastSolved: string | null;
  bestStreak: number;
  /** Days solved in all. */
  solved: number;
}

interface State extends Progress {
  challenge: DailyChallenge | null;
  /** Counts up at each solve, to set off the celebration. */
  cheers: number;
}

const STORAGE_KEY = 'trademic.daily.v1';
const EMPTY: Progress = {
  history: {},
  date: null,
  tries: 0,
  solvedIn: null,
  tried: [],
  streak: 0,
  lastSolved: null,
  bestStreak: 0,
  solved: 0,
};

/** The player's own day, as YYYY-MM-DD: the challenge changes at their midnight. */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const dayBefore = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return today(new Date(y, m - 1, d - 1));
};

let state: State = { ...EMPTY, challenge: null, cheers: 0 };
let loaded = false;
const listeners = new Set<() => void>();

function change(next: Partial<State>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
  const { challenge: _challenge, cheers: _cheers, ...progress } = state;
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(progress)).catch(() => {});
}

const stored = AsyncStorage.getItem(STORAGE_KEY)
  .then((text) => {
    if (text) state = { ...state, ...EMPTY, ...(JSON.parse(text) as Partial<Progress>) };
  })
  .catch(() => {})
  .finally(() => {
    loaded = true;
    for (const listener of listeners) listener();
  });

const dayRecord = (challenge: DailyChallenge, tries: number, solvedIn: number | null): DayRecord => ({
  player: challenge.player.name,
  from: challenge.from.name,
  to: challenge.to.name,
  tries,
  solvedIn,
});

/** Fetches today's challenge if it isn't already here, and starts the day's count afresh. */
export async function loadDaily(): Promise<void> {
  await stored;
  const date = today();
  if (state.challenge?.date === date) return;
  try {
    const res = await fetch(`${API_URL}/api/daily?date=${date}`);
    if (!res.ok) return;
    const challenge = (await res.json()) as DailyChallenge;
    // Yesterday's tries don't carry over.
    const fresh = state.date === date ? {} : { date, tries: 0, solvedIn: null, tried: [] };
    const now = { ...state, ...fresh };
    change({ ...fresh, challenge, history: { ...state.history, [date]: dayRecord(challenge, now.tries, now.solvedIn) } });
  } catch {
    // No server: no challenge today, and nothing said about it.
  }
}

/** Whether a trade does what the challenge asks: the named player going to the named team. */
export const meetsChallenge = (proposal: TradeProposal, challenge: DailyChallenge) =>
  proposal.transfers.some(
    (t) =>
      t.asset.kind === 'player' &&
      t.asset.playerId === challenge.player.id &&
      t.from === challenge.from.id &&
      t.to === challenge.to.id,
  );

/** Today's date while its challenge is still to be solved; sent with a trade so the reply holds back fixes. */
export const openDaily = (): string | undefined =>
  state.challenge && state.challenge.date === today() && state.solvedIn === null ? state.challenge.date : undefined;

/**
 * Counts a checked trade against today's challenge. Only trades that move the
 * player to the team count as tries, and each different trade counts once.
 * Returns true when this trade solves it.
 */
export function recordDailyTry(proposal: TradeProposal, valid: boolean): boolean {
  const { challenge } = state;
  if (!challenge || challenge.date !== today() || state.solvedIn !== null) return false;
  if (!meetsChallenge(proposal, challenge)) return false;
  const key = keyOf(proposal);
  if (state.tried.includes(key)) return false;

  const tries = state.tries + 1;
  if (!valid) {
    change({
      tries,
      tried: [...state.tried, key],
      history: { ...state.history, [challenge.date]: dayRecord(challenge, tries, null) },
    });
    track('daily_tried', { tries });
    return false;
  }
  const streak = state.lastSolved === dayBefore(challenge.date) ? state.streak + 1 : 1;
  change({
    tries,
    tried: [...state.tried, key],
    solvedIn: tries,
    history: { ...state.history, [challenge.date]: dayRecord(challenge, tries, tries) },
    streak,
    lastSolved: challenge.date,
    bestStreak: Math.max(state.bestStreak, streak),
    solved: state.solved + 1,
    cheers: state.cheers + 1,
  });
  earn(dailyXp(tries));
  award('daily-first');
  award('daily-first-try', tries === 1);
  award('daily-7', streak >= 7);
  award('daily-30', streak >= 30);
  reportDaily(challenge.date, proposal, tries);
  track('daily_solved', { tries, streak });
  return true;
}

/** Clears the record. Today's challenge stays on the calendar, as not yet tried. */
export const resetDaily = () =>
  change({
    ...EMPTY,
    date: state.date,
    history: state.challenge ? { [state.challenge.date]: dayRecord(state.challenge, 0, null) } : {},
  });

/** Three stars for the first try, two within three, one after that. */
export const starsFor = (tries: number) => (tries <= 1 ? 3 : tries <= 3 ? 2 : 1);

/** The run of days solved, which lapses when a day is missed. */
export const dayStreak = (s: Pick<Progress, 'streak' | 'lastSolved'>, now = today()) =>
  s.lastSolved === now || s.lastSolved === dayBefore(now) ? s.streak : 0;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Today's challenge and progress; fetches the challenge when first used. */
export function useDaily() {
  const current = useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
  useEffect(() => {
    void loadDaily();
  }, []);
  // A challenge left over from yesterday isn't shown.
  const live = current.challenge?.date === today() ? current.challenge : null;
  return { ...current, challenge: live, loaded, streak: dayStreak(current) };
}
