import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentLeague } from '../src/data/current-2026-27.ts';
import { handleTurn } from '../src/parse/converse.ts';
import type { TurnResult } from '../src/parse/converse.ts';
import { createRuleExtractor } from '../src/parse/rules.ts';
import { SEASONS } from '../src/seasons.ts';
import type { TradeProposal } from '../src/types.ts';

const rules = createRuleExtractor();
const say = (text: string, currentProposal?: TradeProposal) =>
  handleTurn({ text, currentProposal, date: '2026-11-29' }, currentLeague, rules);

const validated = (turn: TurnResult) => {
  assert.equal(turn.status, 'validated', turn.reply);
  return turn as Extract<TurnResult, { status: 'validated' }>;
};
const players = (turn: TurnResult) =>
  (turn.proposal?.transfers ?? []).map(
    (t) => `${t.from}>${t.to} ${t.asset.kind === 'player' ? t.asset.playerId : t.asset.kind}`,
  );

test('the current data is internally consistent', () => {
  const season = SEASONS[currentLeague.season];
  const ids = new Set<string>();
  for (const team of Object.values(currentLeague.teams)) {
    const listed = team.roster.reduce((sum, p) => sum + p.salary, 0);
    // Team totals also carry waived players, so they are never below the roster's sum.
    assert.ok(team.teamSalary >= listed, team.name);
    assert.ok(team.teamSalary < season.secondApron, team.name);
    assert.ok((team.rosterCount ?? 0) >= 13 && (team.rosterCount ?? 0) <= 15, team.name);
    for (const p of team.roster) {
      assert.ok(!ids.has(p.id), `duplicate id ${p.id}`);
      ids.add(p.id);
    }
  }
});

test('the example trades shown in the app behave as described', async () => {
  const first = validated(await say('Vanderbilt to the Jazz for Josh Green'));
  assert.deepEqual(players(first), ['LAL>UTA jarred-vanderbilt', 'UTA>LAL josh-green']);
  assert.equal(first.result.valid, true);

  const added = validated(await say('Add Jake LaRavia', first.proposal));
  assert.equal(players(added).at(-1), 'LAL>UTA jake-laravia');
  assert.match(added.reply, /Utah Jazz would have 16 players/);

  const swapped = validated(await say('Swap LaRavia for Hardy', added.proposal));
  assert.equal(players(swapped).at(-1), 'LAL>UTA jaden-hardy');
});

test('players signed last summer cannot be traded yet', async () => {
  const turn = validated(await say('Markkanen to the Lakers for Austin Reaves'));
  assert.equal(turn.result.valid, false);
  assert.match(turn.reply, /Austin Reaves can't be traded until 2027-01-15/);
});

test('current names are matched when misheard or shortened', async () => {
  assert.deepEqual(players(validated(await say('Lowry Markanen to the Lakers for Luca'))), [
    'UTA>LAL lauri-markkanen',
    'LAL>UTA luka-doncic',
  ]);
  assert.deepEqual(
    players(validated(await say('Cooper Flag and PJ Washington to the Jazz for triple J'))),
    ['DAL>UTA cooper-flagg', 'DAL>UTA pj-washington', 'UTA>DAL jaren-jackson'],
  );
});

const codes = (turn: TurnResult) => validated(turn).result.issues.map((i) => i.code);

test('pick ownership comes from the current data', async () => {
  // The Lakers' 2029 first went to Dallas in the Doncic trade.
  assert.ok(codes(await say('Lakers send Bronny and a 2029 first to Utah for Collier')).includes('PICK_NOT_OWNED'));
  const dallas = validated(await say('Mavericks send the Lakers 2029 first to the Bulls for a 2033 second'));
  assert.deepEqual(dallas.proposal.transfers[0].asset, { kind: 'pick', year: 2029, round: 1, originalTeam: 'LAL' });

  // A pick held from another team is found without naming it, or by naming it.
  assert.equal(validated(await say('Lakers send Bronny and a 2031 second to Utah for Collier')).result.valid, true);
  assert.equal(validated(await say('Nets send the Knicks 2029 first to the Bulls for a 2033 second')).result.valid, true);
});

test('the Stepien rule uses the current picks', async () => {
  // Their only sure first; 2031 and 2033 already belong to Utah.
  assert.ok(codes(await say('Lakers send Bronny and a 2032 first to Utah for Collier')).includes('STEPIEN_RULE'));
  assert.ok(codes(await say('Bulls send a 2028 first and a 2029 first to the Pistons for a 2030 second')).includes('STEPIEN_RULE'));
  assert.equal(validated(await say('Bulls send a 2028 first to the Pistons for a 2030 second')).result.valid, true);
});

test('frozen picks cannot be traded, and conditional ones are flagged as not checked', async () => {
  const frozen = validated(await say('Celtics send a 2032 first to the Bulls for a 2033 second'));
  assert.match(frozen.reply, /Boston Celtics' 2032 first-round pick .BOS. is frozen/);

  const conditional = validated(await say('Warriors send a 2030 first to the Bulls for a 2033 second'));
  assert.equal(conditional.result.valid, true);
  assert.match(conditional.result.unchecked.join(' '), /Golden State Warriors' claim to the 2030 first-round pick/);
});

test('all 30 teams are there, and players are found on the team they play for now', async () => {
  assert.equal(Object.keys(currentLeague.teams).length, 30);
  assert.deepEqual(players(validated(await say('trade Luka for AD'))), [
    'LAL>WAS luka-doncic',
    'WAS>LAL anthony-davis',
  ]);
  assert.deepEqual(players(validated(await say('Wemby for Jokic'))), [
    'SAS>DEN victor-wembanyama',
    'DEN>SAS nikola-jokic',
  ]);
});

test('a shared surname asks which player, unless one is clearly the star', async () => {
  const turn = await say('Green to the Lakers for Vanderbilt');
  assert.equal(turn.status, 'clarify');
  assert.match(turn.reply, /Draymond Green/);
  // Luka Doncic, not Luka Garza.
  assert.equal(players(validated(await say('Luka to the Jazz for Markkanen')))[0], 'LAL>UTA luka-doncic');
});

test('hard caps already in force block trades that would cross them', async () => {
  const capped = Object.values(currentLeague.teams).filter((t) => t.hardCap);
  assert.equal(capped.length, 25);
  assert.deepEqual(
    capped.filter((t) => t.hardCap === 'second').map((t) => t.id).sort(),
    ['GSW', 'HOU', 'MIN', 'PHX'],
  );

  // Cleveland sits about $45K under its first-apron hard cap.
  const turn = validated(await say('Sam Merrill to the Bulls for Isaac Okoro'));
  assert.ok(turn.result.issues.some((i) => i.code === 'HARD_CAP' && i.teamId === 'CLE'), turn.reply);
  // The same swap in salary going the other way is fine.
  assert.equal(validated(await say('Sam Merrill to the Bulls for Zach Collins')).result.valid, true);
});
