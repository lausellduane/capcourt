import { validateTrade } from './engine/validate.ts';
import { money } from './engine/salary.ts';
import type { League, TeamId, TradeProposal, ValidationResult } from './types.ts';

export interface Suggestion {
  description: string;
  proposal: TradeProposal;
  result: ValidationResult;
}

const SALARY_CODES = new Set([
  'SALARY_MISMATCH',
  'NO_MATCHING_SALARY',
  'FIRST_APRON_TAKEBACK',
  'SECOND_APRON_AGGREGATION',
  'HARD_CAP',
]);

/**
 * For an invalid trade, finds one-move changes that make it valid: a team
 * with a salary problem either adds one more player or takes back one fewer.
 * Every suggestion has been re-validated by the engine.
 */
export function suggestFixes(proposal: TradeProposal, league: League, limit = 5): Suggestion[] {
  const base = validateTrade(proposal, league);
  if (base.valid) return [];

  const troubled = new Set<TeamId>();
  for (const issue of base.issues) {
    if (issue.teamId && SALARY_CODES.has(issue.code)) troubled.add(issue.teamId);
  }

  const inTrade = new Set<string>();
  for (const t of proposal.transfers) {
    if (t.asset.kind === 'player') inTrade.add(t.asset.playerId);
  }

  const found: (Suggestion & { size: number })[] = [];
  const consider = (description: string, candidate: TradeProposal, size: number) => {
    const result = validateTrade(candidate, league);
    if (result.valid) found.push({ description, proposal: candidate, result, size });
  };

  for (const teamId of troubled) {
    const team = league.teams[teamId];

    // Send the extra player to whichever partner sends this team the most salary.
    const sentToTeam = new Map<TeamId, number>();
    for (const t of proposal.transfers) {
      if (t.to !== teamId) continue;
      const salary =
        t.asset.kind === 'player'
          ? (league.teams[t.from]?.roster.find((p) => p.id === (t.asset as { playerId: string }).playerId)?.salary ?? 0)
          : 0;
      sentToTeam.set(t.from, (sentToTeam.get(t.from) ?? 0) + salary);
    }
    const partner = [...sentToTeam.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

    if (partner) {
      for (const player of team.roster) {
        if (inTrade.has(player.id) || player.noTradeClause || player.twoWay) continue;
        consider(
          `${team.name} adds ${player.name} (${money(player.salary)}) going to ${league.teams[partner].name}.`,
          {
            ...proposal,
            transfers: [
              ...proposal.transfers,
              { from: teamId, to: partner, asset: { kind: 'player', playerId: player.id } },
            ],
          },
          player.salary,
        );
      }
    }

    proposal.transfers.forEach((t, index) => {
      if (t.to !== teamId || t.asset.kind !== 'player') return;
      const asset = t.asset;
      const from = league.teams[t.from];
      const player = from?.roster.find((p) => p.id === asset.playerId);
      if (!player) return;
      consider(
        `${from.name} keeps ${player.name} (${money(player.salary)}) instead of sending him to ${team.name}.`,
        { ...proposal, transfers: proposal.transfers.filter((_, i) => i !== index) },
        player.salary,
      );
    });
  }

  // Smallest change to the original deal first.
  return found
    .sort((a, b) => a.size - b.size)
    .slice(0, limit)
    .map(({ size: _size, ...suggestion }) => suggestion);
}
