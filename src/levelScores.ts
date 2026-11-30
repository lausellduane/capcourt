/**
 * A game's score kept separately for each level, on the device. Every game
 * with levels keeps its score this way: a run on Rookie says nothing about
 * Hall of Famer.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { LEVELS } from '../server/src/levels';
import type { LevelId } from '../server/src/levels';

export type { LevelId };

/**
 * `key` is where the scores are stored. `oldKey`, if given, is where the game
 * kept a single score before it had levels; that score was earned on what is
 * now Pro.
 */
export function levelScores<T extends object>(key: string, empty: T, oldKey?: string) {
  const blank = () => Object.fromEntries(LEVELS.map((level) => [level.id, empty])) as Record<LevelId, T>;
  let scores = blank();
  const listeners = new Set<() => void>();
  const changed = (next: Record<LevelId, T>, persist = true) => {
    scores = next;
    for (const listener of listeners) listener();
    if (persist) void AsyncStorage.setItem(key, JSON.stringify(next)).catch(() => {});
  };

  void (async () => {
    try {
      const stored = await AsyncStorage.getItem(key);
      if (stored) {
        const saved = JSON.parse(stored) as Partial<Record<LevelId, Partial<T>>>;
        const next = blank();
        for (const level of LEVELS) next[level.id] = { ...empty, ...saved[level.id] };
        return changed(next, false);
      }
      const old = oldKey ? await AsyncStorage.getItem(oldKey) : null;
      if (old) changed({ ...blank(), pro: { ...empty, ...(JSON.parse(old) as Partial<T>) } });
    } catch {
      // Start from nothing.
    }
  })();

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  /** Every level's score; re-renders when one changes. */
  const useAll = () =>
    useSyncExternalStore(
      subscribe,
      () => scores,
      () => scores,
    );

  return {
    get: (level: LevelId) => scores[level],
    set: (level: LevelId, next: T) => changed({ ...scores, [level]: next }),
    reset: () => changed(blank()),
    useAll,
    use: (level: LevelId) => useAll()[level],
  };
}
