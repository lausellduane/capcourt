import type { SeasonId } from './types.ts';

export interface SeasonConstants {
  salaryCap: number;
  luxuryTax: number;
  firstApron: number;
  secondApron: number;
  /** Most cash a team may send, and separately receive, in trades this season. */
  maxCash: number;
  /** The "+$7.5M" middle tier of the expanded traded player exception, scaled to the cap. */
  expandedAdd: number;
  /** First draft whose picks can be traded; picks are tradable seven drafts out. */
  firstTradableDraft: number;
}

/** Fixed allowance added to cap room and to the expanded matching tiers. */
export const ALLOWANCE = 250_000;

// Cap, tax and apron figures are the NBA's announced numbers.
// maxCash is 5.15% of the cap and expandedAdd is $7.5M scaled from the
// 2023-24 cap ($136.021M); both are rounded to the nearest $1,000.
// The 2026-27 maxCash and expandedAdd are derived from those formulas,
// not taken from a league release.
export const SEASONS: Record<SeasonId, SeasonConstants> = {
  '2024-25': {
    salaryCap: 140_588_000,
    luxuryTax: 170_814_000,
    firstApron: 178_132_000,
    secondApron: 188_931_000,
    maxCash: 7_240_000,
    expandedAdd: 7_752_000,
    firstTradableDraft: 2025,
  },
  '2025-26': {
    salaryCap: 154_647_000,
    luxuryTax: 187_895_000,
    firstApron: 195_945_000,
    secondApron: 207_824_000,
    maxCash: 7_964_000,
    expandedAdd: 8_527_000,
    firstTradableDraft: 2026,
  },
  '2026-27': {
    salaryCap: 164_961_000,
    luxuryTax: 200_428_000,
    firstApron: 209_015_000,
    secondApron: 221_686_000,
    maxCash: 8_495_000,
    expandedAdd: 9_096_000,
    firstTradableDraft: 2027,
  },
};

/**
 * Most salary a team finishing below the first apron can take back for
 * `outgoing`: the greater of (the lesser of 200% + $250K and outgoing + the
 * scaled $7.5M) and 125% + $250K.
 */
export function expandedLimit(outgoing: number, season: SeasonConstants): number {
  if (outgoing <= 0) return 0;
  const lowTiers = Math.min(2 * outgoing + ALLOWANCE, outgoing + season.expandedAdd);
  return Math.floor(Math.max(lowTiers, 1.25 * outgoing + ALLOWANCE));
}
