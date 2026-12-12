/**
 * Trades the payroll pages don't show yet. Those pages can lag a real trade
 * by days; until they catch up, the trade is written in
 * scripts/trades-2026-27.txt and put on top of what the pages say.
 *
 * Each player is looked at on his own. One the pages already have on his new
 * team is left as they have him, so an entry stops doing anything once the
 * pages agree, and is reported as ready to delete.
 */

export interface TradedPlayer {
  name: string;
  from: string;
  to: string;
  /** When his salary can be combined in another trade, if it isn't two months on: an ISO date, or 'now'. */
  combine?: string;
}

export interface RecentTrade {
  /** The day the trade was made, as an ISO date. */
  date: string;
  players: TradedPlayer[];
}

/** As much of a player and a team as moving a player needs. */
export interface MovablePlayer {
  id: string;
  name: string;
  salary: number;
  twoWay?: boolean;
  tradeBonus?: number;
  aggregatableOn?: string;
}
export interface MovableTeam {
  id: string;
  teamSalary: number;
  rosterCount: number;
  listedContracts: number;
  roster: MovablePlayer[];
  /** Salary that came or went in trades put on top, for the apron figure kept by hand. */
  salaryMoved?: number;
}

/**
 * Reads the trades file: a date on a line of its own starts a trade, and each
 * line under it is one player, "Name: FROM > TO", with ", combine DATE" or ", combine now" after it
 * when the wait to combine his salary is not the usual two months. Lines starting with # and
 * empty lines are skipped. Throws on a line it can't read, so a slip in the
 * file is noticed when the data is built and not in a wrong roster.
 */
export function readTrades(text: string): RecentTrade[] {
  const trades: RecentTrade[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (/^\d{4}-\d\d-\d\d$/.test(line)) {
      if (Number.isNaN(Date.parse(line))) throw new Error(`Trades file: "${line}" is not a real date.`);
      trades.push({ date: line, players: [] });
      continue;
    }
    const move = /^(.+?):\s*([A-Z]{3})\s*>\s*([A-Z]{3})(?:,\s*combine\s+(now|\d{4}-\d\d-\d\d))?$/.exec(line);
    const trade = trades[trades.length - 1];
    if (!move || !trade) {
      throw new Error(`Trades file: can't read "${line}". A trade is a date line, then lines like "Trey Murphy III: NOP > BKN".`);
    }
    if (move[2] === move[3]) throw new Error(`Trades file: "${line}" sends a player to his own team.`);
    trade.players.push({ name: move[1].trim(), from: move[2], to: move[3], ...(move[4] ? { combine: move[4] } : {}) });
  }
  const empty = trades.find((trade) => trade.players.length === 0);
  if (empty) throw new Error(`Trades file: the trade on ${empty.date} has no players under it.`);
  return trades;
}

function addMonths(iso: string, months: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

/** A player just traded can't have his salary combined with a teammate's in another trade for this long. */
const AGGREGATION_WAIT_MONTHS = 2;

/**
 * Moves each traded player the pages still have on his old team, changing
 * `teams` in place. Returns what was done and what needs a look, as lines to
 * print. `slug` turns a name into the id the rosters use.
 */
export function applyTrades(
  teams: MovableTeam[],
  trades: RecentTrade[],
  slug: (name: string) => string,
  today: string,
): string[] {
  const notes: string[] = [];
  const byId = new Map(teams.map((team) => [team.id, team]));
  for (const trade of [...trades].sort((a, b) => a.date.localeCompare(b.date))) {
    let waiting = 0;
    for (const move of trade.players) {
      const id = slug(move.name);
      const from = byId.get(move.from);
      const to = byId.get(move.to);
      if (!from || !to) {
        notes.push(`check the trades file: ${move.name} (${trade.date}) names a team that isn't one: ${move.from} > ${move.to}`);
        waiting++;
        continue;
      }
      const there = to.roster.some((p) => p.id === id);
      const at = from.roster.findIndex((p) => p.id === id);
      if (at < 0) {
        // On his new team and gone from the old: the pages have caught up with him.
        if (!there) {
          const elsewhere = teams.find((team) => team.roster.some((p) => p.id === id));
          notes.push(
            `check the trades file: ${move.name} (${trade.date}) is on ${elsewhere ? elsewhere.id : 'no roster'}, not ${move.from} or ${move.to}`,
          );
          waiting++;
        }
        continue;
      }
      waiting++;
      const [player] = from.roster.splice(at, 1);
      from.teamSalary -= player.salary;
      from.salaryMoved = (from.salaryMoved ?? 0) - player.salary;
      if (!player.twoWay) {
        from.rosterCount = Math.max(0, Math.min(15, from.listedContracts - 1));
        from.listedContracts--;
      }
      // A page that has him on both teams has already counted him on the new one.
      if (there) {
        notes.push(`recent trade: ${player.name} taken off ${move.from}, where the page still had him`);
        continue;
      }
      // The bonus was paid when he was traded, and the wait before his salary can be combined starts over.
      delete player.tradeBonus;
      // A date already on him and still ahead came from the published list, which knows the
      // exceptions to the two months; it is kept.
      // A date written on his line is used as it is: the league has exceptions to the two months.
      const until = move.combine === 'now' ? '' : (move.combine ?? addMonths(trade.date, AGGREGATION_WAIT_MONTHS));
      if (move.combine) {
        if (until > today) player.aggregatableOn = until;
        else delete player.aggregatableOn;
      } else if (until > today && !(player.aggregatableOn && player.aggregatableOn > today)) {
        player.aggregatableOn = until;
      }
      to.roster.push(player);
      to.roster.sort((a, b) => Number(a.twoWay ?? false) - Number(b.twoWay ?? false) || b.salary - a.salary);
      to.teamSalary += player.salary;
      to.salaryMoved = (to.salaryMoved ?? 0) + player.salary;
      if (!player.twoWay) {
        to.listedContracts++;
        to.rosterCount = Math.min(15, to.listedContracts);
      }
      notes.push(`recent trade: ${player.name} moved ${move.from} to ${move.to} (${trade.date})`);
    }
    if (waiting === 0) {
      notes.push(`the pages now show the trade of ${trade.date} (${trade.players.map((p) => p.name).join(', ')}): delete it from the trades file`);
    }
  }
  return notes;
}
