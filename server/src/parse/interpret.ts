import { z } from 'zod';
import { TOKEN_CASH, samePick, tradablePicks } from '../draft.ts';
import type { DraftPick, League, TeamId, TradeProposal, TradeTransfer } from '../types.ts';
import { resolvePlayer } from './players.ts';
import { resolveTeam, teamNickname } from './teams.ts';

/**
 * What the language model extracts from an utterance. Names are still loose
 * here; `interpretTrade` resolves them against the league data.
 */
export const SpokenTradeSchema = z.object({
  transfers: z.array(
    z.object({
      from: z.string().describe('Team giving up the asset: its three-letter id.'),
      to: z.string().describe('Team receiving the asset: its three-letter id.'),
      kind: z.enum(['player', 'pick', 'cash']),
      player: z
        .string()
        .nullable()
        .describe('For a player: the roster id if listed, otherwise the name as best understood.'),
      pickYear: z.number().nullable(),
      pickRound: z.number().nullable().describe('1 or 2.'),
      pickOriginalTeam: z
        .string()
        .nullable()
        .describe("Team whose pick it originally is, if the user said so (e.g. 'the Clippers second')."),
      cashAmount: z.number().nullable().describe('Dollars.'),
    }),
  ),
  clarification: z
    .string()
    .nullable()
    .describe('A short question for the user, only if who sends what cannot be worked out.'),
  consents: z
    .array(z.string())
    .nullable()
    .describe('Players the user said agree to be traded (waiving a no-trade clause or veto): id or name.'),
  waivedTradeBonuses: z
    .array(z.string())
    .nullable()
    .describe('Players the user said give up their trade bonus (kicker): id or name.'),
});

type Extracted = z.infer<typeof SpokenTradeSchema>;

/** `ALL_IN_TRADE` in either list means "he" or "they": everyone in the trade it applies to. */
export const ALL_IN_TRADE = '*';

export type SpokenTrade = Omit<Extracted, 'consents' | 'waivedTradeBonuses'> & {
  consents?: string[] | null;
  waivedTradeBonuses?: string[] | null;
  /** Things to tell the user about how the sentence was read. */
  notes?: string[];
  /** When the clarification asks which of several players was meant: the words said, and who it could be. */
  among?: { said: string; choices: string[] };
};

/** A pick the user chose when asked which one, by the team trading it and its round: "LAL:1". */
export type PickedPicks = Record<string, { year: number; originalTeam?: TeamId }[]>;

export interface Interpretation {
  proposal: TradeProposal;
  /** Things to ask the user before the trade can be validated. */
  questions: string[];
  /** A spoken player name that matched nobody, if that is what a question is about. */
  unknownPlayer?: string;
  /** A question is "which year is that pick?". */
  missingPickYear?: boolean;
  /** A question is which of several players was meant: the words said, and their names. */
  among?: { said: string; choices: string[] };
  /** The pick that question is about, and the picks the answer can be. */
  pickQuestion?: { team: TeamId; round: 1 | 2; options: DraftPick[]; count: number };
  /** Things to tell the user about how the trade was read: a pick filled in, a count cut short. */
  notes: string[];
}

/** Turns the model's loose extraction into an exact proposal, or questions where it can't. */
export function interpretTrade(
  spoken: SpokenTrade & { unknownPlayer?: string },
  league: League,
  date?: string,
  picked: PickedPicks = {},
): Interpretation {
  let unknownPlayer = spoken.unknownPlayer;
  let missingPickYear = false;
  let pickQuestion: Interpretation['pickQuestion'];
  let among = spoken.among;
  const notes = [...(spoken.notes ?? [])];
  /** Picks said without a year, to be settled once the rest of the trade is known. */
  const open: { from: TeamId; to: TeamId; round: 1 | 2 }[] = [];
  const questions: string[] = [];
  const transfers: TradeTransfer[] = [];
  const ask = (q: string) => {
    if (!questions.includes(q)) questions.push(q);
  };
  if (spoken.clarification) ask(spoken.clarification);

  const team = (text: string) => {
    const id = resolveTeam(text);
    if (!id) {
      ask(`Which team did you mean by "${text}"?`);
      return undefined;
    }
    if (!league.teams[id]) {
      ask(`I don't have contract data for the ${teamNickname(id)} yet.`);
      return undefined;
    }
    return id;
  };

  for (const t of spoken.transfers) {
    const from = team(t.from);
    const to = team(t.to);
    if (!from || !to) continue;

    if (t.kind === 'player') {
      const name = t.player ?? '';
      const found = resolvePlayer(name, league, from);
      if (found.status === 'unknown') {
        unknownPlayer ??= name;
        ask(`I couldn't find a player called "${name}". Who did you mean?`);
      } else if (found.status === 'ambiguous') {
        const names = found.candidates.map((c) => c.player.name).join(' or ');
        among ??= { said: name, choices: found.candidates.map((c) => c.player.name) };
        ask(`Did you mean ${names}?`);
      } else if (found.match.teamId !== from) {
        ask(
          `${found.match.player.name} plays for the ${teamNickname(found.match.teamId)}, not the ${teamNickname(from)}. Which team is trading him?`,
        );
      } else {
        transfers.push({ from, to, asset: { kind: 'player', playerId: found.match.player.id } });
      }
    } else if (t.kind === 'pick') {
      const round = t.pickRound;
      if (round !== 1 && round !== 2) {
        ask(`Is the ${teamNickname(from)} pick a first or a second?`);
      } else if (!t.pickYear) {
        open.push({ from, to, round });
      } else {
        let original = t.pickOriginalTeam ? resolveTeam(t.pickOriginalTeam) : from;
        if (!t.pickOriginalTeam) {
          // "A 2029 first" from a team that no longer has its own but holds
          // exactly one other pick that year means that one.
          const held = (league.teams[from]?.picks ?? []).filter(
            (p) => p.year === t.pickYear && p.round === round,
          );
          if (held.length === 1 && !held.some((p) => p.originalTeam === from)) {
            original = held[0].originalTeam;
          }
        }
        transfers.push({
          from,
          to,
          asset: { kind: 'pick', year: t.pickYear, round, originalTeam: original ?? from },
        });
      }
    } else if (!t.cashAmount || t.cashAmount <= 0) {
      // "For cash" with no figure is a token: the amount isn't the point.
      transfers.push({ from, to, asset: { kind: 'cash', amount: TOKEN_CASH } });
      notes.push(`You didn't say how much cash, so I used a token $${TOKEN_CASH.toLocaleString('en-US')}.`);
    } else {
      transfers.push({ from, to, asset: { kind: 'cash', amount: t.cashAmount } });
    }
  }

  // ---- Picks said without a year: "a first", "two seconds" ----
  //
  // An earlier answer settles it. Otherwise, a team with no more picks of that
  // round than were asked for sends what it has; only a real choice is asked.
  const answers: PickedPicks = Object.fromEntries(Object.entries(picked).map(([key, list]) => [key, [...list]]));
  const groups = new Map<string, { from: TeamId; to: TeamId; round: 1 | 2; count: number }>();
  for (const pick of open) {
    const key = `${pick.from}>${pick.to}:${pick.round}`;
    const group = groups.get(key) ?? { ...pick, count: 0 };
    group.count++;
    groups.set(key, group);
  }
  for (const { from, to, round, count } of groups.values()) {
    const holder = league.teams[from];
    const nickname = teamNickname(from);
    const word = round === 1 ? 'first' : 'second';
    const send = (pick: Pick<DraftPick, 'year' | 'originalTeam'>) =>
      transfers.push({ from, to, asset: { kind: 'pick', year: pick.year, round, originalTeam: pick.originalTeam } });
    const left = () =>
      tradablePicks(holder, league).filter(
        (pick) => pick.round === round && !transfers.some((t) => t.from === from && t.asset.kind === 'pick' && samePick(t.asset, pick)),
      );
    let need = count;
    for (const answer of answers[`${from}:${round}`] ?? []) {
      if (need === 0) break;
      const ofYear = left().filter((pick) => pick.year === answer.year);
      const chosen = ofYear.find((pick) => pick.originalTeam === (answer.originalTeam ?? from)) ?? ofYear[0];
      send(chosen ?? { year: answer.year, originalTeam: answer.originalTeam ?? from });
      need--;
    }
    answers[`${from}:${round}`] = [];
    if (need === 0) continue;

    const options = left();
    const years = (picks: DraftPick[]) => {
      const said = picks.map((pick) => (pick.originalTeam === from ? `${pick.year}` : `${pick.year} (from the ${teamNickname(pick.originalTeam)})`));
      return said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}` : (said[0] ?? '');
    };
    if (!holder?.picks) {
      missingPickYear = true;
      ask(`Which year is the ${nickname} ${word}-round pick?`);
    } else if (options.length === 0) {
      notes.push(`The ${nickname} have no ${word}-round pick left that they can trade, so I left that out.`);
    } else if (options.length <= need) {
      for (const pick of options) send(pick);
      notes.push(
        options.length < need
          ? `The ${nickname} can trade only ${options.length} ${word}${options.length === 1 ? '' : 's'}, ${years(options)}, so I used ${options.length === 1 ? 'that' : 'those'}.`
          : options.length === 1
            ? `The ${nickname} have one ${word} they can trade, ${years(options)}, so I used that.`
            : `The ${nickname} have exactly ${options.length} ${word}s they can trade, ${years(options)}, so I used those.`,
      );
    } else {
      missingPickYear = true;
      pickQuestion ??= { team: from, round, options, count: need };
      const which = need === 1 ? `Which ${nickname} ${word}?` : `Which ${need} ${nickname} ${word}s?`;
      ask(
        options.length <= 5
          ? `${which} They can trade ${years(options).replace(/ and (?!.* and )/, ' or ')}.`
          : `${which} They have ${options.length} to choose from, ${options[0].year} to ${options[options.length - 1].year}.`,
      );
    }
  }

  if (transfers.length === 0 && questions.length === 0) {
    ask("I didn't catch a trade there. Tell me who's sending what to whom.");
  }

  // Players in the trade, to resolve "Lillard consents" and "he waives his bonus".
  const traded = transfers.flatMap((t) => {
    if (t.asset.kind !== 'player') return [];
    const id = t.asset.playerId;
    const player = league.teams[t.from].roster.find((p) => p.id === id);
    return player ? [player] : [];
  });
  const tradeOnly: League = {
    season: league.season,
    teams: { trade: { id: 'trade', name: 'This trade', teamSalary: 0, roster: traded } },
  };
  const named = (names: string[] | null | undefined, applies: (p: (typeof traded)[number]) => boolean) => {
    const ids = new Set<string>();
    for (const name of names ?? []) {
      if (name === ALL_IN_TRADE) {
        for (const p of traded.filter(applies)) ids.add(p.id);
        continue;
      }
      // Look among the players being traded first, so "White" is the one in this deal.
      const here = resolvePlayer(name, tradeOnly);
      const found = here.status === 'found' ? here : resolvePlayer(name, league);
      if (here.status === 'found') ids.add(here.match.player.id);
      else if (found.status === 'found') ask(`${found.match.player.name} isn't in the trade.`);
      else ask(`I couldn't tell which player you meant by "${name}".`);
    }
    return [...ids];
  };
  const consents = named(spoken.consents, (p) => Boolean(p.noTradeClause));
  const waivedTradeBonuses = named(spoken.waivedTradeBonuses, (p) => Boolean(p.tradeBonus));

  return {
    proposal: {
      transfers,
      ...(date ? { date } : {}),
      ...(consents.length ? { consents } : {}),
      ...(waivedTradeBonuses.length ? { waivedTradeBonuses } : {}),
    },
    questions,
    unknownPlayer,
    ...(missingPickYear ? { missingPickYear } : {}),
    ...(pickQuestion ? { pickQuestion } : {}),
    ...(among && !unknownPlayer ? { among } : {}),
    notes,
  };
}
