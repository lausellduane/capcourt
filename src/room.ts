import { track } from './analytics';
import { award } from './badges';
import { report } from './board';
import { clearTallies, tally } from './days';
import { levelScores } from './levelScores';
import type { LevelId } from './levelScores';

/** The score in Cap Room at one level. Stored on the device only. */
export interface RoomScore {
  /** Boards that earned two or three stars, and boards that earned one or went over. */
  good: number;
  bad: number;
  /** Good boards in a row; a bust or a one-star board ends the run. */
  streak: number;
  best: number;
  stars: number;
}

const EMPTY: RoomScore = { good: 0, bad: 0, streak: 0, best: 0, stars: 0 };
const store = levelScores('capcourt.room.v1', EMPTY);

/**
 * The stars a set earns: none for going over the room, three for the best set
 * there is, two for coming within a tenth of what that costs, one otherwise.
 */
export function roomStars(spent: number, room: number, bestTotal: number): 0 | 1 | 2 | 3 {
  if (spent > room) return 0;
  if (spent >= bestTotal) return 3;
  return spent >= bestTotal * 0.9 ? 2 : 1;
}

/** Counts a board and returns the streak it leaves. */
export function recordRoom(level: LevelId, stars: 0 | 1 | 2 | 3): number {
  const score = store.get(level);
  const good = stars >= 2;
  const streak = good ? score.streak + 1 : 0;
  store.set(level, {
    good: score.good + (good ? 1 : 0),
    bad: score.bad + (good ? 0 : 1),
    streak,
    best: Math.max(score.best, streak),
    stars: score.stars + stars,
  });
  if (stars > 0) tally('roomStars', stars, level);
  else tally('roomBust', 1, level);
  // The level and how it went: nothing of who was on the board.
  track('room_signed', { level, stars });
  award('room-perfect', stars === 3 && (level === 'allstar' || level === 'hof'));
  if (streak > score.best) report('room', level, streak);
  return streak;
}

/** The longest streak at a level, for the leaderboard. */
export const roomBest = (level: LevelId) => store.get(level).best;

export const resetRoom = () => {
  store.reset();
  clearTallies(['roomStars', 'roomBust']);
};

export const useRoomScores = store.useAll;
export const useRoomScore = store.use;
