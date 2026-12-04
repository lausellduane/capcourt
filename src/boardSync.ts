/**
 * Sends every best this device already has to the leaderboards. Used once,
 * on joining, so scores made before then count too.
 */
import { LEVELS } from '../server/src/levels';
import { blitzBest } from './blitz';
import { report } from './board';
import { fixBest } from './fix';
import { gmBest } from './gm';
import { higherBest } from './higher';
import { quizBest } from './quiz';
import { roomBest } from './room';
import { whoBest } from './who';

const BESTS = {
  blitz: blitzBest,
  higher: higherBest,
  guess: quizBest,
  fix: fixBest,
  who: whoBest,
  gm: gmBest,
  room: roomBest,
};

export function reportAllBests(): void {
  for (const [board, best] of Object.entries(BESTS)) {
    for (const level of LEVELS) report(board, level.id, best(level.id));
  }
}
