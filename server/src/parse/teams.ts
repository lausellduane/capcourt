import type { TeamId } from '../types.ts';

/** [id, city, nickname, ...other spoken names] */
const TEAMS: [TeamId, string, string, ...string[]][] = [
  ['ATL', 'Atlanta', 'Hawks'],
  ['BOS', 'Boston', 'Celtics', 'Cs', 'Beantown'],
  ['BKN', 'Brooklyn', 'Nets'],
  ['CHA', 'Charlotte', 'Hornets'],
  ['CHI', 'Chicago', 'Bulls', 'Windy City'],
  ['CLE', 'Cleveland', 'Cavaliers', 'Cavs'],
  ['DAL', 'Dallas', 'Mavericks', 'Mavs'],
  ['DEN', 'Denver', 'Nuggets', 'Mile High'],
  ['DET', 'Detroit', 'Pistons', 'Motor City'],
  ['GSW', 'Golden State', 'Warriors', 'Dubs', 'Bay', 'Bay Area', 'Golden State Dubs'],
  ['HOU', 'Houston', 'Rockets', 'H Town'],
  ['IND', 'Indiana', 'Pacers', 'Indy'],
  ['LAC', 'LA Clippers', 'Clippers', 'Los Angeles Clippers', 'Clips'],
  ['LAL', 'LA Lakers', 'Lakers', 'Los Angeles Lakers'],
  ['MEM', 'Memphis', 'Grizzlies', 'Grizz'],
  ['MIA', 'Miami', 'Heat', 'South Beach'],
  ['MIL', 'Milwaukee', 'Bucks'],
  ['MIN', 'Minnesota', 'Timberwolves', 'Wolves', 'TWolves', 'Timber Wolves', 'T Wolves'],
  ['NOP', 'New Orleans', 'Pelicans', 'Pels', 'NOLA'],
  ['NYK', 'New York', 'Knicks', 'Big Apple'],
  ['OKC', 'Oklahoma City', 'Thunder'],
  ['ORL', 'Orlando', 'Magic'],
  ['PHI', 'Philadelphia', '76ers', 'Sixers', 'Philly', 'Seventy Sixers', 'Seventy Six ers'],
  ['PHX', 'Phoenix', 'Suns'],
  ['POR', 'Portland', 'Trail Blazers', 'Blazers', 'Rip City'],
  ['SAC', 'Sacramento', 'Kings'],
  ['SAS', 'San Antonio', 'Spurs'],
  ['TOR', 'Toronto', 'Raptors', 'Raps'],
  ['UTA', 'Utah', 'Jazz'],
  ['WAS', 'Washington', 'Wizards', 'DC'],
];

/** Lowercase, strip accents and punctuation: "Dončić" -> "doncic". */
export const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/-/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const lookup = new Map<string, TeamId>();
const displayNames = new Map<TeamId, string>();
for (const [id, city, nickname, ...aliases] of TEAMS) {
  displayNames.set(id, nickname);
  for (const name of [id, city, nickname, `${city} ${nickname}`, ...aliases]) {
    lookup.set(normalize(name), id);
  }
}

/** Resolves an abbreviation, city, nickname or full name to a team id. */
export function resolveTeam(text: string): TeamId | undefined {
  const key = normalize(text).replace(/^the /, '');
  return lookup.get(key);
}

export const teamNickname = (id: TeamId) => displayNames.get(id) ?? id;
