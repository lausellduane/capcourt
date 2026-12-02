import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoLeague } from '../src/data/demo-2024-25.ts';
import type { Extractor } from '../src/parse/claude.ts';
import { handleTurn, withoutFixes } from '../src/parse/converse.ts';
import { interpretTrade } from '../src/parse/interpret.ts';
import type { SpokenTrade } from '../src/parse/interpret.ts';
import { resolvePlayer } from '../src/parse/players.ts';
import { resolveTeam } from '../src/parse/teams.ts';

type SpokenTransfer = SpokenTrade['transfers'][number];

const blank = { player: null, pickYear: null, pickRound: null, pickOriginalTeam: null, cashAmount: null };
const player = (from: string, to: string, name: string): SpokenTransfer => ({
  ...blank,
  from,
  to,
  kind: 'player',
  player: name,
});
const pick = (from: string, to: string, extra: Partial<SpokenTransfer> = {}): SpokenTransfer => ({
  ...blank,
  from,
  to,
  kind: 'pick',
  ...extra,
});
const spoken = (...transfers: SpokenTransfer[]): SpokenTrade => ({ transfers, clarification: null });

/** Stands in for Claude: returns a canned extraction and records what it was asked. */
const fakeExtractor = (out: SpokenTrade) => {
  const calls: Parameters<Extractor>[] = [];
  const extract: Extractor = async (...args) => {
    calls.push(args);
    return out;
  };
  return { extract, calls };
};

test('team names resolve from ids, cities, nicknames and slang', () => {
  assert.equal(resolveTeam('LAL'), 'LAL');
  assert.equal(resolveTeam('the Lakers'), 'LAL');
  assert.equal(resolveTeam('Los Angeles Lakers'), 'LAL');
  assert.equal(resolveTeam('Mavs'), 'DAL');
  assert.equal(resolveTeam('Golden State'), 'GSW');
  assert.equal(resolveTeam('Sixers'), 'PHI');
  assert.equal(resolveTeam('the Sonics'), undefined);
});

test('player names resolve despite accents, nicknames and mishearings', () => {
  const name = (s: string, team?: string) => {
    const r = resolvePlayer(s, demoLeague, team);
    return r.status === 'found' ? r.match.player.id : r.status;
  };
  assert.equal(name('luka-doncic'), 'luka-doncic');
  assert.equal(name('Luka Dončić'), 'luka-doncic');
  assert.equal(name('Luka'), 'luka-doncic');
  assert.equal(name('Luca Donchich'), 'luka-doncic');
  assert.equal(name('Hachimura'), 'rui-hachimura');
  assert.equal(name('Max Christy'), 'max-christie');
  assert.equal(name('LeBron James'), 'unknown');
});

test('a first-name collision is ambiguous until the team narrows it', () => {
  const league = structuredClone(demoLeague);
  league.teams.DAL.roster.push({ id: 'max-other', name: 'Max Other', salary: 5_000_000 });
  assert.equal(resolvePlayer('Max', league).status, 'ambiguous');
  const narrowed = resolvePlayer('Max', league, 'LAL');
  assert.equal(narrowed.status === 'found' && narrowed.match.player.id, 'max-christie');
});

test('loose extraction becomes an exact proposal', () => {
  const { proposal, questions } = interpretTrade(
    spoken(
      player('Mavericks', 'Lakers', 'Luca Donchich'),
      player('LAL', 'DAL', 'anthony-davis'),
      pick('LAL', 'DAL', { pickYear: 2029, pickRound: 1 }),
      pick('LAL', 'UTA', { pickYear: 2025, pickRound: 2, pickOriginalTeam: 'Clippers' }),
    ),
    demoLeague,
  );
  assert.deepEqual(questions, []);
  assert.deepEqual(proposal.transfers, [
    { from: 'DAL', to: 'LAL', asset: { kind: 'player', playerId: 'luka-doncic' } },
    { from: 'LAL', to: 'DAL', asset: { kind: 'player', playerId: 'anthony-davis' } },
    { from: 'LAL', to: 'DAL', asset: { kind: 'pick', year: 2029, round: 1, originalTeam: 'LAL' } },
    { from: 'LAL', to: 'UTA', asset: { kind: 'pick', year: 2025, round: 2, originalTeam: 'LAC' } },
  ]);
});

test('missing or wrong details turn into questions', () => {
  const q = (...t: SpokenTransfer[]) => interpretTrade(spoken(...t), demoLeague).questions;
  assert.match(q(pick('LAL', 'DAL', { pickRound: 1 }))[0], /Which \w+ first/);
  assert.match(q(pick('LAL', 'DAL', { pickYear: 2029 }))[0], /first or a second/);
  assert.match(q(player('LAL', 'DAL', 'LeBron James'))[0], /couldn't find/);
  assert.match(q(player('LAL', 'DAL', 'Luka Doncic'))[0], /plays for the Mavericks, not the Lakers/);
  assert.match(q(player('LAL', 'BOS', 'Anthony Davis'))[0], /don't have contract data for the Celtics/);
  assert.match(q()[0], /didn't catch a trade/);
});

const lopsided = spoken(
  player('DAL', 'LAL', 'Luka'),
  player('DAL', 'LAL', 'Kleber'),
  player('LAL', 'DAL', 'Anthony Davis'),
);

test('a full turn: invalid trade gets a spoken verdict and a fix', async () => {
  const turn = await handleTurn(
    { text: 'Luka and Kleber to the Lakers for AD', date: '2025-02-02' },
    demoLeague,
    fakeExtractor(lopsided).extract,
  );
  assert.ok(turn.status === 'validated' && !turn.result.valid);
  assert.match(turn.reply, /^That trade doesn't work\./);
  assert.match(turn.reply, /can't take back more salary than it sends/);
  assert.match(turn.reply, /Two ways to fix it: Los Angeles Lakers adds Gabe Vincent/);
});

test('a try at the daily challenge is answered without the fixes', async () => {
  const turn = await handleTurn(
    { text: 'Luka and Kleber to the Lakers for AD', date: '2025-02-02' },
    demoLeague,
    fakeExtractor(lopsided).extract,
  );
  assert.ok(turn.status === 'validated' && turn.suggestions.length > 0);
  const held = withoutFixes(turn, demoLeague);
  assert.deepEqual(held.suggestions, []);
  assert.match(held.reply, /can't take back more salary than it sends/);
  assert.doesNotMatch(held.reply, /Gabe Vincent|fix it/);
  assert.match(held.reply, /No fixes on the daily challenge/);
  assert.equal(held.result, turn.result);
});

test('a follow-up turn passes the current trade to the extractor and can fix it', async () => {
  const firstTurn = await handleTurn(
    { text: 'Luka and Kleber for AD', date: '2025-02-02' },
    demoLeague,
    fakeExtractor(lopsided).extract,
  );
  assert.equal(firstTurn.status, 'validated');

  const { extract, calls } = fakeExtractor(
    spoken(...lopsided.transfers, player('LAL', 'DAL', 'Gabe Vincent')),
  );
  const second = await handleTurn(
    { text: 'add Gabe Vincent', currentProposal: firstTurn.proposal, date: '2025-02-02' },
    demoLeague,
    extract,
  );
  assert.deepEqual(calls[0][1], firstTurn.proposal);
  assert.ok(second.status === 'validated' && second.result.valid);
  assert.match(second.reply, /^That trade works\./);
});

test('an unclear turn asks a question and keeps the current trade', async () => {
  const current = { transfers: [] };
  const turn = await handleTurn(
    { text: 'send a first to Dallas', currentProposal: current },
    demoLeague,
    fakeExtractor(spoken(pick('LAL', 'DAL', { pickRound: 1 }))).extract,
  );
  assert.equal(turn.status, 'clarify');
  assert.match(turn.reply, /Which \w+ first/);
  assert.equal(turn.proposal, current);
});
