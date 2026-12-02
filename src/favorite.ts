import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMemo, useSyncExternalStore } from 'react';
import { LOOKS, ORBS } from './rewards';
import { useSettings } from './settings';
import { TEAMS } from './teams';
import type { TeamColors } from './teams';
import { COLORS } from './theme';

const STORAGE_KEY = 'trademic.favorite-team.v1';
/** Stored when the user chose to keep the default colours, so they aren't asked again. */
const NO_TEAM = 'none';

interface State {
  /** False until the stored choice has been read; nothing is shown before that. */
  loaded: boolean;
  /** A team id, `NO_TEAM`, or null when the user has never been asked. */
  choice: string | null;
  /** The picker was opened from inside the app to change the team. */
  changing: boolean;
}

let state: State = { loaded: false, choice: null, changing: false };
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
};

void AsyncStorage.getItem(STORAGE_KEY)
  .then((stored) => set({ loaded: true, choice: stored }))
  .catch(() => set({ loaded: true }));

/** Sets the favourite team (or null for the default colours) and closes the picker. */
export function chooseTeam(teamId: string | null): void {
  const choice = teamId ?? NO_TEAM;
  set({ choice, changing: false });
  void AsyncStorage.setItem(STORAGE_KEY, choice).catch(() => {});
}

export const openTeamPicker = () => set({ changing: true });
export const closeTeamPicker = () => set({ changing: false });

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const useFavoriteState = () =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );

/** What the layout needs to decide whether to show the picker. */
export function useTeamPicker() {
  const { loaded, choice, changing } = useFavoriteState();
  return {
    loaded,
    /** First use: the user has never chosen or skipped. */
    firstUse: loaded && choice === null,
    /** Show the picker now. */
    open: loaded && (choice === null || changing),
    teamId: choice && choice !== NO_TEAM ? choice : null,
  };
}

// ---- Colours ----

const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb: number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
/** `a` moved a fraction `t` of the way towards `b`. */
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [parse(a), parse(b)];
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
};
/** Perceived brightness, 0 (black) to 1 (white). */
const brightness = (hex: string) => {
  const [r, g, b] = parse(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};

export interface Theme {
  team: TeamColors | null;
  /** Buttons, highlights and the active tab. */
  accent: string;
  /** A deeper accent, for the user's own chat bubbles. */
  accentDark: string;
  /** A faint accent wash, behind suggested fixes. */
  accentSoft: string;
  /** Text and icons drawn on top of `accent`. */
  onAccent: string;
  /** Text drawn on top of `accentDark`. */
  onAccentDark: string;
  /** The team's second colour, used in the background glow. */
  second: string;
  /** The two colours inside the orb. */
  orb: { color: string; second: string };
}

const DEFAULT_SECOND = '#ff2d55';

/** The colours for a team, or for one of the looks a career unlocks when one is chosen over the team's. */
export function themeFor(teamId: string | null, lookId = 'auto', orbId = 'auto'): Theme {
  const team = TEAMS.find((t) => t.id === teamId) ?? null;
  const look = LOOKS.find((option) => option.id === lookId);
  const orb = ORBS.find((option) => option.id === orbId);
  const accent = look?.accent ?? team?.accent ?? COLORS.heat;
  const second = look?.second ?? team?.second ?? DEFAULT_SECOND;
  const accentDark = mix(accent, '#000000', 0.2);
  const ink = (on: string) => (brightness(on) > 0.6 ? '#111113' : '#ffffff');
  return {
    team,
    accent,
    accentDark,
    accentSoft: mix(COLORS.card, accent, 0.14),
    onAccent: ink(accent),
    onAccentDark: ink(accentDark),
    second,
    orb: { color: orb?.accent ?? accent, second: orb?.second ?? second },
  };
}

/** The colours in use; re-renders when the team or the chosen look changes. */
export function useTheme(): Theme {
  const { choice } = useFavoriteState();
  const { look, orb } = useSettings();
  return useMemo(() => themeFor(choice, look, orb), [choice, look, orb]);
}
