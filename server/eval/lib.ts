/**
 * Shared by the two halves of the parser comparison: building the set of
 * sentences, and scoring what each parser makes of them.
 *
 * Every sentence in the set was written for a trade this code made up
 * itself, so the right answer is known without anyone marking it by hand.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TradeProposal, TradeTransfer } from '../src/types.ts';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const CORPUS = `${HERE}/corpus.jsonl`;
export const RESULTS = `${HERE}/results`;
/** The day every trade in the set is dated, so rosters and trade dates read the same on every run. */
export const DATE = '2026-11-30';

/** The ways a fan might say a trade. Each sentence is written in one of them. */
export const STYLES = ['plain', 'casual', 'last-names', 'team-first', 'wordy', 'terse', 'nicknames', 'misheard'] as const;
export type Style = (typeof STYLES)[number];

export interface Sentence {
  /** Which made-up trade it describes, and which way of saying it. */
  id: string;
  trade: string;
  style: Style;
  /** How big the trade is: the level whose shape it was dealt from. */
  shape: string;
  text: string;
  /** The trade the sentence describes: what a parser should come back with. */
  expected: TradeTransfer[];
}

export const keyOf = (t: TradeTransfer) => `${t.from}>${t.to}:${JSON.stringify(t.asset)}`;

/** Whether a parser's trade is the one the sentence described: the same moves, no more and no fewer. */
export function sameTrade(expected: TradeTransfer[], got: TradeProposal | undefined): boolean {
  if (!got) return false;
  const want = new Set(expected.map(keyOf));
  const have = new Set(got.transfers.map(keyOf));
  return want.size === have.size && [...want].every((key) => have.has(key));
}

export function readLines<T>(file: string): T[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as T);
}

export function appendLine(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(value)}\n`);
}

/** Dollars per million tokens: input, output, cached input read, cached input written. From Anthropic's price list. */
export const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
};

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export const costOf = (model: string, usage: Usage): number => {
  const price = PRICES[model];
  if (!price) return 0;
  return (
    (usage.input * price.input + usage.output * price.output + usage.cacheRead * price.cacheRead + usage.cacheWrite * price.cacheWrite) /
    1e6
  );
};

/** Reads `--name value` and `--flag` from the command line. */
export function args(): Record<string, string> {
  const out: Record<string, string> = {};
  const list = process.argv.slice(2);
  for (let i = 0; i < list.length; i++) {
    if (!list[i].startsWith('--')) continue;
    const next = list[i + 1];
    out[list[i].slice(2)] = next && !next.startsWith('--') ? list[++i] : 'true';
  }
  return out;
}

/** Runs `work` over `items`, a few at a time, in order of starting. Stops early when `stop` says so. */
export async function inParallel<T>(items: T[], width: number, work: (item: T) => Promise<void>, stop: () => boolean): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, width) }, async () => {
      while (next < items.length && !stop()) await work(items[next++]);
    }),
  );
}
