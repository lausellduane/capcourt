/**
 * The check-in: now and then the app asks how it is doing, in one tap, and
 * asks a player who says "good" whether they would leave a review. This is
 * when it asks, and what it remembers so as not to nag. Stored on the device.
 *
 * An answer is sent as a usage event, so nothing is asked of a player who has
 * turned usage data off, or in a build with nowhere to send it.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { ANALYTICS_AVAILABLE, track } from './analytics';
import { getSettings } from './settings';

export type Rating = 'bad' | 'fine' | 'good';

/** What got in the way, for a player who said "bad" or "fine". Tapped, never typed. */
export const REASONS = [
  { id: 'understanding', label: "It didn't understand me" },
  { id: 'verdict', label: 'A verdict looked wrong' },
  { id: 'slow', label: 'Too slow' },
  { id: 'confusing', label: 'Hard to find my way' },
  { id: 'bugs', label: 'Bugs or glitches' },
  { id: 'content', label: 'Not enough to do' },
] as const;

/** Where a review is left: the app's store page. Until this is set, nobody is asked for one. */
export const REVIEW_URL = process.env.EXPO_PUBLIC_REVIEW_URL ?? '';

/** Trades checked and game results before the first ask, and between asks. */
const USES_BEFORE_ASKING = 8;
/** Days before asking again: after an answer, and after the question was waved away. */
const DAYS_AFTER_ANSWER = 30;
const DAYS_AFTER_DISMISS = 14;
/** A review is asked for twice at most, this many days apart. */
const REVIEW_ASKS = 2;
const DAYS_BETWEEN_REVIEW_ASKS = 30;

interface Kept {
  /** Things done since the last ask. */
  uses: number;
  /** When it last asked, as an ISO date, and whether that was answered. */
  lastAsked: string | null;
  answered: boolean;
  reviewAsks: number;
  lastReviewAsk: string | null;
  /** The player went to the store page, so they aren't asked again. */
  reviewed: boolean;
}

interface State extends Kept {
  loaded: boolean;
  /** The question is on screen; `byHand` when the player opened it from Settings. */
  open: boolean;
  byHand: boolean;
}

const STORAGE_KEY = 'trademic.checkin.v1';
const EMPTY: Kept = { uses: 0, lastAsked: null, answered: false, reviewAsks: 0, lastReviewAsk: null, reviewed: false };

let state: State = { ...EMPTY, loaded: false, open: false, byHand: false };
const listeners = new Set<() => void>();
const change = (next: Partial<State>) => {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
  if (!state.loaded) return;
  const { loaded: _loaded, open: _open, byHand: _byHand, ...kept } = state;
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(kept)).catch(() => {});
};

void AsyncStorage.getItem(STORAGE_KEY)
  .then((stored) => {
    const saved = stored ? (JSON.parse(stored) as Partial<Kept>) : {};
    // Anything done before this was read still counts.
    change({ ...EMPTY, ...saved, uses: (saved.uses ?? 0) + state.uses, loaded: true });
  })
  .catch(() => change({ loaded: true }));

const today = () => new Date().toISOString().slice(0, 10);
const daysSince = (date: string | null) => (date ? (Date.parse(today()) - Date.parse(date)) / 86_400_000 : Infinity);

/** Whether an answer has anywhere to go. */
export const canCheckIn = () => ANALYTICS_AVAILABLE && getSettings().analytics;

/** Counts a trade checked or a game result: the app asks only someone who has used it a while. */
export const noteUse = () => change({ uses: state.uses + 1 });

/**
 * Asks, if it is time. Called when the player moves between screens, so the
 * question never lands in the middle of a game.
 */
export function considerAsking(): void {
  if (!state.loaded || state.open || !canCheckIn()) return;
  if (state.uses < USES_BEFORE_ASKING) return;
  if (daysSince(state.lastAsked) < (state.answered ? DAYS_AFTER_ANSWER : DAYS_AFTER_DISMISS)) return;
  change({ open: true, byHand: false, lastAsked: today(), answered: false, uses: 0 });
  track('feedback_asked');
}

/** Opens the question from Settings, whenever the player likes. */
export const openCheckIn = () => change({ open: true, byHand: true });

/** The answer. Returns whether to go on and ask for a review. */
export function answer(rating: Rating): boolean {
  track('feedback_given', { rating, from: state.byHand ? 'settings' : 'prompt' });
  const review =
    rating === 'good' &&
    REVIEW_URL !== '' &&
    !state.reviewed &&
    (state.byHand || (state.reviewAsks < REVIEW_ASKS && daysSince(state.lastReviewAsk) >= DAYS_BETWEEN_REVIEW_ASKS));
  change({
    lastAsked: today(),
    answered: true,
    uses: 0,
    ...(review ? { reviewAsks: state.reviewAsks + 1, lastReviewAsk: today() } : {}),
  });
  if (review) track('review_asked');
  return review;
}

/** What got in the way, after "bad" or "fine". */
export const giveReason = (rating: Rating, reason: (typeof REASONS)[number]['id']) => track('feedback_reason', { rating, reason });

/** The player went to leave a review, or said not now. */
export function reviewAnswered(going: boolean): void {
  track(going ? 'review_opened' : 'review_declined');
  if (going) change({ reviewed: true });
}

/** Puts the question away. `unanswered` when it was waved off without an answer. */
export function closeCheckIn(unanswered = false): void {
  if (unanswered && !state.byHand) track('feedback_dismissed');
  change({ open: false, byHand: false });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Whether the question is on screen; re-renders when that changes. */
export const useCheckIn = () =>
  useSyncExternalStore(
    subscribe,
    () => state.open,
    () => state.open,
  );
