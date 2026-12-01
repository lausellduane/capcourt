import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { DEFAULT_LEVEL } from '../server/src/levels';
import type { LevelId } from '../server/src/levels';

/** The user's choices on the Settings page. Stored on the device only. */
export interface Settings {
  /** Show each team's cap picture on saved trades. */
  capOnSaved: boolean;
  /** The voice replies are spoken in. */
  voice: 'female' | 'male' | 'robot';
  /** The id of one of the voices of that kind, or null for the first. */
  voiceId: string | null;
  /** How the voice speaks: slower and lower, as it comes, or quicker and brighter. */
  tone: 'calm' | 'natural' | 'upbeat';
  /** Voice replies and game sounds are off. */
  muted: boolean;
  /** How hard the guessing game is. */
  level: LevelId;
  /** How hard each of the other games is; each has its own. */
  blitzLevel: LevelId;
  fixLevel: LevelId;
  higherLevel: LevelId;
  whoLevel: LevelId;
  challengeLevel: LevelId;
  gmLevel: LevelId;
  /** Which game the Play tab opens on. */
  game: 'guess' | 'fix' | 'higher' | 'blitz' | 'who' | 'challenge' | 'gm';
}

const STORAGE_KEY = 'trademic.settings.v1';
const DEFAULTS: Settings = {
  capOnSaved: true, voice: 'female', voiceId: null, tone: 'natural', muted: false, level: DEFAULT_LEVEL,
  blitzLevel: DEFAULT_LEVEL,
  fixLevel: DEFAULT_LEVEL,
  higherLevel: DEFAULT_LEVEL,
  whoLevel: DEFAULT_LEVEL,
  challengeLevel: DEFAULT_LEVEL,
  gmLevel: DEFAULT_LEVEL,
  game: 'guess',
};

let settings = DEFAULTS;
const listeners = new Set<() => void>();
const changed = (next: Settings) => {
  settings = next;
  for (const listener of listeners) listener();
};

void AsyncStorage.getItem(STORAGE_KEY)
  .then((stored) => {
    // Defaults fill in any setting added since the choices were stored.
    if (stored) changed({ ...DEFAULTS, ...(JSON.parse(stored) as Partial<Settings>) });
  })
  .catch(() => {});

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
  changed({ ...settings, [key]: value });
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(settings)).catch(() => {});
}

/** The settings as they are now, for code outside a component. */
export const getSettings = () => settings;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The current settings; re-renders when one changes. */
export const useSettings = () =>
  useSyncExternalStore(
    subscribe,
    () => settings,
    () => settings,
  );
