/**
 * The daily challenge: get one named player to one named team in a legal
 * trade. It is worked out from the date alone, so everyone playing on the
 * same day gets the same one, and it is only offered if it can be done.
 */
import { capBefore } from './capView.ts';
import type { DailyChallenge } from './dailyChallenge.ts';
import { validateTrade } from './engine/validate.ts';
import type { League, Player, TeamState, TradeProposal, TradeTransfer } from './types.ts';

export type { DailyChallenge };

/** The player to move is a real piece: nobody on a small contract. */
const MIN_SALARY = 12_000_000;
const TRIES = 300;
/** A challenge any return would solve is no challenge: at most this many single players may work. */
const MOST_EASY_ANSWERS = 4;

/** The same run of "random" numbers for the same text, every time, on every machine. */
export function seeded(text: string): () => number {
  let state = 2166136261;
  for (const char of text) state = Math.imul(state ^ char.charCodeAt(0), 16777619) >>> 0;
  return () => {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Players who can be traded today with no say in it and no waiting. */
const movable = (team: TeamState, date: string) =>
  team.roster.filter(
    (p) =>
      !p.twoWay &&
      !p.noTradeClause &&
      !(p.tradableOn && p.tradableOn > date) &&
      !(p.aggregatableOn && p.aggregatableOn > date),
  );

const send = (from: TeamState, to: TeamState, players: Player[]): TradeTransfer[] =>
  players.map((p) => ({ from: from.id, to: to.id, asset: { kind: 'player', playerId: p.id } }));

/** Every legal trade that moves `player` to `to` for one or two players back; singles first. */
function answers(player: Player, from: TeamState, to: TeamState, league: League, date: string) {
  const pool = movable(to, date);
  const returns: Player[][] = [...pool.map((p) => [p])];
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) returns.push([pool[i], pool[j]]);
  const found: { proposal: TradeProposal; back: number }[] = [];
  for (const back of returns) {
    const proposal: TradeProposal = { transfers: [...send(from, to, [player]), ...send(to, from, back)], date };
    if (validateTrade(proposal, league).valid) found.push({ proposal, back: back.length });
  }
  return found;
}

/** Whether a trade does what the challenge asks. The app checks this too, the same way. */
export const meetsChallenge = (proposal: TradeProposal, challenge: Pick<DailyChallenge, 'player' | 'from' | 'to'>) =>
  proposal.transfers.some(
    (t) =>
      t.asset.kind === 'player' &&
      t.asset.playerId === challenge.player.id &&
      t.from === challenge.from.id &&
      t.to === challenge.to.id,
  );

/** The challenge for a day, and one trade that solves it (kept on the server). */
export function dailyChallenge(league: League, date: string): { challenge: DailyChallenge; answer: TradeProposal } {
  const random = seeded(`trademic-daily-${league.season}-${date}`);
  const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)];
  const teams = Object.values(league.teams);

  let spare: { player: Player; from: TeamState; to: TeamState; found: ReturnType<typeof answers> } | undefined;
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const from = pick(teams);
    const to = pick(teams.filter((t) => t !== from));
    const stars = movable(from, date).filter((p) => p.salary >= MIN_SALARY);
    if (stars.length === 0) continue;
    const player = pick(stars);
    const found = answers(player, from, to, league, date);
    if (found.length === 0) continue;
    spare ??= { player, from, to, found };
    // Not so open that anything works, nor so tight that there is a single answer to stumble on.
    if (found.length >= 2 && found.filter((f) => f.back === 1).length <= MOST_EASY_ANSWERS) {
      spare = { player, from, to, found };
      break;
    }
  }
  if (!spare) throw new Error('No daily challenge could be made from this league.');

  const { player, from, to, found } = spare;
  const answer = found[0].proposal;
  const result = validateTrade(answer, league);
  return {
    answer,
    challenge: {
      date,
      player: { id: player.id, name: player.name, salary: player.salary },
      from: { id: from.id, name: from.name },
      to: { id: to.id, name: to.name },
      // Only where each team stands beforehand: nothing here gives the answer away.
      before: [from, to].map((team) => ({
        ...capBefore(result.teams.find((t) => t.teamId === team.id)!, result.lines),
        name: team.name,
      })),
      ways: found.length,
    },
  };
}
