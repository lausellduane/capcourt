/**
 * GM mode: a team is over a payroll line and has to get under it in a few
 * legal trades. Each trade made changes the league for the next one, so the
 * league here is rebuilt from the real one by replaying the mission's trades.
 */
import { capBefore, millions } from './capView.ts';
import { checkSalary } from './engine/salary.ts';
import { validateTrade } from './engine/validate.ts';
import type { GmMission, GmProgress, GmState, GoalLine } from './gamePuzzles.ts';
import type { LevelId } from './levels.ts';
import { SEASONS } from './seasons.ts';
import type { HardCapLevel, League, Player, TeamState, TradeProposal, ValidationResult } from './types.ts';

export const LINE_NAME: Record<GoalLine, string> = {
  tax: 'the luxury tax',
  first: 'the first apron',
  second: 'the second apron',
};

/** How far over the line a level's team may be, and how many trades it gets. */
const SHAPE: Record<LevelId, { least: number; most: number; moves: number; locked: number }> = {
  rookie: { least: 0, most: 4_000_000, moves: 3, locked: 0 },
  pro: { least: 3_000_000, most: 9_000_000, moves: 3, locked: 1 },
  allstar: { least: 7_000_000, most: 13_000_000, moves: 2, locked: 2 },
  hof: { least: 11_000_000, most: 40_000_000, moves: 2, locked: 3 },
};

/** The team's best-paid players, the ones a real front office would not move to save money. */
const bestPaid = (team: TeamState, count: number) =>
  team.roster
    .filter((p) => !p.twoWay)
    .sort((a, b) => b.salary - a.salary)
    .slice(0, count);

const stricter = (a?: HardCapLevel, b?: HardCapLevel) => (a === 'first' || b === 'first' ? 'first' : (a ?? b));

/** The league as it stands once a legal trade has been made. Players move; picks and cash are not tracked. */
export function applyTrade(league: League, proposal: TradeProposal, result: ValidationResult): League {
  const teams: Record<string, TeamState> = { ...league.teams };
  for (const summary of result.teams) {
    const team = league.teams[summary.teamId];
    teams[team.id] = {
      ...team,
      roster: [...team.roster],
      teamSalary: summary.postTradeTeamSalary,
      apronSalary: team.apronSalary === undefined ? undefined : summary.postTradeApronSalary,
      rosterCount: summary.postRosterCount ?? team.rosterCount,
      hardCap: stricter(team.hardCap, summary.hardCapTriggered),
    };
  }
  for (const t of proposal.transfers) {
    if (t.asset.kind !== 'player') continue;
    const id = t.asset.playerId;
    const player = teams[t.from].roster.find((p) => p.id === id);
    if (!player) continue;
    teams[t.from].roster = teams[t.from].roster.filter((p) => p.id !== id);
    teams[t.to].roster.push(player);
  }
  return { ...league, teams };
}

/** The league after a mission's trades, in order. A trade that isn't legal where it falls is left out. */
export function replay(league: League, trades: TradeProposal[]): League {
  let now = league;
  for (const proposal of trades) {
    const result = validateTrade(proposal, now);
    if (result.valid) now = applyTrade(now, proposal, result);
  }
  return now;
}

/** How far a team's payroll is above a line: zero or less means it is under. */
export function overLine(team: TeamState, line: GoalLine, league: League): number {
  const season = SEASONS[league.season];
  return line === 'tax'
    ? team.teamSalary - season.luxuryTax
    : (team.apronSalary ?? team.teamSalary) - (line === 'first' ? season.firstApron : season.secondApron);
}

/** The line a team is over that it could be asked to get under: the nearest one below its payroll. */
function lineOver(team: TeamState, league: League): GoalLine | undefined {
  return (['second', 'first', 'tax'] as const).find((line) => overLine(team, line, league) > 0);
}

const movable = (team: TeamState, date: string) =>
  team.roster.filter((p) => !p.twoWay && !p.noTradeClause && !(p.tradableOn && p.tradableOn > date));

const say = (from: TeamState, out: Player, to: TeamState, back: Player) =>
  `${from.name} sends ${out.name} (${millions(out.salary)}) to the ${to.name} for ${back.name} (${millions(back.salary)}).`;

/**
 * A legal one-for-one trade that cuts the team's payroll: the one that gets
 * under the line with least to spare if any does, else the biggest cut found.
 */
function bestCut(
  league: League,
  teamId: string,
  line: GoalLine,
  date: string,
  random: () => number,
  locked: ReadonlySet<string> = new Set(),
  samples = 400,
) {
  const team = league.teams[teamId];
  const need = overLine(team, line, league);
  const mine = movable(team, date).filter((p) => !locked.has(p.id));
  const others = Object.values(league.teams).filter((t) => t.id !== teamId);
  let best: { proposal: TradeProposal; result: ValidationResult; cut: number; text: string } | undefined;
  for (let i = 0; i < samples && mine.length > 0; i++) {
    const out = mine[Math.floor(random() * mine.length)];
    const partner = others[Math.floor(random() * others.length)];
    const pool = movable(partner, date).filter((p) => p.salary < out.salary);
    if (pool.length === 0) continue;
    const back = pool[Math.floor(random() * pool.length)];
    const cut = out.salary - back.salary;
    // Worth checking only if it beats what is in hand: enough with less to spare, or more when nothing is enough.
    const better = !best || (best.cut >= need ? cut >= need && cut < best.cut : cut > best.cut);
    if (!better) continue;
    const proposal: TradeProposal = {
      transfers: [
        { from: teamId, to: partner.id, asset: { kind: 'player', playerId: out.id } },
        { from: partner.id, to: teamId, asset: { kind: 'player', playerId: back.id } },
      ],
      date,
    };
    const result = validateTrade(proposal, league);
    if (result.valid) best = { proposal, result, cut, text: say(team, out, partner, back) };
  }
  return best;
}

/** Trades that get the team under the line in at most `moves`, or undefined if this search finds none. */
function solve(
  league: League,
  teamId: string,
  line: GoalLine,
  moves: number,
  date: string,
  random: () => number,
  locked: ReadonlySet<string>,
) {
  let now = league;
  const steps: string[] = [];
  for (let move = 0; move < moves; move++) {
    const cut = bestCut(now, teamId, line, date, random, locked);
    if (!cut) return undefined;
    now = applyTrade(now, cut.proposal, cut.result);
    steps.push(cut.text);
    if (overLine(now.teams[teamId], line, now) <= 0) return steps;
  }
  return undefined;
}

export function gmMission(
  league: League,
  date: string,
  random: () => number = Math.random,
  level: LevelId = 'pro',
): GmMission {
  const shape = SHAPE[level];
  const candidates = Object.values(league.teams)
    .map((team) => ({ team, line: lineOver(team, league) }))
    .filter((c): c is { team: TeamState; line: GoalLine } => c.line !== undefined);
  // Teams the level suits first, in a random order; then the rest, in case none of those can be solved.
  const shuffled = candidates
    .map((c) => {
      const over = overLine(c.team, c.line, league);
      return { ...c, order: random() + (over >= shape.least && over <= shape.most ? 0 : 1) };
    })
    .sort((a, b) => a.order - b.order);
  // With the level's players locked if any team can still do it; with fewer locked before there is no mission at all.
  for (let count = shape.locked; count >= 0; count--) {
    for (const { team, line } of shuffled) {
      const locked = bestPaid(team, count);
      const solution = solve(league, team.id, line, shape.moves, date, random, new Set(locked.map((p) => p.id)));
      if (!solution) continue;
      return {
        team: { id: team.id, name: team.name },
        line,
        moves: shape.moves,
        locked: locked.map((p) => ({ id: p.id, name: p.name })),
        par: solution.length,
        solution,
        date,
      };
    }
  }
  throw new Error('No GM mission could be made from this league.');
}

/** Where the mission's team stands after the trades made so far. */
export function gmState(league: League, progress: GmProgress): GmState {
  const now = replay(league, progress.trades);
  const team = now.teams[progress.teamId];
  if (!team) throw new Error(`Unknown team "${progress.teamId}".`);
  const season = SEASONS[now.season];
  const summary = checkSalary({ team, outgoing: [], incoming: [], date: '', season }).summary;
  const over = overLine(team, progress.line, now);
  const locked = new Set(progress.locked ?? []);
  return {
    standing: {
      ...capBefore(summary, {
        salaryCap: season.salaryCap,
        luxuryTax: season.luxuryTax,
        firstApron: season.firstApron,
        secondApron: season.secondApron,
      }),
      players: team.rosterCount,
    },
    over,
    done: over <= 0,
    roster: team.roster
      .filter((p) => !p.twoWay)
      .sort((a, b) => b.salary - a.salary)
      .map((p) => ({ id: p.id, name: p.name, salary: p.salary, locked: locked.has(p.id) })),
  };
}

/** A legal trade from where the mission stands that moves it forward, in words; undefined if none is found. */
export function gmHint(league: League, progress: GmProgress, date: string, random: () => number = Math.random) {
  const now = replay(league, progress.trades);
  return bestCut(now, progress.teamId, progress.line, date, random, new Set(progress.locked ?? []))?.text;
}
