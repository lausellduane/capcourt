import { AsyncStorage } from './storage';
import { setAnalyticsAllowed, track } from './analytics';
import { useSyncExternalStore } from 'react';
import { DEFAULT_LEVEL } from '../server/src/levels';
import type { LevelId } from '../server/src/levels';

/** The user's choices on the Settings page. Stored on the device only. */
export interface Settings {
  /** Show each team's cap picture on saved trades. */
  capOnSaved: boolean;
  /** Put the cap picture on the card when a saved trade is shared. */
  capOnShare: boolean;
  /** The voice replies are spoken in. */
  voice: 'female' | 'male' | 'robot';
  /** The id of one of the voices of that kind, or null for the first. */
  voiceId: string | null;
  /** How the voice speaks: slower and lower, as it comes, or quicker and brighter. */
  tone: 'calm' | 'natural' | 'upbeat';
  /** Voice replies and game sounds are off. */
  muted: boolean;
  /** Anonymous usage data may be sent, to show how the app is used. */
  analytics: boolean;
  /** How hard the guessing game is. */
  level: LevelId;
  /** How hard each of the other games is; each has its own. */
  blitzLevel: LevelId;
  fixLevel: LevelId;
  higherLevel: LevelId;
  whoLevel: LevelId;
  challengeLevel: LevelId;
  gmLevel: LevelId;
  roomLevel: LevelId;
  /** Which game the Play tab opens on. */
  game: 'guess' | 'fix' | 'higher' | 'blitz' | 'who' | 'challenge' | 'gm' | 'room';
  /** The app's colours and the orb's, each one of those a career unlocks; 'auto' follows the favourite team. */
  look: string;
  orb: string;
  /** The orb's form, as a place on the career ladder; null is the one the player's title has reached. */
  orbForm: number | null;
}

const STORAGE_KEY = 'capcourt.settings.v1';
const DEFAULTS: Settings = {
  capOnSaved: true, capOnShare: false, voice: 'female', voiceId: null, tone: 'natural', muted: false, analytics: true, level: DEFAULT_LEVEL,
  blitzLevel: DEFAULT_LEVEL,
  fixLevel: DEFAULT_LEVEL,
  higherLevel: DEFAULT_LEVEL,
  whoLevel: DEFAULT_LEVEL,
  challengeLevel: DEFAULT_LEVEL,
  gmLevel: DEFAULT_LEVEL,
  roomLevel: DEFAULT_LEVEL,
  game: 'guess',
  look: 'auto',
  orb: 'auto',
  orbForm: null,
};

let settings = DEFAULTS;
const listeners = new Set<() => void>();
const changed = (next: Settings) => {
  settings = next;
  setAnalyticsAllowed(next.analytics);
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
  // Every setting is a switch or a choice from a list, so its value says nothing about the player.
  // Which game is on show is left out: opening a game is already recorded as a screen.
  if (key !== 'game') track('setting_changed', { setting: key, value: value as string | number | boolean | null });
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
