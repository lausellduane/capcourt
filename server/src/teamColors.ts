/**
 * The 30 teams and the colours the app wears for each. `accent` and `second`
 * are each team's colours nudged brighter where needed so they stay readable
 * on the app's dark background; they are close to, not exactly, the official
 * values. The app reads them from here (src/teams.ts), and so does the rumor review page.
 */
export interface TeamColors {
  id: string;
  name: string;
  accent: string;
  second: string;
}

export const TEAMS: TeamColors[] = [
  { id: 'ATL', name: 'Atlanta Hawks', accent: '#E03A3E', second: '#C1D32F' },
  { id: 'BOS', name: 'Boston Celtics', accent: '#00A651', second: '#BA9653' },
  { id: 'BKN', name: 'Brooklyn Nets', accent: '#E5E5E5', second: '#777D84' },
  { id: 'CHA', name: 'Charlotte Hornets', accent: '#00B2C8', second: '#7B4FBF' },
  { id: 'CHI', name: 'Chicago Bulls', accent: '#CE1141', second: '#8A8D8F' },
  { id: 'CLE', name: 'Cleveland Cavaliers', accent: '#B5124A', second: '#FDBB30' },
  { id: 'DAL', name: 'Dallas Mavericks', accent: '#2B8FE0', second: '#B8C4CA' },
  { id: 'DEN', name: 'Denver Nuggets', accent: '#FEC524', second: '#1D428A' },
  { id: 'DET', name: 'Detroit Pistons', accent: '#2F6FE0', second: '#C8102E' },
  { id: 'GSW', name: 'Golden State Warriors', accent: '#FFC72C', second: '#1D428A' },
  { id: 'HOU', name: 'Houston Rockets', accent: '#CE1141', second: '#C4CED4' },
  { id: 'IND', name: 'Indiana Pacers', accent: '#FDBB30', second: '#1B4AA0' },
  { id: 'LAC', name: 'LA Clippers', accent: '#C8102E', second: '#1D428A' },
  { id: 'LAL', name: 'Los Angeles Lakers', accent: '#FDB927', second: '#552583' },
  { id: 'MEM', name: 'Memphis Grizzlies', accent: '#5D76A9', second: '#F5B112' },
  { id: 'MIA', name: 'Miami Heat', accent: '#E0113A', second: '#F9A01B' },
  { id: 'MIL', name: 'Milwaukee Bucks', accent: '#1F9D55', second: '#EEE1C6' },
  { id: 'MIN', name: 'Minnesota Timberwolves', accent: '#78BE20', second: '#236192' },
  { id: 'NOP', name: 'New Orleans Pelicans', accent: '#B4975A', second: '#C8102E' },
  { id: 'NYK', name: 'New York Knicks', accent: '#F58426', second: '#006BB6' },
  { id: 'OKC', name: 'Oklahoma City Thunder', accent: '#1A8FD8', second: '#EF3B24' },
  { id: 'ORL', name: 'Orlando Magic', accent: '#1A8FD8', second: '#C4CED4' },
  { id: 'PHI', name: 'Philadelphia 76ers', accent: '#1A7FD4', second: '#ED174C' },
  { id: 'PHX', name: 'Phoenix Suns', accent: '#E56020', second: '#5F3FA6' },
  { id: 'POR', name: 'Portland Trail Blazers', accent: '#E03A3E', second: '#B6BFBF' },
  { id: 'SAC', name: 'Sacramento Kings', accent: '#7A4FD0', second: '#8A959B' },
  { id: 'SAS', name: 'San Antonio Spurs', accent: '#C4CED4', second: '#8A8D8F' },
  { id: 'TOR', name: 'Toronto Raptors', accent: '#CE1141', second: '#A1A1A4' },
  { id: 'UTA', name: 'Utah Jazz', accent: '#6F4FD8', second: '#F9A01B' },
  { id: 'WAS', name: 'Washington Wizards', accent: '#E31837', second: '#1D4E9F' },
];
