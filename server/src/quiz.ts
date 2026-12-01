/**
 * Trades for the "guess the verdict" game: made up at random from the real
 * rosters, legal about half the time, and as easy or as hard to call as the
 * level asks.
 */
import { validateTrade } from './engine/validate.ts';
import type { LevelId } from './levels.ts';
import { SEASONS, expandedLimit } from './seasons.ts';
import type { League, Player, TeamState, TradeProposal, TradeTransfer, ValidationResult } from './types.ts';

/** The cheapest player a quiz trade is built around; smaller deals make dull questions. */
const MIN_HEADLINER = 4_000_000;
const TRIES = 600;
const M = 1_000_000;

type Random = () => number;

/** What a level's trades look like, and how near the line they must fall. */
interface Shape {
  teams: 2 | 3;
  /** The most players one team sends to another. */
  mostPlayers: 1 | 2 | 3;
  /** The answer must be at least this clear, in dollars from flipping. */
  atLeast?: number;
  /** The answer must be at least this close. */
  atMost?: number;
}

const SHAPES: Record<LevelId, Shape> = {
  rookie: { teams: 2, mostPlayers: 1, atLeast: 6 * M },
  pro: { teams: 2, mostPlayers: 2 },
  allstar: { teams: 2, mostPlayers: 3, atMost: 3.5 * M },
  hof: { teams: 3, mostPlayers: 2, atMost: 5 * M },
};

const pick = <T>(items: T[], random: Random): T => items[Math.floor(random() * items.length)];
const sum = (players: Player[]) => players.reduce((total, p) => total + p.salary, 0);

/**
 * Players whose part in a trade can be judged from what the game shows: pay
 * and payrolls. A veto right or a date before which a player can't be moved
 * would make the answer a matter of trivia.
 */
const quizzable = (team: TeamState, date: string) =>
  team.roster.filter(
    (p) =>
      !p.twoWay &&
      !p.noTradeClause &&
      !(p.tradableOn && p.tradableOn > date) &&
      !(p.aggregatableOn && p.aggregatableOn > date),
  );

/** Up to `most` of `pool` whose pay adds up to somewhere near `target`. */
function near(pool: Player[], target: number, most: number, random: Random): Player[] | undefined {
  const low = target * 0.55;
  const high = target * 1.5;
  for (let attempt = 0; attempt < 12; attempt++) {
    const chosen: Player[] = [];
    while (chosen.length < most) {
      const total = sum(chosen);
      if (total >= low && (chosen.length === most - 1 || random() < 0.6)) break;
      const fits = pool.filter((p) => !chosen.includes(p) && total + p.salary <= high);
      if (fits.length === 0) break;
      chosen.push(pick(fits, random));
    }
    if (chosen.length > 0 && sum(chosen) >= low && sum(chosen) <= high) return chosen;
  }
  return undefined;
}

const send = (from: TeamState, to: TeamState, players: Player[]): TradeTransfer[] =>
  players.map((p) => ({ from: from.id, to: to.id, asset: { kind: 'player', playerId: p.id } }));

/** A random trade of the level's shape, not yet checked. */
function candidate(league: League, date: string, shape: Shape, random: Random): TradeProposal | undefined {
  const pool = Object.values(league.teams);
  const teams: TeamState[] = [];
  while (teams.length < shape.teams) {
    teams.push(
      pick(
        pool.filter((t) => !teams.includes(t)),
        random,
      ),
    );
  }
  const rosters = teams.map((team) => quizzable(team, date));
  const headliners = rosters[0].filter((p) => p.salary >= MIN_HEADLINER);
  if (headliners.length === 0) return undefined;

  // The first team's package sets the size of the deal.
  const first = [pick(headliners, random)];
  while (first.length < shape.mostPlayers && random() < 0.35) {
    const extras = rosters[0].filter((p) => !first.includes(p) && p.salary < first[0].salary);
    if (extras.length === 0) break;
    first.push(pick(extras, random));
  }

  // Each team sends to the next, and the last sends back to the first: a swap for two, a ring for three.
  const transfers = send(teams[0], teams[1], first);
  for (let i = 1; i < teams.length; i++) {
    const out = near(rosters[i], sum(first), shape.mostPlayers, random);
    if (!out) return undefined;
    transfers.push(...send(teams[i], teams[(i + 1) % teams.length], out));
  }
  return { transfers, date };
}

/** A random trade of a level's shape, not yet checked; undefined when the teams drawn can't make one. */
export const randomTrade = (league: League, date: string, level: LevelId, random: Random = Math.random) =>
  candidate(league, date, SHAPES[level], random);

/**
 * How far the trade is from turning out the other way, in dollars. For a
 * legal trade, the least room any team has under a hard cap or under what it
 * may take back; for one that fails, how far over it is. A trade decided by
 * roster size has no such margin, and gets none.
 */
function margin(result: ValidationResult, league: League): number | undefined {
  if (result.issues.some((issue) => issue.code === 'ROSTER_OVER')) return undefined;
  const season = SEASONS[league.season];
  // A trade that fails is only as close as its worst failure: every one would have to be fixed.
  const failures = result.issues
    .filter((issue) => issue.severity === 'violation' && issue.data?.excess !== undefined)
    .map((issue) => issue.data!.excess);
  if (failures.length > 0) return Math.max(...failures);

  const gaps: number[] = [];
  for (const team of result.teams) {
    const cap = team.hardCapTriggered ?? team.hardCap;
    if (cap && team.incomingSalary > team.outgoingSalary) {
      gaps.push(Math.abs((cap === 'first' ? season.firstApron : season.secondApron) - team.postTradeApronSalary));
    }
    if (team.method === 'expanded-matching') {
      const room = expandedLimit(team.outgoingSalary, season) - team.incomingSalary;
      if (room >= 0) gaps.push(room);
    }
  }
  return gaps.length > 0 ? Math.min(...gaps) : undefined;
}

/**
 * A trade to guess the verdict of. Which verdict it should have is decided by
 * a coin toss first, and trades are made until one has it: left to chance,
 * most random trades fail, and "not legal" would be the safe guess every time.
 */
export function quizTrade(
  league: League,
  date: string,
  random: Random = Math.random,
  level: LevelId = 'pro',
): TradeProposal {
  const shape = SHAPES[level];
  const wantLegal = random() < 0.5;
  // Kept in case nothing fits the level exactly: the right verdict matters more than the margin.
  let rightVerdict: TradeProposal | undefined;
  let any: TradeProposal | undefined;
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const proposal = candidate(league, date, shape, random);
    if (!proposal) continue;
    any = proposal;
    const result = validateTrade(proposal, league);
    if (result.valid !== wantLegal) continue;
    // A trade exception a team holds isn't shown to the player, so it can't be what makes a trade work.
    if (result.teams.some((team) => team.method === 'exceptions')) continue;
    rightVerdict ??= proposal;
    const by = margin(result, league);
    // Roster size decides nothing above Pro: counting to fifteen is not a hard question.
    if (by === undefined && (shape.atMost !== undefined || !result.valid) && level !== 'pro' && level !== 'rookie') continue;
    if (shape.atLeast !== undefined && by !== undefined && by < shape.atLeast) continue;
    if (shape.atMost !== undefined && (by === undefined || by > shape.atMost)) continue;
    return proposal;
  }
  const fallback = rightVerdict ?? any;
  if (!fallback) throw new Error('No quiz trade could be made from this league.');
  return fallback;
}

const money = (n: number) => `$${(Math.abs(n) / 1e6).toFixed(1)}M`;

/**
 * Two hints for a quiz trade. The first only says where to look, in words
 * that are the same whether the trade is legal or not, so it gives nothing
 * away. The second puts the numbers that decide it side by side and leaves
 * the conclusion to the player.
 */
export function quizHints(result: ValidationResult, league: League): [string, string] {
  const season = SEASONS[league.season];
  const name = (teamId: string) => league.teams[teamId]?.name ?? teamId;
  const added = (teamId: string) => {
    const team = result.teams.find((t) => t.teamId === teamId)!;
    return team.incomingSalary - team.outgoingSalary;
  };
  const capRoom = (teamId: string) => {
    const team = result.teams.find((t) => t.teamId === teamId)!;
    const level = team.hardCap;
    return level ? (level === 'first' ? season.firstApron : season.secondApron) - team.preTradeApronSalary : undefined;
  };

  const look = {
    roster: 'Count how many players each team would end up with. A team can carry 15.',
    hardCap: "Look at each team's room under its hard cap, and at how much payroll it adds.",
    apron: 'Where a team finishes against the aprons decides how much salary it may take back.',
    matching: 'Compare what each team sends with what it takes back. Over the cap, there is a limit to the difference.',
  };

  const failing = result.issues.find((issue) => issue.severity === 'violation');
  if (failing?.teamId) {
    const team = result.teams.find((t) => t.teamId === failing.teamId)!;
    const who = name(failing.teamId);
    switch (failing.code) {
      case 'ROSTER_OVER':
      case 'ROSTER_UNDER':
        return [look.roster, `${who} has ${team.preRosterCount} players now. Count the ones leaving and the ones arriving.`];
      case 'HARD_CAP':
        return [
          look.hardCap,
          `${who} adds ${money(added(failing.teamId))} in payroll and has ${money(capRoom(failing.teamId) ?? 0)} of room under its hard cap.`,
        ];
      case 'FIRST_APRON_TAKEBACK':
      case 'SECOND_APRON_AGGREGATION':
        return [
          look.apron,
          `${who} would finish at ${money(team.postTradeApronSalary)}. The first apron is ${money(season.firstApron)} and the second is ${money(season.secondApron)}.`,
        ];
      default:
        return [
          look.matching,
          `${who} sends ${money(team.outgoingSalary)} and would take back ${money(team.incomingSalary)}: ${Math.round((team.incomingSalary / Math.max(team.outgoingSalary, 1)) * 100)}% of it.`,
        ];
    }
  }

  // Legal, or failing for a reason with no team: point at the closest call, the team adding the most payroll.
  const taker = [...result.teams].sort((a, b) => added(b.teamId) - added(a.teamId))[0];
  const who = name(taker.teamId);
  const room = capRoom(taker.teamId);
  if (room !== undefined && added(taker.teamId) > 0 && room < added(taker.teamId) * 4) {
    return [look.hardCap, `${who} adds ${money(added(taker.teamId))} in payroll and has ${money(room)} of room under its hard cap.`];
  }
  if (taker.preRosterCount !== undefined && taker.postRosterCount !== undefined && taker.postRosterCount >= 15) {
    return [look.roster, `${who} has ${taker.preRosterCount} players now. Count the ones leaving and the ones arriving.`];
  }
  return [
    look.matching,
    `${who} sends ${money(taker.outgoingSalary)} and would take back ${money(taker.incomingSalary)}: ${Math.round((taker.incomingSalary / Math.max(taker.outgoingSalary, 1)) * 100)}% of it.`,
  ];
}

/**
 * The kinds of trade in a batch of Blitz trades, in order, for each level of
 * Blitz: quick to read at first, closer as the round goes on.
 */
const BLITZ: Record<LevelId, LevelId[]> = {
  rookie: ['rookie', 'rookie', 'rookie', 'rookie', 'rookie', 'rookie', 'rookie', 'rookie', 'rookie', 'rookie'],
  pro: ['rookie', 'rookie', 'rookie', 'pro', 'rookie', 'pro', 'rookie', 'pro', 'pro', 'pro'],
  allstar: ['pro', 'pro', 'allstar', 'pro', 'allstar', 'pro', 'allstar', 'allstar', 'pro', 'allstar'],
  hof: ['allstar', 'allstar', 'hof', 'allstar', 'hof', 'allstar', 'hof', 'hof', 'allstar', 'hof'],
};

/** A batch of trades to call against the clock. */
export const blitzTrades = (
  league: League,
  date: string,
  random: Random = Math.random,
  level: LevelId = 'pro',
): TradeProposal[] => BLITZ[level].map((kind) => quizTrade(league, date, random, kind));

/** The day a challenge's trades are dated: `day` days after the start of 2026, so the same code always deals the same trades. */
export const challengeDate = (day: number) => new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10);
