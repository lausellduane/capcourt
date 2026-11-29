// Rebuilds src/data/current-2026-27.ts from Basketball-Reference's team payroll pages.
//
//   npm run update-league            download all 30 pages (about two minutes), then rebuild
//   npm run update-league -- <dir>   rebuild from pages already saved in <dir> as ATL.html, BOS.html...
//
// Salaries on those pages are updated monthly.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEASON = '2026-27';
const SEASON_START = '2026-07-01';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'current-2026-27.ts');

// Basketball-Reference's team codes, and ours where they differ.
const PAGES = 'ATL BOS BRK CHI CHO CLE DAL DEN DET GSW HOU IND LAC LAL MEM MIA MIL MIN NOP NYK OKC ORL PHI PHO POR SAC SAS TOR UTA WAS'.split(' ');
const TEAM_ID = { BRK: 'BKN', CHO: 'CHA', PHO: 'PHX' };

// Facts the payroll pages don't carry. Keyed by player id / team id.
const TRADABLE_ON = {
  // Re-signed with a raise over 20% by a team over the cap: January 15.
  'austin-reaves': '2027-01-15',
  // Extension larger than an extend-and-trade allows: six months from signing.
  'naji-marshall': '2027-02-02',
};
// Hard caps and apron salaries are not on the payroll pages. These are read by hand from
// Spotrac's 2026-27 apron tracker (2026-11-29) and need re-reading after trades and signings.
// Teams not listed (Brooklyn, Denver, New York, Oklahoma City, Orlando) aren't hard-capped.
const HARD_CAP = {
  ATL: 'first',
  BOS: 'first',
  CHA: 'first',
  CHI: 'first',
  CLE: 'first',
  DAL: 'first',
  DET: 'first',
  GSW: 'second',
  HOU: 'second',
  IND: 'first',
  LAC: 'first',
  LAL: 'first',
  MEM: 'first',
  MIA: 'first',
  MIL: 'first',
  MIN: 'second',
  NOP: 'first',
  PHI: 'first',
  PHX: 'second',
  POR: 'first',
  SAC: 'first',
  SAS: 'first',
  TOR: 'first',
  UTA: 'first',
  WAS: 'first',
};
// What each team counts against the aprons, which differs a little from its payroll total.
const APRON_SALARY = {
  ATL: 199_865_774,
  BKN: 160_056_358,
  BOS: 198_722_406,
  CHA: 171_530_614,
  CHI: 168_296_457,
  CLE: 208_969_955,
  DAL: 190_674_985,
  DEN: 224_836_337,
  DET: 194_498_178,
  GSW: 221_338_432,
  HOU: 200_413_923,
  IND: 206_779_934,
  LAC: 183_467_497,
  LAL: 200_897_322,
  MEM: 163_864_717,
  MIA: 206_189_256,
  MIL: 192_535_790,
  MIN: 216_680_954,
  NOP: 202_788_678,
  NYK: 220_876_653,
  OKC: 218_148_521,
  ORL: 221_621_520,
  PHI: 207_186_472,
  PHX: 213_776_085,
  POR: 192_093_473,
  SAC: 201_977_281,
  SAS: 200_979_967,
  TOR: 208_051_402,
  UTA: 182_965_101,
  WAS: 194_462_525,
};
const ALIASES = {
  'sandro-mamukelashvili': ['Mamu'],
  'jarred-vanderbilt': ['Vando'],
  'jaren-jackson': ['JJJ', 'Triple J'],
  'giannis-antetokounmpo': ['Giannis', 'the Greek Freak'],
  'victor-wembanyama': ['Wemby'],
  'shai-gilgeous-alexander': ['SGA', 'Shai'],
  'karl-anthony-towns': ['KAT'],
  'kevin-durant': ['KD'],
  'stephen-curry': ['Steph'],
  'joel-embiid': ['Embiid'],
  'nikola-jokic': ['Joker'],
  'anthony-davis': ['AD', 'the Brow'],
  'lebron-james': ['Bron', 'King James'],
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const decode = (s) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .trim();

const ascii = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

const SUFFIX = /,?\s+(?:Jr\.?|Sr\.?|II|III|IV)$/;
const slug = (name) =>
  ascii(name)
    .replace(SUFFIX, '')
    .toLowerCase()
    .replace(/['.]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** "July 12, 2026" anywhere in the text -> "2026-07-12". */
function dateIn(text) {
  const m = text.match(new RegExp(`(${MONTHS.join('|')}) (\\d{1,2}), (\\d{4})`));
  if (!m) return undefined;
  const month = String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0');
  return `${m[3]}-${month}-${m[2].padStart(2, '0')}`;
}

function addMonths(iso, months) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

function parsePage(html, code) {
  const name = decode(html.match(/<h1>([\s\S]*?)<\/h1>/)?.[1] ?? '').replace(/\s+Team Payroll$/, '');
  const table = html.match(/<table[^>]*id="contracts"[\s\S]*?<\/table>/)?.[0];
  const notesTable = html.match(/<caption>Payroll Notes Table<\/caption>[\s\S]*?<\/table>/)?.[0];
  if (!name || !table) throw new Error(`${code}: payroll table not found`);

  const notes = new Map();
  for (const row of notesTable?.match(/<tr [\s\S]*?<\/tr>/g) ?? []) {
    const who = row.match(/data-stat="player"[^>]*>([\s\S]*?)<\/th>/);
    if (!who) continue;
    notes.set(decode(who[1]), [...row.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => decode(m[1])));
  }

  const total = Number(
    table.match(/Team Totals<\/th>[\s\S]*?data-stat="y1"[^>]*>\$([\d,]+)/)?.[1].replace(/,/g, ''),
  );
  if (!total) throw new Error(`${code}: team total not found`);

  const roster = [];
  const unlisted = [];
  let standard = 0;
  const body = table.match(/<tbody>[\s\S]*?<\/tbody>/)?.[0] ?? '';
  for (const row of body.match(/<tr [\s\S]*?<\/tr>/g) ?? []) {
    const who = row.match(/data-stat="player"[^>]*>([\s\S]*?)<\/th>/);
    if (!who) continue;
    const fullName = decode(who[1]);
    if (!fullName) continue;
    const own = notes.get(fullName) ?? [];

    // Notes run newest first. The newest roster event decides whether he is still here.
    const event = own.find((n) => /^(Waived|Ended|Claimed|Signed|SIgned|Traded|Extension)/.test(n)) ?? '';
    if (/^(Waived|Ended)/.test(event)) continue;
    const signed = own.find((n) => /^S[iI]gned/.test(n) && !/extension/i.test(n)) ?? '';
    if (/two-way/i.test(signed)) continue;

    standard++;
    const salary = Number(row.match(/data-stat="y1" csk="(\d+)"/)?.[1]);
    if (!salary) {
      unlisted.push(ascii(fullName));
      continue;
    }

    const player = { id: slug(fullName), name: ascii(fullName), salary };
    const aliases = [];
    if (SUFFIX.test(player.name)) aliases.push(player.name.replace(SUFFIX, ''));
    aliases.push(...(ALIASES[player.id] ?? []));
    if (aliases.length) player.aliases = aliases;
    if (/minimum/i.test(signed)) player.minimumContract = true;

    // A free agent signed this offseason can't be traded until the later of
    // December 15 and three months after signing. First-round picks (four
    // years, team options on the last two) are free to move after 30 days.
    const signedOn = dateIn(signed);
    const rookieScale =
      /rookie scale/i.test(signed) ||
      (/^Signed 4-yr/.test(signed) && own.some((n) => /^\d{4}-\d\d and \d{4}-\d\d are team options/.test(n)));
    if (TRADABLE_ON[player.id]) {
      player.tradableOn = TRADABLE_ON[player.id];
    } else if (signedOn && signedOn >= SEASON_START && !rookieScale) {
      const threeMonths = addMonths(signedOn, 3);
      player.tradableOn = threeMonths > '2026-12-15' ? threeMonths : '2026-12-15';
    }
    roster.push(player);
  }

  // The source sometimes shows a 16th contract (a two-way listed without a salary, or a
  // departure it hasn't recorded yet). No team can carry more than 15 in season.
  return { id: TEAM_ID[code] ?? code, name, teamSalary: total, rosterCount: Math.min(standard, 15), listedContracts: standard, roster, unlisted };
}

async function download() {
  const dir = mkdtempSync(join(tmpdir(), 'trademic-payroll-'));
  for (const code of PAGES) {
    const res = await fetch(`https://www.basketball-reference.com/contracts/${code}.html`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; payroll-reader)' },
    });
    if (!res.ok) throw new Error(`${code}: HTTP ${res.status}`);
    writeFileSync(join(dir, `${code}.html`), await res.text());
    console.log(`downloaded ${code}`);
    // The site allows about 20 requests a minute.
    await new Promise((r) => setTimeout(r, 4000));
  }
  return dir;
}

/** Reads scripts/picks-2026-27.txt (format described there) into picks per team. */
function readPicks() {
  const file = join(dirname(fileURLToPath(import.meta.url)), 'picks-2026-27.txt');
  const byTeam = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [team, ...groups] = line.split('|');
    const picks = [];
    for (const group of groups) {
      const [kind, list] = group.split(':');
      for (const entry of list.trim().split(/\s+/)) {
        const pick = { year: 2000 + Number(entry.slice(0, 2)), round: Number(kind[1]), originalTeam: entry.slice(2) || team };
        if (kind[0] === 'c') pick.conditional = true;
        if (kind[0] === 'f') pick.frozen = true;
        picks.push(pick);
      }
    }
    picks.sort((a, b) => a.year - b.year || a.round - b.round);
    byTeam[team] = picks;
  }
  return byTeam;
}

const picksByTeam = readPicks();
const dir = process.argv[2] ?? (await download());
const teams = PAGES.map((code) => parsePage(readFileSync(join(dir, `${code}.html`), 'utf8'), code));

// Ids must be unique across the league.
const seen = new Map();
for (const team of teams) for (const p of team.roster) seen.set(p.id, (seen.get(p.id) ?? 0) + 1);
for (const team of teams) {
  for (const p of team.roster) if (seen.get(p.id) > 1) p.id = `${p.id}-${team.id.toLowerCase()}`;
}

const str = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const num = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, '_');

const lines = [];
const unlisted = teams.flatMap((t) => t.unlisted.map((n) => `${n} (${t.id})`));
lines.push(
  `import type { League } from '../types.ts';`,
  ``,
  `// GENERATED by scripts/update-league.mjs on ${new Date().toISOString().slice(0, 10)}. Don't edit by hand;`,
  `// change the script (it holds the hand-kept aliases, hard caps and trade dates) and run`,
  `// \`npm run update-league\`.`,
  `//`,
  `// All 30 teams. Salaries, team totals (which include waived players' money)`,
  `// and signing dates come from Basketball-Reference's team payroll pages.`,
  `//`,
  `// Inferred, not sourced:`,
  `// - tradableOn: anyone signed as a free agent since July 1 is held until`,
  `//   December 15 or three months after signing, whichever is later. A few who`,
  `//   re-signed with big raises are really held until January 15; only the ones`,
  `//   listed in the script are marked that way.`,
  `//`,
  `// Hard caps and apron salaries are hand-kept in the script, from Spotrac's apron tracker.`,
  `//`,
  `// Draft picks (2027-2033) come from scripts/picks-2026-27.txt, condensed from`,
  `// RealGM. Picks tied up in protections or swaps are marked conditional: the`,
  `// engine lets them be traded but says it didn't check the conditions.`,
  `//`,
  `// Left out: two-way players, trade bonuses, no-trade clauses, and players whose salary the`,
  `// source doesn't list. Those players count toward rosterCount (capped at 15):`,
  `// ${unlisted.join(', ') || 'none'}.`,
  `export const currentLeague: League = {`,
  `  season: '${SEASON}',`,
  `  teams: {`,
);
for (const t of teams) {
  lines.push(
    `    ${t.id}: {`,
    `      id: '${t.id}',`,
    `      name: ${str(t.name)},`,
    `      teamSalary: ${num(t.teamSalary)},`,
  );
  if (!APRON_SALARY[t.id]) throw new Error(`No apron salary listed for ${t.id}`);
  lines.push(`      apronSalary: ${num(APRON_SALARY[t.id])},`);
  if (HARD_CAP[t.id]) lines.push(`      hardCap: '${HARD_CAP[t.id]}',`);
  lines.push(`      rosterCount: ${t.rosterCount},`, `      roster: [`);
  for (const p of t.roster) {
    const parts = [`id: ${str(p.id)}`, `name: ${str(p.name)}`];
    if (p.aliases) parts.push(`aliases: [${p.aliases.map(str).join(', ')}]`);
    parts.push(`salary: ${num(p.salary)}`);
    if (p.minimumContract) parts.push(`minimumContract: true`);
    if (p.tradableOn) parts.push(`tradableOn: '${p.tradableOn}'`);
    lines.push(`        { ${parts.join(', ')} },`);
  }
  lines.push(`      ],`);
  const picks = picksByTeam[t.id];
  if (!picks) throw new Error(`No picks listed for ${t.id}`);
  lines.push(`      picks: [`);
  for (const p of picks) {
    const flag = p.conditional ? ', conditional: true' : p.frozen ? ', frozen: true' : '';
    lines.push(`        { year: ${p.year}, round: ${p.round}, originalTeam: '${p.originalTeam}'${flag} },`);
  }
  lines.push(`      ],`, `    },`);
}
lines.push(`  },`, `};`, ``);
writeFileSync(OUT, lines.join('\n'));

const players = teams.reduce((n, t) => n + t.roster.length, 0);
console.log(`Wrote ${teams.length} teams, ${players} players to ${OUT}`);
for (const t of teams) {
  const listed = t.roster.reduce((s, p) => s + p.salary, 0);
  const flags = [];
  if (t.listedContracts > 15) flags.push(`${t.listedContracts} standard contracts listed; counted as 15`);
  if (t.rosterCount < 13) flags.push(`only ${t.rosterCount} standard contracts`);
  if (listed > t.teamSalary) flags.push('roster salaries exceed the team total');
  if (flags.length) console.log(`  check ${t.id}: ${flags.join('; ')}`);
}
