import { canTake, completeDump, takers } from '../draft.ts';
import { money } from '../engine/salary.ts';
import { validateTrade } from '../engine/validate.ts';
import { whyItWorks } from '../explain.ts';
import { suggestFixes } from '../suggest.ts';
import type { Suggestion } from '../suggest.ts';
import type { League, TeamId, TradeProposal, ValidationResult } from '../types.ts';
import type { Extractor } from './claude.ts';
import { interpretTrade } from './interpret.ts';
import type { PickedPicks } from './interpret.ts';
import { resolvePlayer } from './players.ts';
import { speak } from './speak.ts';
import { resolveTeam, teamNickname } from './teams.ts';

/** One direction of a trade, with names filled in for display. */
export interface TradeLeg {
  from: TeamId;
  fromName: string;
  to: TeamId;
  toName: string;
  assets: { label: string; detail?: string }[];
}

export interface Evaluation {
  status: 'validated';
  reply: string;
  proposal: TradeProposal;
  /** The proposal grouped by direction, ready to show. */
  trade: TradeLeg[];
  result: ValidationResult;
  suggestions: Suggestion[];
  /** For a legal trade, the rule that let each team do its part. Empty otherwise. */
  why: string[];
}

export type TurnResult =
  | {
      /** Something is missing; `reply` is the question to ask. The trade is unchanged. */
      status: 'clarify';
      reply: string;
      proposal: TradeProposal | undefined;
      /** Set when the question is about an unrecognized name; send it back with the answer. */
      pending?: PendingQuestion;
      /** Ready-made answers to tap: `say` is sent back as if the user had said it. */
      options?: Choice[];
      /** How many of the options the question wants, when more than one: "which 2 firsts?". */
      choose?: number;
    }
  | Evaluation;

export interface Choice {
  label: string;
  say: string;
  /** A word or two under the label: "conditional", "trade exception". */
  detail?: string;
}

export interface PendingQuestion {
  /** The sentence that couldn't be resolved. */
  text: string;
  /** The name in it that matched nobody; empty when the question is about a pick's year. */
  unknown: string;
  /** The question was which year a pick is. */
  pickYear?: boolean;
  /** Whose pick that question is about, and which round. */
  pick?: { team: TeamId; round: 1 | 2 };
  /** Picks already chosen in answer to earlier questions about this sentence. */
  picked?: PickedPicks;
}

export interface TurnInput {
  /** What the user said, as text. */
  text: string;
  /** The trade so far, when the user is editing one. */
  currentProposal?: TradeProposal;
  /** The unanswered question from the previous turn, if there was one. */
  pending?: PendingQuestion;
  date?: string;
}

function describeTrade(proposal: TradeProposal, league: League): TradeLeg[] {
  const legs = new Map<string, TradeLeg>();
  for (const t of proposal.transfers) {
    const from = league.teams[t.from];
    const to = league.teams[t.to];
    if (!from || !to) continue;
    const key = `${t.from}>${t.to}`;
    let leg = legs.get(key);
    if (!leg) {
      leg = { from: t.from, fromName: from.name, to: t.to, toName: to.name, assets: [] };
      legs.set(key, leg);
    }
    const a = t.asset;
    if (a.kind === 'player') {
      const player = from.roster.find((p) => p.id === a.playerId);
      leg.assets.push(
        player
          ? { label: player.name, detail: player.twoWay ? 'two-way' : money(player.salary) }
          : { label: a.playerId },
      );
    } else if (a.kind === 'pick') {
      leg.assets.push({
        label: `${a.year} ${a.round === 1 ? 'first' : 'second'}-round pick`,
        detail: a.originalTeam === t.from ? undefined : `via ${a.originalTeam}`,
      });
    } else {
      leg.assets.push({ label: 'Cash', detail: `$${a.amount.toLocaleString('en-US')}` });
    }
  }
  return [...legs.values()];
}

/**
 * When a team is only taking players off another's hands and can't, the fix
 * that keeps the point of the trade is another team that can: sending salary
 * back would turn it into a different trade.
 */
function elsewhere(proposal: TradeProposal, league: League): Suggestion[] {
  return takers(proposal, league)
    .slice(0, 2)
    .map((taker) => {
      const names = taker.proposal.transfers.flatMap((t) => {
        const asset = t.asset;
        if (asset.kind !== 'player' || t.to !== taker.teamId) return [];
        return [league.teams[t.from]?.roster.find((p) => p.id === asset.playerId)?.name ?? asset.playerId];
      });
      const who = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
      const back = taker.back ? `, sending back ${taker.back.name} (${money(taker.back.salary)}) to keep to its roster limit` : '';
      return {
        description: `${taker.name} takes ${who} instead${taker.how ? `, ${taker.how}` : ''}${back}.`,
        proposal: taker.proposal,
        result: taker.result,
      };
    });
}

/** "Who can take LaVine?", "which teams could absorb his contract?" */
const WHO_CAN_TAKE =
  /^(?:ok |okay |so |and )?(?:who|which teams?|what teams?) (?:all )?(?:can|could|would|has|have) (?:(?:the )?(?:cap )?(?:room|space) (?:to|for) )?(?:take on|take|absorb|fit|afford|swallow|eat)? ?(.+?)(?:'s|’s)?(?: (?:contract|salary|deal|money))?\s*[?.!]*$/i;

/** The teams that could take a player without sending one back, as an answer with a trade to tap for each. */
function whoCanTake(name: string, league: League, current: TradeProposal | undefined, date?: string): TurnResult | undefined {
  // "Him" is the best-paid player in the trade on the table.
  let who: { player: { id: string; name: string; salary: number }; teamId: TeamId } | undefined;
  if (/^(?:him|he|them|that|it|this|that guy|this guy)$/i.test(name.trim())) {
    for (const t of current?.transfers ?? []) {
      const asset = t.asset;
      if (asset.kind !== 'player') continue;
      const player = league.teams[t.from]?.roster.find((p) => p.id === asset.playerId);
      if (player && (!who || player.salary > who.player.salary)) who = { player, teamId: t.from };
    }
  } else {
    const found = resolvePlayer(name, league);
    if (found.status === 'found') who = found.match;
  }
  if (!who) return undefined;

  const { player, teamId } = who;
  const able = canTake(teamId, [{ kind: 'player', playerId: player.id }], league, [], date);
  const about = `${player.name} (${money(player.salary)})`;
  if (able.length === 0) {
    return {
      status: 'clarify',
      reply: `No team can take ${about} without sending salary back right now: nobody has the cap room or a big enough trade exception. He would have to go in a trade that returns salary.`,
      proposal: current,
    };
  }
  const shown = able.slice(0, 6);
  const listed = shown.map((team) => `the ${teamNickname(team.teamId)}${team.how ? ` (${team.how})` : ''}`);
  const full = shown.filter((team) => team.back).length;
  const caveat =
    full === 0
      ? ''
      : full === shown.length
        ? ` ${shown.length === 1 ? 'It has' : 'Each has'} a full roster, so a low-paid player would come back the other way.`
        : ' Those with a full roster would send a low-paid player back the other way.';
  const count = able.length === 1 ? 'One team' : `${able.length} teams`;
  return {
    status: 'clarify',
    reply: `${count} can take ${about} without sending salary back: ${
      listed.length > 1 ? `${listed.slice(0, -1).join(', ')} and ${listed[listed.length - 1]}` : listed[0]
    }${able.length > shown.length ? ', among others' : ''}.${caveat}`,
    proposal: current,
    options: shown.map((team) => ({
      label: teamNickname(team.teamId),
      say: `${player.name} to the ${teamNickname(team.teamId)}${team.back ? ` for ${team.back.name}` : ''}`,
      ...(team.how ? { detail: team.how.replace(/^(?:into|with a) /, '') } : {}),
    })),
  };
}

/** The picks named in an answer to "which first?": "2029", "the 2031 Nuggets one", "2029 and 2031". */
function pickAnswers(text: string): { year: number; originalTeam?: TeamId }[] {
  const out: { year: number; originalTeam?: TeamId }[] = [];
  for (const m of text.matchAll(/\b(20\d\d)\b([^0-9]*)/g)) {
    const rest = m[2]
      .toLowerCase()
      .replace(/[^a-z ]/g, ' ')
      .replace(/\b(?:and|or|the|via|from|one|ones|first|second|firsts|seconds|pick|picks|round|please|also|then)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const team = rest ? resolveTeam(rest) : undefined;
    out.push({ year: Number(m[1]), ...(team ? { originalTeam: team } : {}) });
  }
  return out;
}

/**
 * Validates an exact proposal and packages everything the client shows and
 * speaks. Looking for fixes is the slow part; `fixes` false skips it, for
 * callers that would not show them.
 */
export function evaluate(proposal: TradeProposal, league: League, fixes = true): Evaluation {
  const result = validateTrade(proposal, league);
  const suggestions = result.valid || !fixes ? [] : [...elsewhere(proposal, league), ...suggestFixes(proposal, league)].slice(0, 5);
  return {
    status: 'validated',
    reply: speak(result, suggestions, league),
    proposal,
    trade: describeTrade(proposal, league),
    result,
    suggestions,
    why: whyItWorks(result, league),
  };
}

/**
 * The same verdict with the fixes taken out of what is shown and said, for a
 * try at the daily challenge: a fix there would be the answer.
 */
export function withoutFixes(evaluation: Evaluation, league: League): Evaluation {
  if (evaluation.result.valid) return evaluation;
  return { ...evaluation, suggestions: [], reply: speak(evaluation.result, [], league, true) };
}

/**
 * The player's name inside an answer like "I said Nikola Jovic" or "no, it was
 * Jovic": the longest ending of the answer that matches a player. Falls back
 * to the whole answer.
 */
function nameIn(answer: string, league: League): string {
  const words = answer.trim().replace(/[.!?]+$/, '').split(/\s+/);
  for (let start = 0; start < words.length; start++) {
    const candidate = words.slice(start).join(' ');
    if (resolvePlayer(candidate, league).status !== 'unknown') return candidate;
  }
  return words.join(' ');
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A second, costlier way to understand a sentence, used only when the first is stuck. */
export interface Escalation {
  extract: Extractor;
  /** Told each time it is used, and how it went, for logging. */
  onResult?: (outcome: 'solved' | 'narrowed' | 'no better' | 'failed', error?: unknown) => void;
}

/**
 * One turn of the conversation: utterance in, validated trade and spoken reply out.
 *
 * `extract` understands the sentence. If it ends the turn on a question and an
 * `escalation` is given, that is tried once on the same sentence; its answer is
 * used only if it gets further. Anything it costs is spent only on turns the
 * first extractor could not finish.
 */
export async function handleTurn(
  input: TurnInput,
  league: League,
  extract: Extractor,
  escalation?: Escalation,
): Promise<TurnResult> {
  // What the fan most likely meant in full, for handing to the escalation.
  let fullSentence = input.text;
  // The picks chosen so far in answer to "which first?", which any reading of that sentence must use.
  let chosenPicks: PickedPicks | undefined;
  const attemptWith = (extractor: Extractor) => async (text: string, picked?: PickedPicks): Promise<TurnResult> => {
    const spoken = await extractor(text, input.currentProposal, league);
    const { proposal, questions, unknownPlayer, missingPickYear, pickQuestion, notes } = interpretTrade(
      spoken,
      league,
      input.date,
      picked,
    );
    // A consent or waived bonus from an earlier turn holds for as long as that player stays in the trade.
    const inTrade = new Set(proposal.transfers.map((t) => (t.asset.kind === 'player' ? t.asset.playerId : '')));
    const keep = (now: string[] | undefined, before: string[] | undefined) => {
      const ids = [...new Set([...(before ?? []).filter((id) => inTrade.has(id)), ...(now ?? [])])];
      return ids.length ? ids : undefined;
    };
    proposal.consents = keep(proposal.consents, input.currentProposal?.consents);
    proposal.waivedTradeBonuses = keep(proposal.waivedTradeBonuses, input.currentProposal?.waivedTradeBonuses);
    if (questions.length === 0) {
      // One team sending and the other only receiving: the least the other can send back is filled in.
      const whole = completeDump(proposal, league);
      const said = [...notes, ...(whole.note ? [whole.note] : [])];
      const evaluation = evaluate(whole.proposal, league);
      return said.length > 0 ? { ...evaluation, reply: `${said.join(' ')} ${evaluation.reply}` } : evaluation;
    }
    return {
      status: 'clarify',
      reply: questions.join(' '),
      proposal: input.currentProposal,
      pending: unknownPlayer
        ? { text, unknown: unknownPlayer }
        : missingPickYear
          ? {
              text,
              unknown: '',
              pickYear: true,
              ...(pickQuestion ? { pick: { team: pickQuestion.team, round: pickQuestion.round } } : {}),
              ...(picked ? { picked } : {}),
            }
          : undefined,
      // The picks the answer can be, to tap.
      ...(pickQuestion && !unknownPlayer
        ? {
            ...(pickQuestion.count > 1 ? { choose: pickQuestion.count } : {}),
            options: pickQuestion.options.map((pick) => {
              const own = pick.originalTeam === pickQuestion.team;
              return {
                label: own ? `${pick.year}` : `${pick.year} ${teamNickname(pick.originalTeam)}`,
                say: own ? `${pick.year}` : `${pick.year} ${teamNickname(pick.originalTeam)}`,
                ...(pick.conditional ? { detail: 'conditional' } : {}),
              };
            }),
          }
        : {}),
    };
  };

  const attempt = attemptWith(extract);

  // A question about who has room, not a trade.
  const asked = input.text.trim().match(WHO_CAN_TAKE);
  const room = asked ? whoCanTake(asked[1], league, input.currentProposal, input.date) : undefined;
  if (room) return room;

  const settled = await (async (): Promise<TurnResult> => {
  const direct = await attempt(input.text);
  const pending = input.pending;
  if (direct.status === 'validated' || !pending) return direct;

  if (pending.pickYear && pending.pick) {
    // "2030" answers "which first?": the sentence is read again with that pick chosen.
    const chosen = pickAnswers(input.text);
    if (chosen.length === 0) return direct;
    const key = `${pending.pick.team}:${pending.pick.round}`;
    chosenPicks = { ...pending.picked, [key]: [...(pending.picked?.[key] ?? []), ...chosen] };
    // If the sentence was one only the escalation understood, it is the one to read it again.
    fullSentence = pending.text;
    return attempt(pending.text, chosenPicks);
  }
  if (pending.pickYear) {
    // "2030" answers "which year?": put it in front of the pick that had none.
    const year = input.text.match(/\b20\d\d\b/)?.[0];
    if (!year) return direct;
    const withYear = pending.text.replace(/(?<!20\d\d )\b(first|1st|second|2nd)\b/i, `${year} $1`);
    if (withYear === pending.text) return direct;
    fullSentence = withYear;
    return attempt(withYear);
  }

  // The last turn asked "who did you mean?" and this one isn't a trade by
  // itself, so read it as the answer: put the name into the original sentence.
  const answer = nameIn(input.text, league);
  const corrected = pending.text.replace(new RegExp(escapeRegExp(pending.unknown), 'i'), answer);
  if (corrected === pending.text) return direct;

  // If this fails too, the escalation gets the original sentence and the answer, not the splice.
  fullSentence = `${pending.text}\n\nAsked who "${pending.unknown}" was, the fan answered: ${input.text}`;
  const retried = await attempt(corrected);
  if (retried.status === 'validated' || !retried.pending) return retried;
  // The answer itself wasn't recognised: keep pointing at the original sentence
  // so the next answer can fix it. Any other question is about the corrected sentence.
  const sameGap = !retried.pending.pickYear && answer.toLowerCase().includes(retried.pending.unknown.toLowerCase());
  return sameGap ? { ...retried, pending } : retried;
  })();

  // A finished trade needs no second opinion. Nor does "which year is that pick?":
  // the year was never said, so no amount of understanding will find it.
  if (settled.status === 'validated' || !escalation || settled.pending?.pickYear) return settled;

  // Say which words went unmatched, so they are treated as a misheard name and not skipped over.
  const unmatched = settled.pending?.unknown;
  if (unmatched && !fullSentence.includes('the fan answered:')) {
    fullSentence += `

(The words "${unmatched}" matched no player; they are probably a misheard name.)`;
  }

  // What the trade would be with those words simply left out. An answer that is no
  // bigger than that has dropped the player, not found him, and is not accepted.
  let withoutThem: number | undefined;
  if (unmatched && !input.pending) {
    const stripped = input.text.replace(new RegExp(escapeRegExp(unmatched), 'i'), ' ').replace(/\s+/g, ' ').trim();
    const bare = await attempt(stripped).catch(() => undefined);
    if (bare?.status === 'validated') withoutThem = bare.proposal.transfers.length;
  }

  try {
    const second = await attemptWith(escalation.extract)(fullSentence, chosenPicks);
    if (second.status === 'validated') {
      if (withoutThem !== undefined && second.proposal.transfers.length <= withoutThem) {
        escalation.onResult?.('no better');
        return settled;
      }
      escalation.onResult?.('solved');
      return second;
    }
    // It worked out who and what, and only the pick's year is missing: that is progress.
    if (second.pending?.pickYear) {
      escalation.onResult?.('narrowed');
      return second;
    }
    escalation.onResult?.('no better');
  } catch (e) {
    // Out of credit, no network, a refusal: the first extractor's question still stands.
    escalation.onResult?.('failed', e);
  }
  return settled;
}
