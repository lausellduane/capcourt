/**
 * The "who is it?" game: a player is described a clue at a time, from his
 * place on a kind of team down to his initials, and the fewer clues it takes
 * to name him the better.
 */
import { capBefore } from './capView.ts';
import type { Zone } from './capView.ts';
import { checkSalary } from './engine/salary.ts';
import type { WhoGuess, WhoPuzzle } from './gamePuzzles.ts';
import type { LevelId } from './levels.ts';
import { resolvePlayer } from './parse/players.ts';
import { SEASONS } from './seasons.ts';
import type { League, Player, TeamState } from './types.ts';

/** The least a level's players are paid: the better paid, the better known. */
const LEAST: Record<LevelId, number> = {
  rookie: 28_000_000,
  pro: 14_000_000,
  allstar: 6_000_000,
  hof: 2_500_000,
};

const ZONE_CLUE: Record<Zone, string> = {
  room: 'has cap room',
  over: 'is over the cap but under the luxury tax',
  tax: 'is in the luxury tax',
  first: 'is over the first apron',
  second: 'is over the second apron',
};

const ORDINAL = [
  'highest',
  'second-highest',
  'third-highest',
  'fourth-highest',
  'fifth-highest',
  'sixth-highest',
  'seventh-highest',
  'eighth-highest',
  'ninth-highest',
  'tenth-highest',
];

/** Each division's teams; the first three divisions are the East. */
const DIVISIONS: [name: string, teams: string[]][] = [
  ['Atlantic', ['BOS', 'BKN', 'NYK', 'PHI', 'TOR']],
  ['Central', ['CHI', 'CLE', 'DET', 'IND', 'MIL']],
  ['Southeast', ['ATL', 'CHA', 'MIA', 'ORL', 'WAS']],
  ['Northwest', ['DEN', 'MIN', 'OKC', 'POR', 'UTA']],
  ['Pacific', ['GSW', 'LAC', 'LAL', 'PHX', 'SAC']],
  ['Southwest', ['DAL', 'HOU', 'MEM', 'NOP', 'SAS']],
];

/** Where a team plays, or nothing for a team that isn't one of the thirty. */
function placeOf(teamId: string): { conference: string; division: string } | undefined {
  const at = DIVISIONS.findIndex(([, teams]) => teams.includes(teamId));
  return at < 0 ? undefined : { conference: at < 3 ? 'Eastern' : 'Western', division: DIVISIONS[at][0] };
}

const millions = (n: number) => `$${(n / 1e6).toFixed(1)}M`;

function zoneOf(team: TeamState, league: League): Zone {
  const season = SEASONS[league.season];
  const summary = checkSalary({ team, outgoing: [], incoming: [], date: '', season }).summary;
  return capBefore(summary, {
    salaryCap: season.salaryCap,
    luxuryTax: season.luxuryTax,
    firstApron: season.firstApron,
    secondApron: season.secondApron,
  }).zone;
}

/**
 * The clues for a player, vaguest first. Each one narrows it down; the last all but gives him away.
 *
 * The first is already a fair guess for someone who knows the league: his
 * conference, where his team sits against the cap, and where he ranks on its
 * payroll together leave a handful of players. The second, his pay to within
 * $5M, usually leaves one or two.
 *
 * The two hardest levels aren't told the conference in the first clue, which
 * about doubles who it could be; the division, third, still gives it later.
 */
export function cluesFor(
  player: Player,
  team: TeamState,
  league: League,
  date: string,
  level: LevelId = 'pro',
): string[] {
  const paid = team.roster.filter((p) => !p.twoWay).sort((a, b) => b.salary - a.salary);
  const rank = paid.findIndex((p) => p.id === player.id);
  const low = Math.floor(player.salary / 5e6) * 5;
  const quirk = player.noTradeClause
    ? ' He can veto any trade.'
    : player.tradableOn && player.tradableOn > date
      ? " He signed recently and can't be traded yet."
      : player.tradeBonus
        ? ' His contract has a trade bonus.'
        : player.minimumContract
          ? ' He is on a minimum contract.'
          : '';
  const initials = player.name
    .split(/\s+/)
    .filter((word) => /^[A-Za-z]/.test(word))
    .map((word) => `${word[0].toUpperCase()}.`)
    .join(' ');
  const place = placeOf(team.id);
  const standing = rank < ORDINAL.length ? `the ${ORDINAL[rank]}-paid player` : 'outside the ten best-paid players';
  const conference = level === 'allstar' || level === 'hof' ? undefined : place?.conference;
  const kind = conference ? `${conference === 'Eastern' ? 'an' : 'a'} ${conference} Conference team` : 'a team';
  return [
    `He is ${standing} on ${kind} that ${ZONE_CLUE[zoneOf(team, league)]}.`,
    `He earns between $${low}M and $${low + 5}M this season.${quirk}`,
    place ? `His team plays in the ${place.division} Division.` : `His team has ${paid.length} players on standard contracts.`,
    `He earns ${millions(player.salary)}.`,
    `He plays for the ${team.name}.`,
    `His initials are ${initials}`,
  ];
}

export function whoPuzzle(
  league: League,
  date: string,
  random: () => number = Math.random,
  level: LevelId = 'pro',
): WhoPuzzle {
  const pool = Object.values(league.teams).flatMap((team) =>
    team.roster.filter((p) => !p.twoWay && p.salary >= LEAST[level]).map((player) => ({ player, team })),
  );
  if (pool.length === 0) throw new Error('No player for the who-is-it game could be found in this league.');
  const { player, team } = pool[Math.floor(random() * pool.length)];
  return {
    id: player.id,
    clues: cluesFor(player, team, league, date, level),
    answer: { name: player.name, team: team.name, salary: player.salary },
  };
}

/**
 * Whether what was said or typed names the player. A name that could be
 * several players, or nobody, is not a wrong guess: it costs nothing.
 */
export function whoGuess(league: League, playerId: string, text: string): WhoGuess {
  const heard = resolvePlayer(text, league);
  if (heard.status === 'found') {
    return heard.match.player.id === playerId
      ? { result: 'right' }
      : { result: 'wrong', heard: heard.match.player.name };
  }
  if (heard.status === 'ambiguous') {
    // "Williams" when he is one of the Williamses: right family, but say which.
    const names = heard.candidates.map((c) => c.player.name);
    return { result: 'unclear', say: `That could be ${names.slice(0, 3).join(' or ')}. Say the full name.` };
  }
  return { result: 'unclear', say: "I don't know that name. Try the full name." };
}
