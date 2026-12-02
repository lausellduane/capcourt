import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { LEVELS } from '../server/src/levels';
import type { LevelId } from '../server/src/levels';
import { track } from './analytics';
import { award } from './badges';
import { report } from './board';
import { clearTallies, tally } from './days';

/** The score in the guessing game at one level. Stored on the device only. */
export interface QuizScore {
  right: number;
  wrong: number;
  /** Right answers in a row, up to now. */
  streak: number;
  best: number;
  /** Hints asked for, in all. */
  hints: number;
  /** Right answers given without a hint. */
  unaided: number;
  /** Boss fights won and lost, on the level that has them. */
  wins: number;
  losses: number;
}

/** Each level keeps its own score: a streak on Rookie says nothing about Hall of Famer. */
export type QuizScores = Record<LevelId, QuizScore>;

const STORAGE_KEY = 'trademic.quiz.v2';
/** Where the single score was kept before there were levels. */
const OLD_KEY = 'trademic.quiz.v1';
const EMPTY: QuizScore = { right: 0, wrong: 0, streak: 0, best: 0, hints: 0, unaided: 0, wins: 0, losses: 0 };
const blank = (): QuizScores =>
  Object.fromEntries(LEVELS.map((level) => [level.id, EMPTY])) as QuizScores;

let scores = blank();
const listeners = new Set<() => void>();
const changed = (next: QuizScores, persist = true) => {
  scores = next;
  for (const listener of listeners) listener();
  if (persist) void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
};

void (async () => {
  try {
    const stored = await AsyncStorage.getItem(STORAGE_KEY);
    if (stored) {
      const saved = JSON.parse(stored) as Partial<QuizScores>;
      const next = blank();
      for (const level of LEVELS) next[level.id] = { ...EMPTY, ...saved[level.id] };
      return changed(next, false);
    }
    // A score from before the levels was earned on what is now Pro.
    const old = await AsyncStorage.getItem(OLD_KEY);
    if (old) changed({ ...blank(), pro: { ...EMPTY, ...(JSON.parse(old) as Partial<QuizScore>) } });
  } catch {
    // Start from nothing.
  }
})();

const update = (level: LevelId, score: QuizScore) => changed({ ...scores, [level]: score });

/** Counts a hint the moment it is shown. */
export const recordHint = (level: LevelId) => {
  update(level, { ...scores[level], hints: scores[level].hints + 1 });
  track('hint_used', { game: 'guess', level });
};

/** Counts an answer and returns the streak it leaves. `hinted` says whether a hint was used on this trade. */
export function recordGuess(level: LevelId, correct: boolean, hinted = false): number {
  const score = scores[level];
  const streak = correct ? score.streak + 1 : 0;
  update(level, {
    ...score,
    unaided: score.unaided + (correct && !hinted ? 1 : 0),
    right: score.right + (correct ? 1 : 0),
    wrong: score.wrong + (correct ? 0 : 1),
    streak,
    best: Math.max(score.best, streak),
  });
  tally(correct ? 'right' : 'wrong', 1, level);
  track('verdict_called', { level, correct, hinted, streak });
  award('verdict-10', streak >= 10);
  if (streak > score.best) report('guess', level, streak);
  return streak;
}

/** Counts the end of a boss fight. */
export const recordFight = (level: LevelId, won: boolean) => {
  track('boss_fight_ended', { level, won });
  award('boss', won);
  update(level, {
    ...scores[level],
    wins: scores[level].wins + (won ? 1 : 0),
    losses: scores[level].losses + (won ? 0 : 1),
  });
};

/** The longest streak at a level, for the leaderboard. */
export const quizBest = (level: LevelId) => scores[level].best;

export const resetQuiz = () => {
  changed(blank());
  clearTallies(['right', 'wrong']);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Every level's score; re-renders when one changes. */
export const useQuizScores = () =>
  useSyncExternalStore(
    subscribe,
    () => scores,
    () => scores,
  );

/** One level's score. */
export const useQuizScore = (level: LevelId) => useQuizScores()[level];

/** Streaks worth making a fuss about: 3, 5, then every fifth. */
export const isMilestone = (streak: number) => streak === 3 || (streak >= 5 && streak % 5 === 0);
