/** What the daily challenge looks like to the app. Types only, so the app can share it. */
import type { CapBefore } from './capView.ts';

export interface DailyChallenge {
  /** The day it is for, as YYYY-MM-DD. */
  date: string;
  player: { id: string; name: string; salary: number };
  from: { id: string; name: string };
  to: { id: string; name: string };
  /** Where the two teams stand before any trade, for the player to work from. */
  before: (CapBefore & { name: string })[];
  /** How many answers there are that send one or two players back; there may be others. */
  ways: number;
}
