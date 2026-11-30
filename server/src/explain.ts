/**
 * Why a legal trade is legal: for each team, the rule that let it take back
 * the salary it did, in plain words.
 */
import { ALLOWANCE, SEASONS, expandedLimit } from './seasons.ts';
import type { SeasonConstants } from './seasons.ts';
import type { HardCapLevel, League, TeamSummary, ValidationResult } from './types.ts';

const money = (n: number) => `$${(n / 1e6).toFixed(1)}M`;
const apron = (level: HardCapLevel, season: SeasonConstants) =>
  level === 'first' ? season.firstApron : season.secondApron;

/** Which step of the take-back allowance applies to this much outgoing salary. */
function allowance(outgoing: number, season: SeasonConstants): string {
  const double = 2 * outgoing + ALLOWANCE;
  const plus = outgoing + season.expandedAdd;
  const quarter = 1.25 * outgoing + ALLOWANCE;
  if (quarter >= Math.min(double, plus)) return '125% of what it sends, plus $250K';
  return double <= plus ? 'double what it sends, plus $250K' : `what it sends plus ${money(season.expandedAdd)}`;
}

function teamReason(team: TeamSummary, name: string, season: SeasonConstants): string {
  const sent = money(team.outgoingSalary);
  const got = money(team.incomingSalary);
  let reason: string;
  // The hard cap a method brings with it, whether or not the team was under it already.
  let brings: HardCapLevel | undefined;

  switch (team.method) {
    case 'cap-room':
      reason = `${name} finishes at or under the salary cap, so the ${got} coming in fits in cap room and nothing has to match.`;
      break;
    case 'matching':
      reason =
        team.incomingSalary <= team.outgoingSalary
          ? `${name} sends ${sent} and takes back ${got}. Each player coming in costs no more than one going out, a swap any team can make.`
          : `${name} sends ${sent} and takes back ${got}. Each player coming in fits within the salary of one going out.`;
      break;
    case 'aggregated-matching':
      reason = `${name} sends ${sent} and takes back ${got}, no more than it sends. It has to add its outgoing salaries together to do that, which only a team finishing below the second apron may do.`;
      brings = 'second';
      break;
    case 'expanded-matching': {
      const limit = expandedLimit(team.outgoingSalary, season);
      reason =
        team.incomingSalary <= limit
          ? `${name} sends ${sent} and takes back ${got}, more than it sends. A team finishing below the first apron may take back ${allowance(team.outgoingSalary, season)}: here, up to ${money(limit)}.`
          : `${name} sends ${sent} and takes back ${got}, more than it sends. A team finishing below the first apron may take back extra salary for each player it sends, and every player coming in fits that way.`;
      brings = 'first';
      break;
    }
    case 'exceptions':
      reason = `${name} takes the ${got} coming in into a trade exception it already holds, so nothing has to match.`;
      break;
    default:
      reason =
        team.incomingSalary > 0
          ? `${name} takes back only minimum-salary players, who can always be added without matching.`
          : `${name} takes back no salary, so there is nothing to match.`;
  }

  if (team.hardCapTriggered) {
    const room = apron(team.hardCapTriggered, season) - team.postTradeApronSalary;
    reason += ` Doing it this way hard-caps them at the ${team.hardCapTriggered} apron for the rest of the season; they finish ${money(room)} below it.`;
  } else if (brings && team.hardCap) {
    const room = apron(team.hardCap, season) - team.postTradeApronSalary;
    reason += ` That would hard-cap them, but they are already hard-capped at the ${team.hardCap} apron and finish ${money(room)} below it.`;
  }
  return reason;
}

/** One reason per team, in the order the teams appear. Empty when the trade isn't legal. */
export function whyItWorks(result: ValidationResult, league: League): string[] {
  if (!result.valid) return [];
  const season = SEASONS[league.season];
  return result.teams.map((team) => teamReason(team, league.teams[team.teamId]?.name ?? team.teamId, season));
}
