/**
 * What a career is made of: the ladder of job titles, what each game result
 * is worth, and what each title unlocks. Plain data, with nothing stored here.
 */
import type { LevelId } from '../server/src/levels';
import { VOICES, voicesOf } from '../server/src/voices';
import type { Voice } from '../server/src/voices';
import type { Tallied } from './days';

export interface Title {
  id: string;
  name: string;
  /** The name where room is tight. */
  short: string;
  /** The experience it takes to hold it. */
  at: number;
}

/** The ladder, bottom rung first. The leaderboard knows a title by its place here. */
export const TITLES: Title[] = [
  { id: 'intern', name: 'Intern', short: 'Intern', at: 0 },
  { id: 'scout', name: 'Scout', short: 'Scout', at: 150 },
  { id: 'analyst', name: 'Cap Analyst', short: 'Cap Analyst', at: 500 },
  { id: 'agm', name: 'Assistant GM', short: 'Asst. GM', at: 1200 },
  { id: 'gm', name: 'General Manager', short: 'GM', at: 2500 },
  { id: 'president', name: 'President of Basketball Ops', short: 'President', at: 5000 },
];

/** The highest title that much experience holds, as a place on the ladder. */
export const titleIndexOf = (xp: number) => TITLES.reduce((held, title, i) => (xp >= title.at ? i : held), 0);

/** What one of each result is worth. A miss is worth nothing: experience is for getting it right. */
export const XP: Record<Tallied, number> = {
  legal: 10,
  illegal: 0,
  right: 8,
  wrong: 0,
  fixed: 20,
  gaveUp: 0,
  higherRight: 4,
  higherWrong: 0,
  blitzRight: 3,
  blitzWrong: 0,
  whoRight: 15,
  whoWrong: 0,
  challengeWon: 30,
  challengeLost: 5,
  challengeTied: 15,
  challengeSolo: 10,
  gmWon: 40,
  gmLost: 0,
  roomStars: 6,
  roomBust: 0,
};

/** The harder the level, the more a result on it pays. */
export const LEVEL_PAY: Record<LevelId, number> = { rookie: 1, pro: 1.5, allstar: 2, hof: 3 };

/** A solved daily challenge: more for fewer tries, in step with its stars. */
export const dailyXp = (tries: number) => (tries <= 1 ? 60 : tries <= 3 ? 50 : 40);

/** The experience for some results on a level; with no level, the base rate. */
export const xpFor = (what: Tallied, by = 1, level?: LevelId) =>
  Math.round(XP[what] * by * (level ? LEVEL_PAY[level] : 1));

export interface Look {
  id: string;
  name: string;
  /** The place on the ladder that unlocks it. */
  title: number;
  /** Its two colours; the first look has none of its own and follows the favourite team. */
  accent?: string;
  second?: string;
}

/** The app's colours. The first is how it has always looked: the favourite team's, or the default orange. */
export const LOOKS: Look[] = [
  { id: 'auto', name: 'Team', title: 0 },
  { id: 'gold', name: 'Gold', title: 1, accent: '#facc15', second: '#f97316' },
  { id: 'ice', name: 'Ice', title: 2, accent: '#38bdf8', second: '#818cf8' },
  { id: 'emerald', name: 'Emerald', title: 3, accent: '#34d399', second: '#facc15' },
  { id: 'violet', name: 'Violet', title: 4, accent: '#a78bfa', second: '#f472b6' },
  { id: 'platinum', name: 'Platinum', title: 5, accent: '#e5e7eb', second: '#94a3b8' },
];

/** The colours inside the orb. The first follows the app's colours. */
export const ORBS: Look[] = [
  { id: 'auto', name: 'Matching', title: 0 },
  { id: 'lights', name: 'Aurora', title: 2, accent: '#34d399', second: '#a78bfa' },
  { id: 'sunset', name: 'Sunset', title: 3, accent: '#fb7185', second: '#f59e0b' },
  { id: 'space', name: 'Deep space', title: 4, accent: '#6366f1', second: '#22d3ee' },
  { id: 'champagne', name: 'Champagne', title: 5, accent: '#fde68a', second: '#f5f5f4' },
];

/**
 * The orb's forms, one for each title, plainest first: each rung makes it glow further, burn
 * brighter and move faster. Orb.tsx holds what each form looks like.
 */
export const ORB_FORM_NAMES = ['Spark', 'Glow', 'Flare', 'Blaze', 'Radiant', 'Supernova'];

/** The place on the ladder that unlocks a voice: the first of each kind is free, and each rung adds one more. */
export const voiceTitle = (voice: Voice) =>
  Math.min(Math.max(voicesOf(voice.kind).findIndex((v) => v.id === voice.id), 0), TITLES.length - 2);

/** What reaching a title unlocks, in words. */
export function unlocksAt(index: number): string[] {
  const voices = index > 0 ? VOICES.filter((voice) => voiceTitle(voice) === index).map((voice) => voice.name) : [];
  return [
    ...LOOKS.filter((look) => look.accent && look.title === index).map((look) => `${look.name} colors`),
    ...(index > 0 && ORB_FORM_NAMES[index] ? [`Orb form: ${ORB_FORM_NAMES[index]}`] : []),
    ...ORBS.filter((orb) => orb.accent && orb.title === index).map((orb) => `${orb.name} orb colors`),
    ...(voices.length > 0 ? [`Voices: ${voices.join(', ')}`] : []),
  ];
}
