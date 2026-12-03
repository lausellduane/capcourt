import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoLeague } from '../src/data/demo-2024-25.ts';
import { handleTurn } from '../src/parse/converse.ts';
import type { TurnResult } from '../src/parse/converse.ts';
import { createRuleExtractor } from '../src/parse/rules.ts';
import type { TradeProposal } from '../src/types.ts';

const rules = createRuleExtractor();
const say = (text: string, currentProposal?: TradeProposal) =>
  handleTurn({ text, currentProposal, date: '2025-02-02' }, demoLeague, rules);

/** "DAL>LAL luka-doncic" style summary of a trade, for compact assertions. */
const moves = (turn: TurnResult) =>
  (turn.proposal?.transfers ?? []).map((t) => {
    const a = t.asset;
    const what =
      a.kind === 'player'
        ? a.playerId
        : a.kind === 'pick'
          ? `${a.year} R${a.round} ${a.originalTeam}`
          : `$${a.amount}`;
    return `${t.from}>${t.to} ${what}`;
  });

const validated = (turn: TurnResult) => {
  assert.equal(turn.status, 'validated', turn.reply);
  return turn as Extract<TurnResult, { status: 'validated' }>;
};

test('"X and Y to the Team for Z" infers both teams from the rosters', async () => {
  const turn = validated(await say('Luka and Kleber to the Lakers for AD'));
  assert.deepEqual(moves(turn), [
    'DAL>LAL luka-doncic',
    'DAL>LAL maxi-kleber',
    'LAL>DAL anthony-davis',
  ]);
  assert.equal(turn.result.valid, false);
  assert.match(turn.reply, /Two ways to fix it/);
});

test('filler, question marks and misheard names are tolerated', async () => {
  const turn = validated(await say('Okay, what if we trade Luca Donchich for Anthony Davis?'));
  assert.deepEqual(moves(turn), ['DAL>LAL luka-doncic', 'LAL>DAL anthony-davis']);
});

test('names the recognizer mangled are matched by sound', async () => {
  // What Chrome actually heard for "Luka and Kleber to the Lakers for AD".
  const turn = validated(await say('Luka and Cleaver to the Lakers for ADD'));
  assert.deepEqual(moves(turn), [
    'DAL>LAL luka-doncic',
    'DAL>LAL maxi-kleber',
    'LAL>DAL anthony-davis',
  ]);

  const heardAs = async (text: string) => moves(validated(await say(text)));
  assert.deepEqual(await heardAs('trade Luca Don Chick for the Brow'), [
    'DAL>LAL luka-doncic',
    'LAL>DAL anthony-davis',
  ]);
  assert.deepEqual(await heardAs('Clever to the Lakers for Max Kristy'), [
    'DAL>LAL maxi-kleber',
    'LAL>DAL max-christie',
  ]);
  assert.deepEqual(await heardAs('Lakers send Hatchimura and Gabe Vinsent to Dallas'), [
    'LAL>DAL rui-hachimura',
    'LAL>DAL gabe-vincent',
    // Nothing was said to come back and Dallas can't simply take them, so the trade is shown as
    // said, with the ways it could work offered alongside.
  ]);
});

test('the full Doncic–Davis trade, spoken team by team, validates', async () => {
  const turn = validated(
    await say(
      'Lakers send Anthony Davis, Max Christie and a 2029 first to Dallas for Luka, Kleber and Markieff Morris. ' +
        "Lakers send Jalen Hood-Schifino and the Clippers' 2025 second to Utah. " +
        'Dallas sends a 2025 second to the Jazz. ' +
        'Jazz send $55,000 in cash to the Lakers and Jazz send 55 thousand cash to Dallas.',
    ),
  );
  assert.deepEqual(moves(turn), [
    'LAL>DAL anthony-davis',
    'LAL>DAL max-christie',
    'LAL>DAL 2029 R1 LAL',
    'DAL>LAL luka-doncic',
    'DAL>LAL maxi-kleber',
    'DAL>LAL markieff-morris',
    'LAL>UTA jalen-hood-schifino',
    'LAL>UTA 2025 R2 LAC',
    'DAL>UTA 2025 R2 DAL',
    'UTA>LAL $55000',
    'UTA>DAL $55000',
  ]);
  assert.equal(turn.result.valid, true);
  assert.match(turn.reply, /^That trade works\./);
});

test('"Team gets X from Team" and several teams in one sentence', async () => {
  const turn = await say('Lakers get Luka from the Mavs, Mavs get AD, and the Jazz get JHS from the Lakers');
  assert.deepEqual(moves(turn), [
    'DAL>LAL luka-doncic',
    'LAL>DAL anthony-davis',
    'LAL>UTA jalen-hood-schifino',
  ]);
});

test('edits build on the current trade', async () => {
  const first = validated(await say('Luka and Kleber to the Lakers for AD'));

  const added = validated(await say('add Gabe Vincent', first.proposal));
  assert.equal(moves(added).at(-1), 'LAL>DAL gabe-vincent');
  assert.equal(added.result.valid, true);

  const removed = validated(await say('take Kleber out', first.proposal));
  assert.deepEqual(moves(removed), ['DAL>LAL luka-doncic', 'LAL>DAL anthony-davis']);

  const swapped = validated(await say('swap Kleber for Morris', first.proposal));
  assert.deepEqual(moves(swapped), [
    'DAL>LAL luka-doncic',
    'DAL>LAL markieff-morris',
    'LAL>DAL anthony-davis',
  ]);

  const instead = validated(await say('Morris instead of Kleber', first.proposal));
  assert.deepEqual(moves(instead), moves(swapped));

  const appended = validated(await say('also Lakers send Hood-Schifino to Utah', first.proposal));
  assert.equal(moves(appended).at(-1), 'LAL>UTA jalen-hood-schifino');

  const fresh = validated(await say('trade Luka for AD', first.proposal));
  assert.deepEqual(moves(fresh), ['DAL>LAL luka-doncic', 'LAL>DAL anthony-davis']);
});

test('anything it cannot follow becomes a question, not a guess', async () => {
  const q = async (text: string, current?: TradeProposal) => {
    const turn = await say(text, current);
    assert.equal(turn.status, 'clarify');
    return turn.reply;
  };
  assert.match(await q('who is the best player in the league'), /didn't follow/);
  assert.match(await q('LeBron to the Mavs for Luka'), /couldn't find a player called "lebron"/);
  assert.match(await q('Luka to the Lakers for AD and a first'), /Which \w+ first/);
  assert.match(await q('a 2029 first to the Lakers'), /Which team is sending/);
  assert.match(await q('Luka and AD to the Jazz'), /different teams/);

  const first = validated(await say('Luka to the Lakers for AD'));
  assert.match(await q('remove Kleber', first.proposal), /Maxi Kleber isn't in the trade/);
  assert.match(await q('add a second', first.proposal), /Which team is adding/);
});

test('a bare name answers "who did you mean?"', async () => {
  const asked = await say('Luka and Zorblax to the Lakers for AD');
  assert.equal(asked.status, 'clarify');
  assert.ok(asked.status === 'clarify' && asked.pending);
  assert.equal(asked.pending.unknown, 'zorblax');

  const answer = (text: string) =>
    handleTurn({ text, pending: asked.pending, date: '2025-02-02' }, demoLeague, rules);

  for (const text of ['Maxi Kleber', 'I meant Kleber', 'Maxi cleaver']) {
    assert.deepEqual(moves(validated(await answer(text))), [
      'DAL>LAL luka-doncic',
      'DAL>LAL maxi-kleber',
      'LAL>DAL anthony-davis',
    ]);
  }

  // A wrong answer asks again and still remembers the original sentence.
  const again = await answer('Blorp');
  assert.ok(again.status === 'clarify');
  assert.deepEqual(again.pending, asked.pending);

  // A complete new trade is taken as a new trade, not as an answer.
  assert.deepEqual(moves(validated(await answer('trade Luka for AD'))), [
    'DAL>LAL luka-doncic',
    'LAL>DAL anthony-davis',
  ]);
});
