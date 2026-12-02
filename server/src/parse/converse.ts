import { money } from '../engine/salary.ts';
import { validateTrade } from '../engine/validate.ts';
import { whyItWorks } from '../explain.ts';
import { suggestFixes } from '../suggest.ts';
import type { Suggestion } from '../suggest.ts';
import type { League, TeamId, TradeProposal, ValidationResult } from '../types.ts';
import type { Extractor } from './claude.ts';
import { interpretTrade } from './interpret.ts';
import { resolvePlayer } from './players.ts';
import { speak } from './speak.ts';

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
    }
  | Evaluation;

export interface PendingQuestion {
  /** The sentence that couldn't be resolved. */
  text: string;
  /** The name in it that matched nobody; empty when the question is about a pick's year. */
  unknown: string;
  /** The question was which year a pick is. */
  pickYear?: boolean;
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
 * Validates an exact proposal and packages everything the client shows and
 * speaks. Looking for fixes is the slow part; `fixes` false skips it, for
 * callers that would not show them.
 */
export function evaluate(proposal: TradeProposal, league: League, fixes = true): Evaluation {
  const result = validateTrade(proposal, league);
  const suggestions = result.valid || !fixes ? [] : suggestFixes(proposal, league);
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
  const attemptWith = (extractor: Extractor) => async (text: string): Promise<TurnResult> => {
    const spoken = await extractor(text, input.currentProposal, league);
    const { proposal, questions, unknownPlayer, missingPickYear } = interpretTrade(spoken, league, input.date);
    // A consent or waived bonus from an earlier turn holds for as long as that player stays in the trade.
    const inTrade = new Set(proposal.transfers.map((t) => (t.asset.kind === 'player' ? t.asset.playerId : '')));
    const keep = (now: string[] | undefined, before: string[] | undefined) => {
      const ids = [...new Set([...(before ?? []).filter((id) => inTrade.has(id)), ...(now ?? [])])];
      return ids.length ? ids : undefined;
    };
    proposal.consents = keep(proposal.consents, input.currentProposal?.consents);
    proposal.waivedTradeBonuses = keep(proposal.waivedTradeBonuses, input.currentProposal?.waivedTradeBonuses);
    if (questions.length === 0) return evaluate(proposal, league);
    return {
      status: 'clarify',
      reply: questions.join(' '),
      proposal: input.currentProposal,
      pending: unknownPlayer
        ? { text, unknown: unknownPlayer }
        : missingPickYear
          ? { text, unknown: '', pickYear: true }
          : undefined,
    };
  };

  const attempt = attemptWith(extract);

  const settled = await (async (): Promise<TurnResult> => {
  const direct = await attempt(input.text);
  const pending = input.pending;
  if (direct.status === 'validated' || !pending) return direct;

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
    const second = await attemptWith(escalation.extract)(fullSentence);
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
