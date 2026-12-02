/**
 * Builds the set of sentences the parsers are scored on.
 *
 * It makes up trades from the real rosters, then has Claude write each one
 * the way fans say trades: plainly, in slang, by last name only, team first,
 * long-winded, clipped, by nickname, and as a phone's speech recognition
 * might mishear it. The trade it started from is kept beside each sentence
 * as the right answer.
 *
 *   npm run eval:corpus -- --trades 20            # a small first batch
 *   npm run eval:corpus -- --trades 400 --max-usd 5
 *
 * It adds to eval/corpus.jsonl and skips trades already in it, so it can be
 * stopped and run again. It spends API credit: it stops at --max-usd.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { seeded } from '../src/daily.ts';
import { currentLeague } from '../src/data/current-2026-27.ts';
import { validateTrade } from '../src/engine/validate.ts';
import type { LevelId } from '../src/levels.ts';
import { randomTrade } from '../src/quiz.ts';
import type { TradeProposal } from '../src/types.ts';
import { CORPUS, DATE, STYLES, appendLine, args, costOf, inParallel, readLines } from './lib.ts';
import type { Sentence, Usage } from './lib.ts';

const options = args();
const TRADES = Number(options.trades ?? 20);
const MAX_USD = Number(options['max-usd'] ?? 2);
const MODEL = options.model ?? 'claude-sonnet-5-5';
const WIDTH = Number(options.parallel ?? 4);

/** The sizes of trade, and how many of each in every eight: mostly what fans say, some big ones. */
const SHAPES: LevelId[] = ['rookie', 'rookie', 'rookie', 'pro', 'pro', 'pro', 'allstar', 'hof'];

const Written = z.object({
  sentences: z.array(z.object({ style: z.enum(STYLES), text: z.string() })),
});

const INSTRUCTIONS = `You write test sentences for Cap Court, an app where a basketball fan says an NBA trade idea aloud and the app works out which players move between which teams.

You are given one trade, exactly. Write it eight times, once in each of these styles, the way a real fan would say it into a phone:

- plain: a clear, ordinary sentence with full names.
- casual: relaxed, slangy, the way friends talk ("ship", "flip", "send him to").
- last-names: players by last name only, where a fan would.
- team-first: led by what a team gets or gives ("the Lakers get ... from ...").
- wordy: rambling, with filler and a second clause, but still only this trade.
- terse: as few words as a fan could get away with.
- nicknames: teams by nickname or city, players by a well-known nickname or first name only where one is commonly used; otherwise their usual name.
- misheard: the plain sentence as a phone's speech recognition might garble it: one or two names spelled the way they sound, or split into ordinary words. Keep it recoverable by someone who knows the league.

Rules that matter more than style:
- Every sentence must describe this trade completely and nothing else: every player listed, going to the team given. Never add a player, a pick, cash or a condition, and never leave a player out.
- It must be clear which team each player goes to. In a three-team trade, say where each player lands.
- Write speech, not text: no lists, no parentheses, no salaries, no arrows or symbols. Numbers as words if any.
- One sentence or two short ones each. No commentary about whether the trade is good or legal.
- Make the eight genuinely different from each other in how the sentence is built, not the same sentence with words swapped. Across them use different verbs and shapes: "X for Y", "trade X to the Y for Z", "the Y get X", "send", "swap", "deal", "move", "what if", "how about". Real fans rarely say "goes from the X to the Y"; use that shape at most once.`;

/** The trade in plain words, for the writer: who goes from where to where. */
function inWords(proposal: TradeProposal): string {
  return proposal.transfers
    .map((t) => {
      const from = currentLeague.teams[t.from];
      const to = currentLeague.teams[t.to];
      const player = t.asset.kind === 'player' ? from.roster.find((p) => p.id === (t.asset as { playerId: string }).playerId) : undefined;
      return `- player: ${player?.name ?? '?'} | leaves: ${from.name} | joins: ${to.name}`;
    })
    .join('\n');
}

if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
  console.error('No API key found. Run it through npm so server/.env.local is read: npm run eval:corpus');
  process.exit(1);
}

const client = new Anthropic();
const have = new Set(readLines<Sentence>(CORPUS).map((s) => s.trade));

// The same trades every time, in the same order: trade 37 is always the same trade.
const wanted: { id: string; shape: LevelId; proposal: TradeProposal }[] = [];
for (let n = 0; wanted.length < TRADES && n < TRADES * 20; n++) {
  const shape = SHAPES[n % SHAPES.length];
  const id = `t${String(n).padStart(4, '0')}`;
  const proposal = randomTrade(currentLeague, DATE, shape, seeded(`eval-${id}`));
  // Legal or not makes no difference here: the question is whether the trade is understood.
  if (!proposal || validateTrade(proposal, currentLeague).issues.some((i) => i.code === 'UNKNOWN_PLAYER')) continue;
  wanted.push({ id, shape, proposal });
}
const todo = wanted.filter((t) => !have.has(t.id));
console.log(`${wanted.length} trades wanted, ${wanted.length - todo.length} already written, ${todo.length} to write with ${MODEL}.`);

let spent = 0;
let written = 0;
let failed = 0;
await inParallel(
  todo,
  WIDTH,
  async ({ id, shape, proposal }) => {
    try {
      const response = await client.beta.messages.parse({
        model: MODEL,
        max_tokens: 4000,
        output_config: { effort: 'low', format: betaZodOutputFormat(Written) },
        system: [{ type: 'text', text: INSTRUCTIONS, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: `The trade:\n${inWords(proposal)}` }],
      });
      const usage: Usage = {
        input: response.usage.input_tokens,
        output: response.usage.output_tokens,
        cacheRead: response.usage.cache_read_input_tokens ?? 0,
        cacheWrite: response.usage.cache_creation_input_tokens ?? 0,
      };
      spent += costOf(MODEL, usage);
      const sentences = response.parsed_output?.sentences ?? [];
      if (response.stop_reason === 'refusal' || sentences.length === 0) {
        failed++;
        return;
      }
      // One of each style: the first, if the writer gave a style twice.
      const seen = new Set<string>();
      for (const sentence of sentences) {
        const text = sentence.text.trim();
        if (!text || seen.has(sentence.style)) continue;
        seen.add(sentence.style);
        const line: Sentence = { id: `${id}-${sentence.style}`, trade: id, style: sentence.style, shape, text, expected: proposal.transfers };
        appendLine(CORPUS, line);
        written++;
      }
    } catch (e) {
      failed++;
      console.error(`${id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  },
  () => spent >= MAX_USD,
);

console.log(`Wrote ${written} sentences${failed ? `, ${failed} trades failed` : ''}. Spent about $${spent.toFixed(3)}.`);
if (spent >= MAX_USD) console.log(`Stopped at the --max-usd limit of $${MAX_USD}. Run it again to carry on.`);
