/** How hard the "guess the verdict" game is. Plain data, shared with the app. */
export type LevelId = 'rookie' | 'pro' | 'allstar' | 'hof';

export interface Level {
  id: LevelId;
  name: string;
  /** The name where room is tight, as on the level buttons. */
  short: string;
  /** One line telling the player what to expect. */
  about: string;
  /** How many hints a trade offers. */
  hints: number;
  /** How hard a wrong answer lands, 1 (a nudge) to 4 (a jolt). */
  sting: 1 | 2 | 3 | 4;
}

export const LEVELS: Level[] = [
  { id: 'rookie', name: 'Rookie', short: 'Rookie', about: 'One player each way, and the answer is never close.', hints: 2, sting: 1 },
  { id: 'pro', name: 'Pro', short: 'Pro', about: 'One or two players a side. Some are close.', hints: 2, sting: 2 },
  { id: 'allstar', name: 'All Star', short: 'All Star', about: 'Bigger packages decided by a few million. One hint.', hints: 1, sting: 3 },
  { id: 'hof', name: 'Hall of Famer', short: 'HoF', about: 'Boss fight. Three teams, razor margins, no hints.', hints: 0, sting: 4 },
];

export const DEFAULT_LEVEL: LevelId = 'pro';
export const levelOf = (id: string | null | undefined): Level =>
  LEVELS.find((level) => level.id === id) ?? LEVELS.find((level) => level.id === DEFAULT_LEVEL)!;
