// Reads the contract details that payroll pages don't carry, from the lists
// Hoops Rumors keeps for each season: trade kickers, players who can veto a
// trade, dates players become tradable, two-way players, traded player
// exceptions, and cash sent and received in trades.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const EXTRA_PAGES = {
  'hr-kickers': 'https://www.hoopsrumors.com/2026/08/nba-players-with-trade-kickers-in-2026-27.html',
  'hr-veto': 'https://www.hoopsrumors.com/2026/07/nba-players-who-can-veto-trades-in-2026-27.html',
  'hr-dec15': 'https://www.hoopsrumors.com/2026/08/players-who-cant-be-traded-until-december-15-10.html',
  'hr-jan15': 'https://www.hoopsrumors.com/2026/08/players-who-cant-be-traded-until-january-15-10.html',
  'hr-dates': 'https://www.hoopsrumors.com/2026/11/special-trade-eligibility-dates-for-2026-27.html',
  'hr-twoway': 'https://www.hoopsrumors.com/2026/07/2026-27-nba-two-way-contract-tracker.html',
  'hr-tpe': 'https://www.hoopsrumors.com/2012/02/outstanding-trade-exceptions.html',
  'hr-cash': 'https://www.hoopsrumors.com/2026/08/cash-sent-received-in-nba-trades-for-2026-27.html',
};

/** The 2027 trade deadline; players restricted "through the deadline" get the day after. */
const AFTER_DEADLINE = '2027-02-12';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const TEAM_NAMES = {
  ATL: 'Atlanta Hawks', BOS: 'Boston Celtics', BKN: 'Brooklyn Nets', CHA: 'Charlotte Hornets',
  CHI: 'Chicago Bulls', CLE: 'Cleveland Cavaliers', DAL: 'Dallas Mavericks', DEN: 'Denver Nuggets',
  DET: 'Detroit Pistons', GSW: 'Golden State Warriors', HOU: 'Houston Rockets', IND: 'Indiana Pacers',
  LAC: 'Los Angeles Clippers', LAL: 'Los Angeles Lakers', MEM: 'Memphis Grizzlies', MIA: 'Miami Heat',
  MIL: 'Milwaukee Bucks', MIN: 'Minnesota Timberwolves', NOP: 'New Orleans Pelicans', NYK: 'New York Knicks',
  OKC: 'Oklahoma City Thunder', ORL: 'Orlando Magic', PHI: 'Philadelphia 76ers', PHX: 'Phoenix Suns',
  POR: 'Portland Trail Blazers', SAC: 'Sacramento Kings', SAS: 'San Antonio Spurs', TOR: 'Toronto Raptors',
  UTA: 'Utah Jazz', WAS: 'Washington Wizards',
};
const TEAM_BY_NAME = Object.fromEntries(Object.entries(TEAM_NAMES).map(([id, name]) => [name, id]));
TEAM_BY_NAME['LA Clippers'] = 'LAC';
TEAM_BY_NAME['Philadelphia Sixers'] = 'PHI';

const SUFFIX = /,?\s+(?:Jr\.?|Sr\.?|II|III|IV)$/;
export const ascii = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
export const slug = (name) =>
  ascii(name)
    .replace(SUFFIX, '')
    .toLowerCase()
    .replace(/['.’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** The article's text, one line per paragraph or list item. */
function articleLines(dir, page) {
  const html = readFileSync(join(dir, `${page}.html`), 'utf8');
  const start = html.indexOf('entry-content');
  if (start < 0) throw new Error(`${page}: article not found`);
  let body = html.slice(start);
  const end = body.indexOf('Hoops Rumors Originals');
  if (end > 0) body = body.slice(0, end);
  return body
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '')
    .replace(/<\/(p|li|h\d|tr|div)>|<br\s*\/?>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#8217;|&#8216;|&#x27;|&#39;/g, "'")
    .replace(/&#8211;|&#8212;/g, '-')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&#\d+;/g, '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

const dollars = (text) => Number((text.match(/\$([\d,]+)/)?.[1] ?? '').replace(/,/g, ''));

/** "Name (Team)" -> "Name"; anything else -> undefined. */
const nameWithTeam = (line) => line.match(/^([^()]+?)\s*\(([A-Za-z0-9 ]+)\)\s*[*^]*$/)?.[1];

function kickers(dir) {
  const out = {};
  for (const line of articleLines(dir, 'hr-kickers')) {
    // Players already at the maximum salary have bonuses that would be voided.
    if (/^The following players have/.test(line)) break;
    const m = line.match(/^(.+?), ([A-Za-z0-9 ]+) \(([\d.]+)%\)(.*)$/);
    if (m && !/Traded/.test(m[4])) out[slug(m[1])] = Number(m[3]) / 100;
  }
  return out;
}

function vetoes(dir) {
  const out = new Set();
  let listing = false;
  for (const line of articleLines(dir, 'hr-veto')) {
    if (/must give their consent/.test(line)) listing = true;
    else if (/^If any player who re-signed/.test(line)) break;
    else if (listing && nameWithTeam(line)) out.add(slug(nameWithTeam(line)));
  }
  return out;
}

/** Lists grouped under team headings, one player per line. */
function byTeamList(dir, page, toName) {
  const out = {};
  let team;
  let started = false;
  for (const line of articleLines(dir, page)) {
    if (TEAM_BY_NAME[line]) {
      team = TEAM_BY_NAME[line];
      started = true;
      out[team] ??= [];
    } else if (started && team) {
      const name = toName(line);
      if (name) out[team].push(name);
    }
  }
  return out;
}

function tradeDates(dir) {
  const tradableOn = {};
  const aggregatableOn = {};
  const plain = (line) => (/^None$/.test(line) || line.length > 40 ? undefined : line.replace(/[\s*^]+$/, ''));
  for (const names of Object.values(byTeamList(dir, 'hr-dec15', plain))) {
    for (const name of names) tradableOn[slug(name)] = '2026-12-15';
  }
  for (const names of Object.values(byTeamList(dir, 'hr-jan15', plain))) {
    for (const name of names) tradableOn[slug(name)] = '2027-01-15';
  }

  // Dated lists: a "December 21:" style heading followed by "Name (Team)" lines.
  let date;
  let target = tradableOn;
  for (const line of articleLines(dir, 'hr-dates')) {
    const heading = line.match(new RegExp(`^(${MONTHS.join('|')}) (\\d{1,2}):$`));
    if (/^Players who were recently traded/.test(line)) {
      target = aggregatableOn;
      date = undefined;
    } else if (heading) {
      const month = MONTHS.indexOf(heading[1]) + 1;
      const year = month >= 7 ? 2026 : 2027;
      date = `${year}-${String(month).padStart(2, '0')}-${heading[2].padStart(2, '0')}`;
    } else if (/(deadline|alphabetical order):$/.test(line)) {
      date = AFTER_DEADLINE;
    } else if (date && nameWithTeam(line)) {
      target[slug(nameWithTeam(line))] = date;
    } else {
      date = undefined;
    }
  }
  return { tradableOn, aggregatableOn };
}

function twoWays(dir) {
  return byTeamList(dir, 'hr-twoway', (line) => line.match(/^(.+?)\s*,\s*[A-Z](?:\/[A-Z])*\s*\*?$/)?.[1]);
}

function exceptions(dir, today) {
  const out = {};
  let team;
  let current;
  for (const line of articleLines(dir, 'hr-tpe')) {
    if (TEAM_BY_NAME[line]) {
      team = TEAM_BY_NAME[line];
      out[team] ??= [];
    } else if (!team) {
      continue;
    } else if (/^Amount:/.test(line)) {
      current = { amount: dollars(line) };
      out[team].push(current);
    } else if (current && /^Obtained:/.test(line)) {
      current.label = `${line.replace(/^Obtained:\s*/, '').replace(/\s*\(.*$/, '')} trade exception`;
    } else if (current && /^Expires/.test(line)) {
      const m = line.match(/(\d{1,2})\/(\d{1,2})\/(\d{2})/);
      if (m) current.expires = `20${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    }
  }
  for (const id of Object.keys(out)) {
    out[id] = out[id]
      // Leftovers too small to hold a player, and ones already expired.
      .filter((e) => e.amount >= 500_000 && e.label && e.expires && e.expires >= today)
      .map((e) => ({
        ...e,
        // An exception created during last regular season or earlier can't
        // be used by a team that finishes above the first apron.
        ...(e.expires < '2027-04-15' ? { hardCap: 'first' } : {}),
      }));
  }
  return out;
}

function cash(dir, maxCash) {
  const out = {};
  let team;
  for (const line of articleLines(dir, 'hr-cash')) {
    if (TEAM_BY_NAME[line]) {
      team = TEAM_BY_NAME[line];
      out[team] = { sent: 0, received: 0 };
    } else if (team && /^Cash available to send:/.test(line)) {
      out[team].sent = maxCash - dollars(line);
    } else if (team && /^Cash available to receive:/.test(line)) {
      out[team].received = maxCash - dollars(line);
    }
  }
  return out;
}

export function readExtras(dir, { today, maxCash }) {
  return {
    kickers: kickers(dir),
    vetoes: vetoes(dir),
    ...tradeDates(dir),
    twoWays: twoWays(dir),
    exceptions: exceptions(dir, today),
    cash: cash(dir, maxCash),
  };
}
