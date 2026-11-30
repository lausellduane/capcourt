import { ALLOWANCE, expandedLimit } from '../seasons.ts';
import type { SeasonConstants } from '../seasons.ts';
import type {
  HardCapLevel,
  Issue,
  Player,
  SalaryMethod,
  TeamState,
  TeamSummary,
} from '../types.ts';

export const money = (n: number) => `$${(n / 1e6).toFixed(2)}M`;

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "2026-12-15" as "December 15"; the year is added when it differs from `today`'s. */
export function sayDate(iso: string, today: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const text = `${MONTHS[month - 1]} ${day}`;
  return iso.slice(0, 4) === today.slice(0, 4) ? text : `${text}, ${year}`;
}

export interface IncomingPlayer {
  player: Player;
  /** Salary plus any unwaived trade bonus. */
  salary: number;
}

interface Plan {
  method: SalaryMethod;
  trigger?: HardCapLevel;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Lower is less restrictive. */
const rank = (t?: HardCapLevel) => (t === 'first' ? 2 : t === 'second' ? 1 : 0);

const strictest = (a?: HardCapLevel, b?: HardCapLevel) => (rank(a) >= rank(b) ? a : b);

/** Can every incoming salary be assigned to one outgoing player without combining outgoing salaries? */
function canPack(incoming: number[], capacities: number[]): boolean {
  const items = [...incoming].sort((a, b) => b - a);
  const left = [...capacities];
  const place = (i: number): boolean => {
    if (i === items.length) return true;
    for (let b = 0; b < left.length; b++) {
      if (left[b] >= items[i]) {
        left[b] -= items[i];
        if (place(i + 1)) return true;
        left[b] += items[i];
      }
    }
    return false;
  };
  return place(0);
}

/**
 * Ways to match `incoming` against the outgoing players, least restrictive
 * first, ignoring whether the team can live with the hard cap each triggers.
 */
function matchingPlans(
  incoming: number[],
  outgoing: number[],
  aggregatable: number[],
  season: SeasonConstants,
): Plan[] {
  if (incoming.length === 0) return [{ method: 'none' }];
  const total = sum(incoming);
  const pool = sum(aggregatable);
  const plans: Plan[] = [];
  if (canPack(incoming, outgoing)) plans.push({ method: 'matching' });
  if (aggregatable.length > 1 && total <= pool) {
    plans.push({ method: 'aggregated-matching', trigger: 'second' });
  }
  if (
    canPack(incoming, outgoing.map((s) => expandedLimit(s, season))) ||
    (aggregatable.length > 1 && total <= expandedLimit(pool, season))
  ) {
    plans.push({ method: 'expanded-matching', trigger: 'first' });
  }
  return plans;
}

export interface SalaryCheckInput {
  team: TeamState;
  outgoing: Player[];
  incoming: IncomingPlayer[];
  date: string;
  season: SeasonConstants;
}

export function checkSalary(input: SalaryCheckInput): { summary: TeamSummary; issues: Issue[] } {
  const { team, outgoing, incoming, date, season } = input;
  const issues: Issue[] = [];

  const outgoingSalary = sum(outgoing.map((p) => p.salary));
  const incomingSalary = sum(incoming.map((p) => p.salary));
  const delta = incomingSalary - outgoingSalary;
  const preApron = team.apronSalary ?? team.teamSalary;
  const postApron = preApron + delta;
  const postCap = team.teamSalary + delta;

  const summary: TeamSummary = {
    teamId: team.id,
    outgoingSalary,
    incomingSalary,
    preTradeTeamSalary: team.teamSalary,
    postTradeTeamSalary: postCap,
    preTradeApronSalary: preApron,
    postTradeApronSalary: postApron,
    method: 'none',
    hardCap: team.hardCap,
  };

  const capLevel = (level: HardCapLevel) =>
    level === 'first' ? season.firstApron : season.secondApron;

  if (team.hardCap && delta > 0 && postApron > capLevel(team.hardCap)) {
    issues.push({
      code: 'HARD_CAP',
      severity: 'violation',
      teamId: team.id,
      message: `${team.name} is hard-capped at the ${team.hardCap} apron (${money(capLevel(team.hardCap))}) and would finish at ${money(postApron)}.`,
      data: { excess: postApron - capLevel(team.hardCap) },
    });
  }

  // Minimum-salary players are absorbed with the minimum exception.
  const toMatch = incoming.filter((p) => !p.player.minimumContract);
  if (toMatch.length === 0) return { summary, issues };

  if (postCap <= season.salaryCap + ALLOWANCE) {
    summary.method = 'cap-room';
    return { summary, issues };
  }

  const outSalaries = outgoing.map((p) => p.salary);
  const aggregatable = outgoing
    .filter((p) => !p.aggregatableOn || p.aggregatableOn <= date)
    .map((p) => p.salary);
  const feasible = (t?: HardCapLevel) => !t || postApron <= capLevel(t);

  // Try every split of incoming players between trade exceptions and matching.
  const exceptions = (team.tradeExceptions ?? []).filter((e) => !e.expires || e.expires >= date);
  let best: (Plan & { exceptionsUsed: number }) | undefined;
  const assignment: number[] = new Array(toMatch.length).fill(-1);
  const tryAssignments = (i: number) => {
    if (i < toMatch.length) {
      for (let e = -1; e < exceptions.length; e++) {
        assignment[i] = e;
        tryAssignments(i + 1);
      }
      return;
    }
    let trigger: HardCapLevel | undefined;
    let used = 0;
    for (let e = 0; e < exceptions.length; e++) {
      const absorbed = sum(toMatch.filter((_, k) => assignment[k] === e).map((p) => p.salary));
      if (absorbed > exceptions[e].amount) return;
      if (absorbed > 0) {
        used++;
        trigger = strictest(trigger, exceptions[e].hardCap);
      }
    }
    const rest = toMatch.filter((_, k) => assignment[k] === -1).map((p) => p.salary);
    for (const plan of matchingPlans(rest, outSalaries, aggregatable, season)) {
      const combined = strictest(trigger, plan.trigger);
      if (!feasible(combined)) continue;
      const method = rest.length === 0 ? 'exceptions' : plan.method;
      const better =
        !best ||
        rank(combined) < rank(best.trigger) ||
        (rank(combined) === rank(best.trigger) && used < best.exceptionsUsed);
      if (better) best = { method, trigger: combined, exceptionsUsed: used };
    }
  };
  tryAssignments(0);

  if (best) {
    summary.method = best.method;
    // Only report a hard cap the team isn't already under.
    if (best.trigger && rank(best.trigger) > rank(team.hardCap)) {
      summary.hardCapTriggered = best.trigger;
    }
    return { summary, issues };
  }

  summary.method = 'failed';
  const need = sum(toMatch.map((p) => p.salary));
  const pool = outgoingSalary;
  const fail = (code: Issue['code'], message: string, data?: Record<string, number>) =>
    issues.push({ code, severity: 'violation', teamId: team.id, message, data });

  const needList = toMatch.map((p) => p.salary);
  const worksWithoutRestriction = matchingPlans(needList, outSalaries, outSalaries, season).some(
    (plan) => feasible(plan.trigger),
  );

  if (outgoingSalary === 0) {
    fail(
      'NO_MATCHING_SALARY',
      `${team.name} is over the cap and sends out no salary, so it has no way to absorb ${money(need)}.`,
      { incoming: need },
    );
  } else if (worksWithoutRestriction) {
    fail(
      'AGGREGATION_RESTRICTED',
      `${team.name} would need to combine the salary of a recently acquired player with others, which isn't allowed yet.`,
    );
  } else if (need <= pool) {
    fail(
      'SECOND_APRON_AGGREGATION',
      `${team.name} would finish above the second apron (${money(postApron)} vs ${money(season.secondApron)}), so it can't combine outgoing salaries. Each incoming player must fit within a single outgoing player's salary.`,
      { excess: postApron - season.secondApron },
    );
  } else if (postApron > season.firstApron) {
    fail(
      'FIRST_APRON_TAKEBACK',
      `${team.name} would finish above the first apron (${money(postApron)} vs ${money(season.firstApron)}), so it can't take back more salary than it sends. Incoming ${money(need)} vs outgoing ${money(pool)}.`,
      { excess: need - pool, incoming: need, outgoing: pool },
    );
  } else {
    const max = expandedLimit(pool, season);
    fail(
      'SALARY_MISMATCH',
      `${team.name} sends out ${money(pool)} and can take back at most ${money(max)}, but would receive ${money(need)}.`,
      { excess: need - max, incoming: need, outgoing: pool, maxIncoming: max },
    );
  }
  return { summary, issues };
}
