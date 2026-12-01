// Runs sentences given on the command line through the free parser, for a quick look.
import { currentLeague } from '../src/data/current-2026-27.ts';
import { handleTurn } from '../src/parse/converse.ts';
import { createRuleExtractor } from '../src/parse/rules.ts';
import { DATE } from './lib.ts';

const rules = createRuleExtractor();
for (const text of process.argv.slice(2)) {
  const turn = await handleTurn({ text, date: DATE }, currentLeague, rules);
  const said =
    turn.status === 'validated'
      ? turn.trade.map((leg) => `${leg.assets.map((a) => a.label).join(', ')} to ${leg.to}`).join('; ')
      : `ASKED: ${turn.reply}`;
  console.log(`${text}\n   -> ${said}`);
}
