/**
 * Trades for the "fix the trade" game: made up from the real rosters, not
 * legal as they stand, and known to become legal with a small change that
 * leaves the main player in the deal.
 */
import { validateTrade } from './engine/validate.ts';
import type { FixPuzzle } from './fixPuzzle.ts';
import { randomTrade } from './quiz.ts';
import { suggestFixes } from './suggest.ts';
import type { League, TradeProposal, TradeTransfer } from './types.ts';

export type { FixPuzzle };

const TRIES = 400;

const keyOf = (t: TradeTransfer) => `${t.from}>${t.to}:${JSON.stringify(t.asset)}`;

/** How many changes turn one trade into another: a swap counts once, not as a removal and an addition. */
export function changesBetween(before: TradeProposal, after: TradeProposal): number {
  const was = new Set(before.transfers.map(keyOf));
  const is = new Set(after.transfers.map(keyOf));
  const added = [...is].filter((key) => !was.has(key)).length;
  const removed = [...was].filter((key) => !is.has(key)).length;
  return Math.max(added, removed);
}

/** Whether a trade still has the puzzle's main player going where he was going. */
export const keeps = (proposal: TradeProposal, keep: Pick<FixPuzzle['keep'], 'playerId' | 'from' | 'to'>) =>
  proposal.transfers.some(
    (t) => t.asset.kind === 'player' && t.asset.playerId === keep.playerId && t.from === keep.from && t.to === keep.to,
  );

/** A broken trade to fix, with what a fix must keep and the fixes already known. */
export function fixTrade(
  league: League,
  date: string,
  random: () => number = Math.random,
): { proposal: TradeProposal; puzzle: FixPuzzle } {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const proposal = randomTrade(league, date, 'pro', random);
    if (!proposal || validateTrade(proposal, league).valid) continue;

    // The first player named sets the size of the deal: he is the one the trade is about.
    const first = proposal.transfers[0];
    if (first.asset.kind !== 'player') continue;
    const playerId = first.asset.playerId;
    const from = league.teams[first.from];
    const to = league.teams[first.to];
    const player = from.roster.find((p) => p.id === playerId);
    if (!player) continue;
    const keep = { playerId, name: player.name, from: from.id, fromName: from.name, to: to.id, toName: to.name };

    const fixes = suggestFixes(proposal, league).filter((fix) => keeps(fix.proposal, keep));
    if (fixes.length === 0) continue;
    return {
      proposal,
      puzzle: {
        keep,
        changes: Math.min(...fixes.map((fix) => changesBetween(proposal, fix.proposal))),
        fixes: fixes.slice(0, 3).map((fix) => fix.description),
        rosters: [from, to].map((team) => ({
          teamId: team.id,
          name: team.name,
          players: team.roster
            .filter((p) => !p.twoWay && !p.noTradeClause && !(p.tradableOn && p.tradableOn > date))
            .sort((a, b) => b.salary - a.salary)
            .map((p) => ({ id: p.id, name: p.name, salary: p.salary })),
        })),
      },
    };
  }
  throw new Error('No trade to fix could be made from this league.');
}
