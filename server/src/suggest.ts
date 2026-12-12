import { validateTrade } from './engine/validate.ts';
import { money } from './engine/salary.ts';
import type { League, TeamId, TradeProposal, ValidationResult } from './types.ts';

export interface Suggestion {
  description: string;
  proposal: TradeProposal;
  result: ValidationResult;
  /** The same fix as short lines for a screen, one for each team's part, the biggest change first. */
  lines?: string[];
  /** How many other fixes were found that make the same biggest change and differ only in the smaller ones. */
  similar?: number;
}

/** Problems a team can fix by sending out another player or taking back one fewer. */
const TEAM_CODES = new Set([
  'SALARY_MISMATCH',
  'NO_MATCHING_SALARY',
  'FIRST_APRON_TAKEBACK',
  'SECOND_APRON_AGGREGATION',
  'AGGREGATION_RESTRICTED',
  'HARD_CAP',
  'ROSTER_OVER',
]);

/** Problems with one player that only leaving him out of the trade can fix. */
const PLAYER_CODES = new Set(['NO_TRADE_CLAUSE', 'NOT_YET_TRADABLE']);

interface Move {
  description: string;
  proposal: TradeProposal;
  /** Salary changed by the move; smaller moves are suggested first. */
  size: number;
  /** Takes a player out of the deal without replacing him. */
  drops?: boolean;
  /** Set when the move adds a player, so several adds can be said as one sentence. */
  adds?: { team: string; partner: string; player: string };
}

/** Every single change worth trying on a trade that failed with `result`. */
function movesFor(proposal: TradeProposal, result: ValidationResult, league: League): Move[] {
  const date = proposal.date ?? new Date().toISOString().slice(0, 10);
  const moves: Move[] = [];

  const inTrade = new Set<string>();
  for (const t of proposal.transfers) {
    if (t.asset.kind === 'player') inTrade.add(t.asset.playerId);
  }
  const available = (teamId: TeamId) =>
    league.teams[teamId].roster.filter(
      (p) =>
        !inTrade.has(p.id) && !p.noTradeClause && !p.twoWay && !(p.tradableOn && p.tradableOn > date),
    );

  // A player who can't be traded: send a teammate in his place.
  for (const issue of result.issues) {
    if (!issue.playerId || !PLAYER_CODES.has(issue.code)) continue;
    const index = proposal.transfers.findIndex(
      (t) => t.asset.kind === 'player' && t.asset.playerId === issue.playerId,
    );
    if (index < 0) continue;
    const transfer = proposal.transfers[index];
    const team = league.teams[transfer.from];
    const blocked = team.roster.find((p) => p.id === issue.playerId);
    if (!blocked) continue;
    for (const player of available(transfer.from)) {
      moves.push({
        description: `${team.name} sends ${player.name} (${money(player.salary)}) instead of ${blocked.name}.`,
        proposal: {
          ...proposal,
          transfers: proposal.transfers.map((t, i) =>
            i === index ? { ...t, asset: { kind: 'player', playerId: player.id } } : t,
          ),
        },
        size: Math.abs(player.salary - blocked.salary),
      });
    }
  }

  // A pick that is already promised elsewhere: send another of the team's picks from the same round.
  for (const issue of result.issues) {
    if (issue.code !== 'PICK_COMMITTED' || !issue.teamId || !issue.data) continue;
    const { year, round } = issue.data;
    const team = league.teams[issue.teamId];
    const index = proposal.transfers.findIndex(
      (t) => t.from === team.id && t.asset.kind === 'pick' && t.asset.year === year && t.asset.round === round,
    );
    if (index < 0) continue;
    const word = round === 1 ? 'first' : 'second';
    for (const pick of team.picks ?? []) {
      if (pick.round !== round || pick.frozen || pick.claim === 'owed' || pick.claim === 'gone') continue;
      const taken = proposal.transfers.some(
        (t) =>
          t.asset.kind === 'pick' &&
          t.asset.year === pick.year &&
          t.asset.round === pick.round &&
          t.asset.originalTeam === pick.originalTeam,
      );
      if (taken) continue;
      const which =
        pick.originalTeam === team.id
          ? `its ${pick.year} ${word}-round pick`
          : `the ${pick.year} ${word}-round pick it holds from ${league.teams[pick.originalTeam]?.name ?? pick.originalTeam}`;
      moves.push({
        description: `${team.name} sends ${which} instead of the ${year} one.`,
        proposal: {
          ...proposal,
          transfers: proposal.transfers.map((t, i) =>
            i === index
              ? { ...t, asset: { kind: 'pick', year: pick.year, round: pick.round, originalTeam: pick.originalTeam } }
              : t,
          ),
        },
        // Nearest year first; a pick with strings attached ranks after a clean one.
        size: Math.abs(pick.year - year) * 1e6 + (pick.conditional ? 5e5 : 0),
      });
    }
  }

  // A team with a salary or roster-size problem: add one more player, or take back one fewer.
  const troubled = new Set<TeamId>();
  for (const issue of result.issues) {
    if (issue.teamId && TEAM_CODES.has(issue.code)) troubled.add(issue.teamId);
  }
  for (const teamId of troubled) {
    const team = league.teams[teamId];

    // The extra player can go to any other team in the trade; the partner that
    // sends this team the most salary is tried first, as the likeliest home.
    const sentToTeam = new Map<TeamId, number>();
    for (const t of proposal.transfers) {
      if (t.to !== teamId) continue;
      const asset = t.asset;
      const salary =
        asset.kind === 'player'
          ? (league.teams[t.from]?.roster.find((p) => p.id === asset.playerId)?.salary ?? 0)
          : 0;
      sentToTeam.set(t.from, (sentToTeam.get(t.from) ?? 0) + salary);
    }
    const partner = [...sentToTeam.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const inDeal = [...new Set(proposal.transfers.flatMap((t) => [t.from, t.to]))].filter((t) => t !== teamId);
    const destinations = partner ? [partner, ...inDeal.filter((t) => t !== partner)] : inDeal;

    for (const partner of destinations) {
      for (const player of available(teamId)) {
        moves.push({
          description: `${team.name} adds ${player.name} (${money(player.salary)}) going to ${league.teams[partner].name}.`,
          proposal: {
            ...proposal,
            transfers: [
              ...proposal.transfers,
              { from: teamId, to: partner, asset: { kind: 'player', playerId: player.id } },
            ],
          },
          size: player.salary,
          adds: {
            team: team.name,
            partner: league.teams[partner].name,
            player: `${player.name} (${money(player.salary)})`,
          },
        });
      }
    }

    proposal.transfers.forEach((t, index) => {
      if (t.to !== teamId || t.asset.kind !== 'player') return;
      const asset = t.asset;
      const from = league.teams[t.from];
      const player = from?.roster.find((p) => p.id === asset.playerId);
      if (!player) return;
      moves.push({
        description: `${from.name} keeps ${player.name} (${money(player.salary)}) instead of sending him to ${team.name}.`,
        proposal: { ...proposal, transfers: proposal.transfers.filter((_, i) => i !== index) },
        size: player.salary,
        drops: true,
      });
    });
  }

  return moves;
}

/** The same trade whatever order its parts were added in. */
const keyOf = (proposal: TradeProposal) =>
  proposal.transfers
    .map((t) => `${t.from}>${t.to}:${JSON.stringify(t.asset)}`)
    .sort()
    .join('|');

/** One sentence for several changes made together. */
function describe(moves: Move[]): string {
  const clauses: string[] = [];
  const adds = new Map<string, { team: string; partner: string; players: string[] }>();
  for (const move of moves) {
    if (!move.adds) {
      clauses.push(move.description.replace(/\.$/, ''));
      continue;
    }
    const key = `${move.adds.team}>${move.adds.partner}`;
    let group = adds.get(key);
    if (!group) {
      group = { team: move.adds.team, partner: move.adds.partner, players: [] };
      adds.set(key, group);
    }
    group.players.push(move.adds.player);
  }
  for (const { team, partner, players } of adds.values()) {
    clauses.push(`${team} adds ${list(players)} going to ${partner}`);
  }
  // A comma between teams keeps "going to X and X adds" from running together.
  return `${clauses.length > 1 ? `${clauses.slice(0, -1).join(', ')}, and ${clauses[clauses.length - 1]}` : clauses[0]}.`;
}

/** The changes as short lines, the biggest first: what a card shows where a sentence would be too much. */
function linesOf(moves: Move[]): string[] {
  const lines: { text: string; size: number }[] = [];
  const adds = new Map<string, { team: string; players: string[]; size: number }>();
  for (const move of moves) {
    if (!move.adds) {
      lines.push({ text: move.description.replace(/\.$/, ''), size: move.size });
      continue;
    }
    const group = adds.get(move.adds.team) ?? { team: move.adds.team, players: [], size: 0 };
    group.players.push(move.adds.player);
    group.size = Math.max(group.size, move.size);
    adds.set(move.adds.team, group);
  }
  for (const { team, players, size } of adds.values()) lines.push({ text: `${team} adds ${list(players)}`, size });
  return lines.sort((a, b) => b.size - a.size).map((line) => line.text);
}

/**
 * What a fix is mainly about: its biggest change. Fixes that share it differ only in which
 * low-paid players make up the rest, and showing five of those tells the user one thing five times.
 */
const headlineOf = (moves: Move[]) => {
  const biggest = [...moves].sort((a, b) => b.size - a.size)[0];
  return biggest.adds ? `${biggest.adds.team}+${biggest.adds.player}` : biggest.description;
};

const list = (items: string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')}${items.length > 2 ? ',' : ''} and ${items[items.length - 1]}`;

/** How many changes may be combined, and how many trades may be checked looking for them. */
const MAX_CHANGES = 3;
const MAX_CHECKS = 40_000;
/** How many half-fixed trades are carried forward to try a further change on. */
const BEAM = 120;

/**
 * For an invalid trade, finds small changes that make it valid: swapping out
 * a player who can't be traded, adding a player, or taking back one fewer.
 * One change is tried first, then two together, then three. Every suggestion
 * has been re-validated by the engine.
 */
export function suggestFixes(proposal: TradeProposal, league: League, limit = 5): Suggestion[] {
  const base = validateTrade(proposal, league);
  if (base.valid) return [];

  interface Attempt {
    moves: Move[];
    proposal: TradeProposal;
    result: ValidationResult;
  }
  const found: (Suggestion & { size: number; headline: string })[] = [];
  const seen = new Set<string>([keyOf(proposal)]);
  let frontier: Attempt[] = [{ moves: [], proposal, result: base }];

  for (let changes = 1; changes <= MAX_CHANGES && found.length === 0; changes++) {
    const next: Attempt[] = [];
    for (const attempt of frontier) {
      for (const move of movesFor(attempt.proposal, attempt.result, league)) {
        // Dropping a player and changing something else is no longer the trade that was asked for.
        if (move.drops && changes > 1) continue;
        const key = keyOf(move.proposal);
        if (seen.has(key)) continue;
        if (seen.size >= MAX_CHECKS) break;
        seen.add(key);
        const moves = [...attempt.moves, move];
        const result = validateTrade(move.proposal, league);
        if (result.valid) {
          found.push({
            description: describe(moves),
            lines: linesOf(moves),
            proposal: move.proposal,
            result,
            size: moves.reduce((sum, m) => sum + m.size, 0),
            headline: headlineOf(moves),
          });
        } else if (!move.drops) {
          next.push({ moves, proposal: move.proposal, result });
        }
      }
    }
    // Carry forward only the most promising: fewest problems left, then the smallest change.
    const problems = (a: Attempt) => a.result.issues.filter((i) => i.severity === 'violation').length;
    const size = (a: Attempt) => a.moves.reduce((sum, m) => sum + m.size, 0);
    frontier = next.sort((a, b) => problems(a) - problems(b) || size(a) - size(b)).slice(0, BEAM);
  }

  // Smallest change to the original deal first, and one fix for each main change: the smallest of
  // its kind, with a count of the others like it. So the choices offered are really different.
  const kinds = new Map<string, number>();
  for (const fix of found) kinds.set(fix.headline, (kinds.get(fix.headline) ?? 0) + 1);
  const shown = new Set<string>();
  return found
    .sort((a, b) => a.size - b.size)
    .filter((fix) => !shown.has(fix.headline) && Boolean(shown.add(fix.headline)))
    .slice(0, limit)
    .map(({ size: _size, headline, ...suggestion }) => {
      const similar = (kinds.get(headline) ?? 1) - 1;
      return similar > 0 ? { ...suggestion, similar } : suggestion;
    });
}

/** The most players a team is asked to send back in one package. */
const MAX_BACK = 3;

/**
 * For players going one way, "trade LaVine to the Heat", every set of players the
 * receiving team could send back that makes it a legal trade. Only the sets with
 * nobody to spare are kept: one that still works with a player left out is that
 * smaller set with a passenger. Fewest players first, then the least salary; one
 * is shown for each best-paid player in it, with a count of the others like it.
 * `total` is how many were found in all. With `distinct` false every set is given, up to the limit.
 *
 * When no set works on its own, usually because the sending team would end up with too
 * many players, each is tried again with the sending team adding one more of its own,
 * the lowest-paid that makes it legal.
 */
export function returnPackages(
  proposal: TradeProposal,
  giver: TeamId,
  taker: TeamId,
  league: League,
  limit = 12,
  /** One for each best-paid player, as the app shows them; false gives every set found. */
  distinct = true,
): { suggestions: Suggestion[]; total: number } {
  const date = proposal.date ?? new Date().toISOString().slice(0, 10);
  const team = league.teams[taker];
  if (!team || !league.teams[giver]) return { suggestions: [], total: 0 };
  const moving = new Set(proposal.transfers.flatMap((t) => (t.asset.kind === 'player' ? [t.asset.playerId] : [])));
  const pool = team.roster
    .filter((p) => !moving.has(p.id) && !p.noTradeClause && !p.twoWay && !(p.tradableOn && p.tradableOn > date))
    .sort((a, b) => b.salary - a.salary);

  type Player = (typeof pool)[number];
  const found: { players: Player[]; extra?: Player; proposal: TradeProposal; result: ValidationResult }[] = [];
  // The sending team's other players, lowest-paid first, to go along when the numbers need one more.
  const extras = league.teams[giver].roster
    .filter((p) => !moving.has(p.id) && !p.noTradeClause && !p.twoWay && !(p.tradableOn && p.tradableOn > date))
    .sort((a, b) => a.salary - b.salary);
  const search = (withExtra: boolean) => {
    const works: number[][] = [];
    const tryOut = (picked: number[]) => {
      if (works.some((set) => set.every((i) => picked.includes(i)))) return false;
      const players = picked.map((i) => pool[i]);
      for (const extra of withExtra ? extras : [undefined]) {
        const whole: TradeProposal = {
          ...proposal,
          transfers: [
            ...proposal.transfers,
            ...(extra ? [{ from: giver, to: taker, asset: { kind: 'player' as const, playerId: extra.id } }] : []),
            ...players.map((player) => ({ from: taker, to: giver, asset: { kind: 'player' as const, playerId: player.id } })),
          ],
        };
        const result = validateTrade(whole, league);
        if (!result.valid) continue;
        found.push({ players, ...(extra ? { extra } : {}), proposal: whole, result });
        return true;
      }
      return false;
    };
    for (let size = 1; size <= MAX_BACK; size++) {
      const fresh: number[][] = [];
      const walk = (start: number, picked: number[]) => {
        if (picked.length === size) {
          if (tryOut(picked)) fresh.push(picked);
          return;
        }
        for (let i = start; i < pool.length; i++) walk(i + 1, [...picked, i]);
      };
      walk(0, []);
      works.push(...fresh);
    }
  };
  search(false);
  if (found.length === 0) search(true);

  const total = (players: typeof pool) => players.reduce((sum, p) => sum + p.salary, 0);
  found.sort((a, b) => a.players.length - b.players.length || total(a.players) - total(b.players));
  const kinds = new Map<string, number>();
  for (const { players } of found) kinds.set(players[0].id, (kinds.get(players[0].id) ?? 0) + 1);
  const shown = new Set<string>();
  const suggestions = found
    .filter(({ players }) => !distinct || (!shown.has(players[0].id) && Boolean(shown.add(players[0].id))))
    .slice(0, limit)
    .map(({ players, extra, proposal: whole, result }) => {
      const names = list(players.map((p) => `${p.name} (${money(p.salary)})`));
      const along = extra ? `${league.teams[giver].name} adds ${extra.name} (${money(extra.salary)})` : '';
      const similar = distinct ? (kinds.get(players[0].id) ?? 1) - 1 : 0;
      return {
        description: `${team.name} sends back ${names}${along ? `, and ${along}` : ''}.`,
        // The best-paid player leads, as the one the package is about; the rest go on a line below.
        lines: [
          `${team.name} sends back ${players[0].name} (${money(players[0].salary)})`,
          ...(players.length > 1 ? [`with ${list(players.slice(1).map((p) => `${p.name} (${money(p.salary)})`))}`] : []),
          ...(along ? [along] : []),
        ],
        proposal: whole,
        result,
        ...(similar > 0 ? { similar } : {}),
      };
    });
  return { suggestions, total: found.length };
}
