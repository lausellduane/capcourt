/**
 * Badges: one-off feats across the games, each earned once and kept for good.
 * Resetting a game's score doesn't take one away. Stored on the device only.
 */
import { AsyncStorage } from './storage';
import { useSyncExternalStore } from 'react';
import {
  ArrowUpDown,
  Briefcase,
  CalendarCheck,
  Crown,
  Eye,
  Flame,
  Gavel,
  Medal,
  ShieldCheck,
  Skull,
  Star,
  Swords,
  Users,
  Wallet,
  Wrench,
  Zap,
} from 'lucide-react-native';
import { track } from './analytics';

export interface Badge {
  id: string;
  name: string;
  /** What it takes, as an instruction. */
  how: string;
  Icon: typeof Star;
}

/** How many right calls a Blitz round needs, with none wrong, to count as perfect. */
export const PERFECT_BLITZ = 8;

export const BADGES = [
  { id: 'daily-first', name: 'Day one', how: 'Solve a daily challenge.', Icon: CalendarCheck },
  { id: 'daily-first-try', name: 'One and done', how: 'Solve a daily challenge on the first try.', Icon: Star },
  { id: 'daily-7', name: 'Full week', how: 'Solve the daily challenge seven days running.', Icon: Flame },
  { id: 'daily-30', name: 'Iron man', how: 'Solve the daily challenge thirty days running.', Icon: Medal },
  { id: 'legal-10', name: 'Clean sheet', how: 'Propose ten legal trades in a row.', Icon: ShieldCheck },
  { id: 'four-team', name: 'Four-team deal', how: 'Propose a legal trade between four or more teams.', Icon: Users },
  { id: 'verdict-10', name: 'Hot hand', how: 'Call ten verdicts right in a row.', Icon: Gavel },
  { id: 'boss', name: 'Apron slayer', how: 'Beat the boss on Hall of Famer in Guess the verdict.', Icon: Skull },
  {
    id: 'blitz-perfect',
    name: 'Perfect round',
    how: `Finish a Blitz round with ${PERFECT_BLITZ} or more right and none wrong.`,
    Icon: Zap,
  },
  { id: 'fix-5', name: 'Mechanic', how: 'Fix five trades in a row.', Icon: Wrench },
  { id: 'who-first', name: 'Sharp eye', how: 'Name a player on the first clue in Who is it?', Icon: Eye },
  { id: 'who-hof', name: 'Knows everyone', how: 'Name a player on the first clue on Hall of Famer.', Icon: Crown },
  { id: 'higher-15', name: 'On a heater', how: 'Get fifteen right in a row in Higher or lower.', Icon: ArrowUpDown },
  { id: 'room-perfect', name: 'Every dollar', how: 'Find the best set in Cap Room on All Star or Hall of Famer, where no pay is shown.', Icon: Wallet },
  { id: 'gm-par', name: 'Under budget', how: 'Finish a GM mission with three stars.', Icon: Briefcase },
  { id: 'rival', name: 'Bragging rights', how: "Beat a friend's score in a challenge.", Icon: Swords },
] as const satisfies readonly Badge[];

export type BadgeId = (typeof BADGES)[number]['id'];

interface State {
  /** The day each badge was earned, by id; an empty date for one earned before badges were kept. */
  earned: Partial<Record<BadgeId, string>>;
  /** Earned and not yet shown to the player, oldest first. */
  fresh: BadgeId[];
  loaded: boolean;
}

const STORAGE_KEY = 'capcourt.badges.v1';

let state: State = { earned: {}, fresh: [], loaded: false };
const listeners = new Set<() => void>();
const change = (next: Partial<State>, persist = true) => {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
  if (persist && state.loaded) {
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ earned: state.earned, fresh: state.fresh })).catch(() => {});
  }
};

const read = async <T>(key: string): Promise<Partial<T>> => {
  try {
    const text = await AsyncStorage.getItem(key);
    return text ? (JSON.parse(text) as Partial<T>) : {};
  } catch {
    return {};
  }
};

type ByLevel<T> = Record<string, Partial<T> | undefined>;
const anyLevel = <T>(scores: ByLevel<T>, has: (score: Partial<T>) => boolean) =>
  Object.values(scores).some((score) => score !== undefined && has(score));

/**
 * The badges the scores already on the device show were earned before badges
 * existed. Only the ones a kept number proves: a perfect Blitz round or a
 * first-clue name left no trace, so those start unearned.
 */
async function backdated(): Promise<BadgeId[]> {
  const [daily, stats, quiz, fix, higher, challenge] = await Promise.all([
    read<{ history: Record<string, { solvedIn: number | null }>; bestStreak: number; solved: number }>('capcourt.daily.v1'),
    read<{ best: number }>('capcourt.stats.v1'),
    read<ByLevel<{ best: number; wins: number }>>('capcourt.quiz.v2'),
    read<ByLevel<{ best: number }>>('capcourt.fix.v2'),
    read<ByLevel<{ best: number }>>('capcourt.higher.v2'),
    read<{ won: number }>('capcourt.challenge.v1'),
  ]);
  const days = Object.values(daily.history ?? {});
  const held: [BadgeId, boolean][] = [
    ['daily-first', (daily.solved ?? 0) > 0 || days.some((day) => day.solvedIn !== null)],
    ['daily-first-try', days.some((day) => day.solvedIn === 1)],
    ['daily-7', (daily.bestStreak ?? 0) >= 7],
    ['daily-30', (daily.bestStreak ?? 0) >= 30],
    ['legal-10', (stats.best ?? 0) >= 10],
    ['verdict-10', anyLevel(quiz as ByLevel<{ best: number }>, (score) => (score.best ?? 0) >= 10)],
    ['boss', anyLevel(quiz as ByLevel<{ wins: number }>, (score) => (score.wins ?? 0) > 0)],
    ['fix-5', anyLevel(fix as ByLevel<{ best: number }>, (score) => (score.best ?? 0) >= 5)],
    ['higher-15', anyLevel(higher as ByLevel<{ best: number }>, (score) => (score.best ?? 0) >= 15)],
    ['rival', (challenge.won ?? 0) > 0],
  ];
  return held.filter(([, has]) => has).map(([id]) => id);
}

void (async () => {
  let saved: Partial<State> | null = null;
  try {
    const own = await AsyncStorage.getItem(STORAGE_KEY);
    saved = own ? (JSON.parse(own) as Partial<State>) : null;
  } catch {
    saved = null;
  }
  // Anything earned before this was read is kept, and still to be shown.
  const early = state;
  if (saved) {
    change({ earned: { ...saved.earned, ...early.earned }, fresh: [...(saved.fresh ?? []), ...early.fresh], loaded: true }, early.fresh.length > 0);
    return;
  }
  // A first run: badges already earned go straight on the shelf, without a notice for each.
  const old = Object.fromEntries((await backdated()).map((id) => [id, ''])) as State['earned'];
  change({ earned: { ...old, ...early.earned }, fresh: early.fresh, loaded: true });
})();

const today = () => new Date().toISOString().slice(0, 10);

/** Gives a badge, the first time only. With a condition, only when it holds. */
export function award(id: BadgeId, when = true): void {
  if (!when || id in state.earned) return;
  change({ earned: { ...state.earned, [id]: today() }, fresh: [...state.fresh, id] });
  // Which badge, and nothing of who earned it.
  track('badge_earned', { badge: id });
}

/** The player has been shown a badge they earned. */
export const announced = (id: BadgeId) => change({ fresh: state.fresh.filter((other) => other !== id) });

export const badgeOf = (id: string): Badge | undefined => BADGES.find((badge) => badge.id === id);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The badges earned, and those still to be shown; re-renders when one is earned. */
export function useBadges() {
  const current = useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
  return {
    earned: current.earned,
    count: BADGES.filter((badge) => badge.id in current.earned).length,
    /** The next badge to tell the player about, once what was stored has been read. */
    fresh: current.loaded ? current.fresh.find((id) => badgeOf(id)) : undefined,
  };
}
