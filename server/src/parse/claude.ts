import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { League, TradeProposal } from '../types.ts';
import { SpokenTradeSchema } from './interpret.ts';
import type { SpokenTrade } from './interpret.ts';

/** Turns what the user said into a loose trade. Swappable so tests don't call the API. */
export type Extractor = (
  text: string,
  current: TradeProposal | undefined,
  league: League,
) => Promise<Extraction>;

/** A loose trade, plus the name that could not be matched if the extractor already knows it. */
export type Extraction = SpokenTrade & { unknownPlayer?: string };

export class ExtractionError extends Error {}

const INSTRUCTIONS = `You are the listening half of Cap Court, a voice-driven NBA trade machine. A fan speaks a trade idea into their phone; your job is to work out exactly which assets move between which teams so a separate rules engine can check the trade against the CBA.

The text you receive comes from speech recognition, so player and team names are often misheard or misspelled ("Luca Donchich", "the calves"). Use the roster below and your basketball knowledge to recover who was meant. When a player is on the roster list, give their id; otherwise give the name as best you understand it.

Fans describe trades loosely. "Markkanen to the Lakers for Vanderbilt" means Utah sends Lauri Markkanen to the Lakers and the Lakers send Jarred Vanderbilt to Utah: work out each player's current team from the roster and list every asset as its own transfer. "A first" with no year stays a pick with no year; don't invent details the fan didn't give. A count is that many picks, each its own transfer: "two firsts" is two first-round picks with no year.

If the message includes a current trade, the fan is editing it ("swap Christie for Reaves", "add a second", "make it a three-teamer with Utah"). Return the complete updated list of transfers, not just the change. If the fan clearly starts over, return only the new trade.

Some players can veto a trade, and some are owed a bonus when traded. If the fan says a player agrees to the deal ("Lillard consents", "he waives his no-trade clause"), list that player in consents. If the fan says a player gives up his trade bonus ("White waives his kicker"), list him in waivedTradeBonuses. Only list players the fan said this about in this message; earlier ones are remembered for you.

Never leave out something the fan said was in the trade. A word or two that matches no player is almost always a misheard name: work out which team is sending him from the rest of the sentence, then choose the player on that team whose name sounds most like it when said aloud, even if the spelling is far off. If no player on that team is a believable match, don't drop him and don't guess wildly: leave the transfers as you understand them and ask about that word in clarification.

Don't judge whether the trade is legal or sensible; the rules engine does that. Otherwise, ask a clarifying question only when you genuinely can't tell who sends what.`;

function rosterText(league: League): string {
  const lines = [`Season: ${league.season}`, 'Teams and rosters (id — name):'];
  for (const team of Object.values(league.teams)) {
    lines.push(`\n${team.id} — ${team.name}`);
    for (const p of team.roster) lines.push(`  ${p.id} — ${p.name}`);
  }
  return lines.join('\n');
}

/**
 * Picking names out of a sentence is light work, so the smallest, cheapest
 * model does it. Set CAPCOURT_CLAUDE_MODEL to try a larger one (TRADEMIC_CLAUDE_MODEL, its old name, still works). A request the
 * model declines is not retried elsewhere (this model has no server-side
 * fallback): it is reported as an error, and the caller keeps its own answer.
 */
export const MODEL = process.env.CAPCOURT_CLAUDE_MODEL || process.env.TRADEMIC_CLAUDE_MODEL || 'claude-haiku-5-5';

export interface ClaudeOptions {
  /** A model other than the one the app uses, for comparing them. */
  model?: string;
  /** Told what each request used, for working out what it cost. */
  onUsage?: (usage: { input: number; output: number; cacheRead: number; cacheWrite: number }) => void;
}

export function createClaudeExtractor(client: Anthropic = new Anthropic(), options: ClaudeOptions = {}): Extractor {
  return async (text, current, league) => {
    const userText = current?.transfers.length
      ? `Current trade:\n${JSON.stringify(current.transfers)}\n\nThe fan said: ${text}`
      : `The fan said: ${text}`;

    const response = await client.beta.messages.parse({
      model: options.model ?? MODEL,
      max_tokens: 16000,
      // Low effort: this is extraction, and the fan is waiting on a voice reply.
      output_config: { effort: 'low', format: betaZodOutputFormat(SpokenTradeSchema) },
      // The roster is the same on every request, so it is cached.
      system: [
        { type: 'text', text: INSTRUCTIONS },
        { type: 'text', text: rosterText(league), cache_control: { type: 'ephemeral' } },
      ],
      messages: [{ role: 'user', content: userText }],
    });

    options.onUsage?.({
      input: response.usage.input_tokens,
      output: response.usage.output_tokens,
      cacheRead: response.usage.cache_read_input_tokens ?? 0,
      cacheWrite: response.usage.cache_creation_input_tokens ?? 0,
    });

    if (response.stop_reason === 'refusal') {
      throw new ExtractionError('The model declined to process that request.');
    }
    if (response.stop_reason === 'max_tokens' || !response.parsed_output) {
      throw new ExtractionError('The model did not return a complete trade.');
    }
    return response.parsed_output;
  };
}
