/**
 * Scores parsers on the sentence set: the app's own free rule-based parser,
 * and Claude at whichever sizes are asked for. A sentence is right when the
 * parser comes back with exactly the trade it was written for.
 *
 *   npm run eval:run -- --who rules                       # free
 *   npm run eval:run -- --who rules,haiku,sonnet,opus --limit 60 --max-usd 3
 *
 * Answers are kept in eval/results/<who>.jsonl, and a sentence already
 * answered is not asked again, so a run can be stopped and carried on.
 * The Claude ones spend API credit: each stops at --max-usd.
 */
import { existsSync, writeFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { currentLeague } from '../src/data/current-2026-27.ts';
import { createClaudeExtractor } from '../src/parse/claude.ts';
import type { Extractor } from '../src/parse/claude.ts';
import { handleTurn } from '../src/parse/converse.ts';
import { createRuleExtractor } from '../src/parse/rules.ts';
import { CORPUS, DATE, RESULTS, STYLES, appendLine, args, costOf, inParallel, readLines, sameTrade } from './lib.ts';
import type { Sentence, Usage } from './lib.ts';

const MODELS: Record<string, string> = {
  haiku: 'claude-haiku-5-5',
  sonnet: 'claude-sonnet-5-5',
  opus: 'claude-opus-5-5',
};

interface Answer {
  id: string;
  /** right: the trade asked for. wrong: a different trade. asked: it came back with a question. error: the call failed. */
  outcome: 'right' | 'wrong' | 'asked' | 'error';
  /** What it said or did instead, for reading the misses. */
  note?: string;
  ms: number;
  usd: number;
}

const options = args();
const who = (options.who ?? 'rules').split(',').map((s) => s.trim());
const LIMIT = options.limit ? Number(options.limit) : Infinity;
const MAX_USD = Number(options['max-usd'] ?? 2);
const WIDTH = Number(options.parallel ?? 4);

const corpus = readLines<Sentence>(CORPUS);
if (corpus.length === 0) {
  console.error('The sentence set is empty. Build it first: npm run eval:corpus');
  process.exit(1);
}
// With a limit, an even spread over the set, not just its first trades.
const sample = LIMIT >= corpus.length ? corpus : corpus.filter((_, i) => Math.floor((i * LIMIT) / corpus.length) !== Math.floor(((i - 1) * LIMIT) / corpus.length));

async function answer(sentence: Sentence, extractor: Extractor): Promise<Omit<Answer, 'usd'>> {
  const started = Date.now();
  try {
    const turn = await handleTurn({ text: sentence.text, date: DATE }, currentLeague, extractor);
    const ms = Date.now() - started;
    if (turn.status !== 'validated') return { id: sentence.id, outcome: 'asked', note: turn.reply, ms };
    if (sameTrade(sentence.expected, turn.proposal)) return { id: sentence.id, outcome: 'right', ms };
    const got = turn.trade.map((leg) => `${leg.assets.map((a) => a.label).join(', ')} to ${leg.to}`).join('; ');
    return { id: sentence.id, outcome: 'wrong', note: got, ms };
  } catch (e) {
    return { id: sentence.id, outcome: 'error', note: e instanceof Error ? e.message : String(e), ms: Date.now() - started };
  }
}

for (const name of who) {
  const model = MODELS[name];
  if (name !== 'rules' && !model) {
    console.error(`Unknown parser "${name}". Use rules, haiku, sonnet or opus.`);
    continue;
  }
  if (model && !process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    console.error('No API key found. Run it through npm so server/.env.local is read: npm run eval:run');
    process.exit(1);
  }

  const file = `${RESULTS}/${name}.jsonl`;
  // --again forgets earlier answers: for the free parser after it has been changed.
  if (options.again && existsSync(file)) writeFileSync(file, '');
  const done = new Map(readLines<Answer>(file).map((a) => [a.id, a]));
  const todo = sample.filter((s) => !done.has(s.id));

  let spent = 0;
  let last: Usage | undefined;
  const extractor = model
    ? createClaudeExtractor(new Anthropic(), { model, onUsage: (usage) => (last = usage) })
    : createRuleExtractor();

  // The free parser runs in a blink; the paid ones a few at a time.
  await inParallel(
    todo,
    model ? WIDTH : 1,
    async (sentence) => {
      last = undefined;
      const result = await answer(sentence, extractor);
      // With several requests in flight `last` may be another's, but each costs about the same.
      const usd = model && last ? costOf(model, last) : 0;
      spent += usd;
      const line: Answer = { ...result, usd };
      done.set(line.id, line);
      appendLine(file, line);
    },
    () => spent >= MAX_USD,
  );

  // ---- The score ----
  const scored = sample.filter((s) => done.has(s.id));
  const right = (list: Sentence[]) => list.filter((s) => done.get(s.id)!.outcome === 'right').length;
  const pct = (n: number, of: number) => (of === 0 ? '  -' : `${Math.round((n / of) * 100)}%`.padStart(4));
  const count = (outcome: Answer['outcome']) => scored.filter((s) => done.get(s.id)!.outcome === outcome).length;
  const ms = scored.map((s) => done.get(s.id)!.ms).sort((a, b) => a - b);
  const total = [...done.values()].reduce((sum, a) => sum + a.usd, 0);

  console.log(`\n=== ${name}${model ? ` (${model})` : ''} ===`);
  console.log(`${right(scored)} of ${scored.length} right (${pct(right(scored), scored.length).trim()}). ${count('asked')} asked a question, ${count('wrong')} got a different trade, ${count('error')} failed.`);
  console.log(`By style:  ${STYLES.map((style) => `${style} ${pct(right(scored.filter((s) => s.style === style)), scored.filter((s) => s.style === style).length).trim()}`).join(' · ')}`);
  const shapes = [...new Set(scored.map((s) => s.shape))];
  console.log(`By size:   ${shapes.map((shape) => `${shape} ${pct(right(scored.filter((s) => s.shape === shape)), scored.filter((s) => s.shape === shape).length).trim()}`).join(' · ')}`);
  if (ms.length) console.log(`Time:      half under ${ms[Math.floor(ms.length / 2)]} ms, nine in ten under ${ms[Math.floor(ms.length * 0.9)]} ms`);
  if (model) console.log(`Cost:      $${total.toFixed(3)} for ${done.size} sentences, about $${((total / Math.max(done.size, 1)) * 1000).toFixed(2)} per thousand`);
  if (scored.length < sample.length) console.log(`Stopped early at the --max-usd limit of $${MAX_USD}: ${sample.length - scored.length} sentences not asked.`);
}
