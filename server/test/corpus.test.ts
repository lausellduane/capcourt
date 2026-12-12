import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CORPUS, DATE, readLines, sameTrade } from '../eval/lib.ts';
import type { Sentence } from '../eval/lib.ts';
import { currentLeague } from './fixtures/league-2026-12-02.ts';
import { handleTurn } from '../src/parse/converse.ts';
import { createRuleExtractor } from '../src/parse/rules.ts';

// The sentence set in eval/corpus.jsonl: trades made up from the rosters, each written the way fans
// say trades, with the trade it was written for kept as the right answer. See eval/make-corpus.ts.
//
// Two things are held here. The free parser must go on understanding most of them, so a change that
// quietly loses a way of saying a trade is caught. And it must almost never come back with a
// different trade: a wrong answer is worse than a question, because a question goes on to the
// language model and a wrong answer goes to the fan.
test('the free parser understands most spoken trades, and almost never misreads one', async () => {
  // Every fourth sentence: enough to notice a change, quick enough to run every time.
  const sentences = readLines<Sentence>(CORPUS).filter((_, i) => i % 4 === 0);
  assert.ok(sentences.length > 500, 'the sentence set is there');

  const rules = createRuleExtractor();
  let right = 0;
  const wrong: string[] = [];
  for (const sentence of sentences) {
    const turn = await handleTurn({ text: sentence.text, date: DATE }, currentLeague, rules);
    if (turn.status !== 'validated') continue;
    if (sameTrade(sentence.expected, turn.proposal)) right++;
    else wrong.push(sentence.text);
  }

  const share = right / sentences.length;
  assert.ok(share >= 0.82, `understood ${(share * 100).toFixed(1)}% of ${sentences.length}; it was 86% when this test was written`);
  assert.ok(wrong.length <= 2, `misread ${wrong.length}:\n${wrong.join('\n')}`);
});
