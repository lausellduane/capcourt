import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/** The user's choices on the Settings page. Stored on the device only. */
export interface Settings {
  /** Show each team's cap picture on saved trades. */
  capOnSaved: boolean;
}

const STORAGE_KEY = 'trademic.settings.v1';
const DEFAULTS: Settings = { capOnSaved: true };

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
