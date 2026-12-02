/**
 * Draft picks as trade pieces: which of a team's picks can be moved, the
 * token a team sends back when it takes a contract off another's hands, and
 * which teams could take one outright.
 */
import { validateTrade } from './engine/validate.ts';
import { SEASONS } from './seasons.ts';
import type { DraftPick, HeldPick, League, TeamId, TeamState, TradeProposal, TradeTransfer, ValidationResult } from './types.ts';

/** Why a pick a team holds can't be traded, or nothing if it can. */
export function pickBlock(pick: DraftPick, league: League): string | undefined {
  const first = SEASONS[league.season].firstTradableDraft;
  if (pick.year < first || pick.year > first + 6) return 'Too far out to trade this season.';
  if (pick.frozen) return 'Frozen as a second-apron penalty.';
  if (pick.claim === 'owed' || pick.claim === 'gone') return 'Already promised elsewhere.';
  return undefined;
}

/** The picks a team could put in a trade today, nearest draft first. */
export const tradablePicks = (team: TeamState | undefined, league: League): DraftPick[] =>
  (team?.picks ?? [])
    .filter((pick) => !pickBlock(pick, league))
    .sort((a, b) => a.year - b.year || a.round - b.round || Number(a.originalTeam !== team!.id) - Number(b.originalTeam !== team!.id));

export const samePick = (a: Pick<DraftPick, 'year' | 'round' | 'originalTeam'>, b: Pick<DraftPick, 'year' | 'round' | 'originalTeam'>) =>
  a.year === b.year && a.round === b.round && a.originalTeam === b.originalTeam;

export const heldPicks = (team: TeamState | undefined, league: League): HeldPick[] =>
  [...(team?.picks ?? [])]
    .sort((a, b) => a.round - b.round || a.year - b.year)
    .map((pick) => {
      const blocked = pickBlock(pick, league);
      return {
        year: pick.year,
        round: pick.round,
        originalTeam: pick.originalTeam,
        ...(blocked ? { blocked } : {}),
        ...(pick.protection ? { terms: pick.protection } : {}),
      };
    });

// ---- Taking a contract off a team's hands ----

/** A token amount of cash: what a team sends back when all it is doing is taking a contract. */
export const TOKEN_CASH = 110_000;

const teamsIn = (proposal: TradeProposal) => [...new Set(proposal.transfers.flatMap((t) => [t.from, t.to]))];

/** Problems that say a team's token return itself isn't allowed. */
const TOKEN_CODES = new Set([
  'SECOND_APRON_CASH',
  'CASH_LIMIT',
  'PICK_NOT_OWNED',
  'PICK_FROZEN',
  'PICK_COMMITTED',
  'PICK_OUT_OF_RANGE',
  'STEPIEN_RULE',
]);

/**
 * A trade between two teams in which only one sends anything isn't a trade:
 * the league wants something going each way. This adds the least the other
 * team can send back, cash if it may send cash and otherwise its furthest-off
 * second-round pick, and says so. Any other trade comes back as it was.
 */
export function completeDump(proposal: TradeProposal, league: League): { proposal: TradeProposal; note?: string } {
  const teams = teamsIn(proposal);
  if (teams.length !== 2) return { proposal };
  const idle = teams.filter((team) => !proposal.transfers.some((t) => t.from === team));
  if (idle.length !== 1) return { proposal };
  const taker = idle[0];
  const giver = teams.find((team) => team !== taker)!;
  const name = league.teams[taker]?.name ?? taker;

  const seconds = tradablePicks(league.teams[taker], league)
    .filter((pick) => pick.round === 2 && !pick.conditional)
    .reverse();
  const tokens: { transfer: TradeTransfer; words: string }[] = [
    { transfer: { from: taker, to: giver, asset: { kind: 'cash', amount: TOKEN_CASH } }, words: `$${TOKEN_CASH.toLocaleString('en-US')} in cash` },
    ...seconds.map((pick) => ({
      transfer: { from: taker, to: giver, asset: { kind: 'pick' as const, year: pick.year, round: pick.round, originalTeam: pick.originalTeam } },
      words: `a ${pick.year} second-round pick`,
    })),
  ];
  const allowed = (token: (typeof tokens)[number]) =>
    !validateTrade({ ...proposal, transfers: [...proposal.transfers, token.transfer] }, league).issues.some(
      (issue) => issue.severity === 'violation' && issue.teamId === taker && TOKEN_CODES.has(issue.code),
    );
  const token = tokens.find(allowed) ?? tokens[0];
  return {
    proposal: { ...proposal, transfers: [...proposal.transfers, token.transfer] },
    note: `A trade needs something going each way, so I had the ${name} send back ${token.words}.`,
  };
}

/** How a team made room for what it took in, in a few words. */
const HOW: Partial<Record<ValidationResult['teams'][number]['method'], string>> = {
  'cap-room': 'into cap room',
  exceptions: 'with a trade exception',
};

export interface Taker {
  teamId: TeamId;
  name: string;
  /** "into cap room", "with a trade exception", or empty. */
  how: string;
  /** The player it sends back to stay within the roster limit, when it has no open spot. */
  back?: { id: string; name: string; salary: number };
  /** The same trade with this team on the receiving end. */
  proposal: TradeProposal;
  result: ValidationResult;
}

/**
 * The teams that could take what `giver` is sending without sending a player
 * back, each with the token it would return. `skip` leaves teams out.
 */
export function canTake(
  giver: TeamId,
  assets: TradeTransfer['asset'][],
  league: League,
  skip: TeamId[] = [],
  date?: string,
): Taker[] {
  const found: Taker[] = [];
  for (const team of Object.values(league.teams)) {
    if (team.id === giver || skip.includes(team.id)) continue;
    const moved: TradeProposal = {
      transfers: assets.map((asset) => ({ from: giver, to: team.id, asset })),
      ...(date ? { date } : {}),
    };
    let whole = completeDump(moved, league).proposal;
    let result = validateTrade(whole, league);
    let back: Taker['back'];
    const violations = result.issues.filter((issue) => issue.severity === 'violation');
    if (violations.length > 0 && violations.every((issue) => issue.code === 'ROSTER_OVER' && issue.teamId === team.id)) {
      // Room for the money but not for the man: its cheapest player goes back the other way.
      const today = date ?? new Date().toISOString().slice(0, 10);
      const spare = team.roster
        .filter((p) => !p.twoWay && !p.noTradeClause && !(p.tradableOn && p.tradableOn > today))
        .sort((a, b) => a.salary - b.salary)
        .slice(0, 3);
      for (const player of spare) {
        const swapped: TradeProposal = {
          ...moved,
          transfers: [...moved.transfers, { from: team.id, to: giver, asset: { kind: 'player', playerId: player.id } }],
        };
        const checked = validateTrade(swapped, league);
        if (!checked.valid) continue;
        whole = swapped;
        result = checked;
        back = { id: player.id, name: player.name, salary: player.salary };
        break;
      }
    }
    if (!result.valid) continue;
    const method = result.teams.find((side) => side.teamId === team.id)?.method;
    found.push({ teamId: team.id, name: team.name, how: (method && HOW[method]) ?? '', ...(back ? { back } : {}), proposal: whole, result });
  }
  // The teams with the most room to spare first.
  return found.sort((a, b) => league.teams[a.teamId].teamSalary - league.teams[b.teamId].teamSalary);
}

/**
 * For a trade in which one team only takes on players (what it sends back is
 * no more than a token: cash, or one second-round pick), the other teams that
 * could take the same players and make it legal. Empty for any other trade.
 */
export function takers(proposal: TradeProposal, league: League): Taker[] {
  const teams = teamsIn(proposal);
  if (teams.length !== 2) return [];
  const sendsPlayers = (team: TeamId) => proposal.transfers.some((t) => t.from === team && t.asset.kind === 'player');
  const givers = teams.filter(sendsPlayers);
  if (givers.length !== 1) return [];
  const giver = givers[0];
  const back = proposal.transfers.filter((t) => t.from !== giver);
  const picksBack = back.filter((t) => t.asset.kind === 'pick');
  if (picksBack.length > 1 || picksBack.some((t) => t.asset.kind === 'pick' && t.asset.round === 1)) return [];
  const outgoing = proposal.transfers.filter((t) => t.from === giver).map((t) => t.asset);
  return canTake(giver, outgoing, league, teams, proposal.date);
}
