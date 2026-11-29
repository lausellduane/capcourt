import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoLeague } from '../src/data/demo-2024-25.ts';
import { validateTrade } from '../src/engine/validate.ts';
import { suggestFixes } from '../src/suggest.ts';
import type { League, TradeProposal, TradeTransfer } from '../src/types.ts';

const players = (from: string, to: string, ...ids: string[]): TradeTransfer[] =>
  ids.map((playerId) => ({ from, to, asset: { kind: 'player', playerId } }));

const pick = (from: string, to: string, year: number, round: 1 | 2, originalTeam: string): TradeTransfer => ({
  from,
  to,
  asset: { kind: 'pick', year, round, originalTeam },
});

const cash = (from: string, to: string, amount: number): TradeTransfer => ({
  from,
  to,
  asset: { kind: 'cash', amount },
});

// The February 2025 Doncic–Davis trade as executed.
const lukaTrade = (lakersFirst = 2029): TradeProposal => ({
  date: '2025-02-02',
  transfers: [
    ...players('DAL', 'LAL', 'luka-doncic', 'maxi-kleber', 'markieff-morris'),
    ...players('LAL', 'DAL', 'anthony-davis', 'max-christie'),
    pick('LAL', 'DAL', lakersFirst, 1, 'LAL'),
    ...players('LAL', 'UTA', 'jalen-hood-schifino'),
    pick('LAL', 'UTA', 2025, 2, 'LAC'),
    pick('DAL', 'UTA', 2025, 2, 'DAL'),
    cash('UTA', 'LAL', 55_000),
    cash('UTA', 'DAL', 55_000),
  ],
});

test('Doncic–Davis trade validates the way it actually worked', () => {
  const result = validateTrade(lukaTrade(), demoLeague);
  assert.deepEqual(result.issues, []);
  assert.equal(result.valid, true);

  const by = Object.fromEntries(result.teams.map((t) => [t.teamId, t]));
  // Lakers were over the first apron: 100% matching with combined salaries,
  // Morris coming in on the minimum exception.
  assert.equal(by.LAL.method, 'aggregated-matching');
  assert.ok(by.LAL.postTradeApronSalary <= 188_931_000);
  assert.equal(by.DAL.method, 'aggregated-matching');
  // Utah sent out no salary and took Hood-Schifino into its room exception.
  assert.equal(by.UTA.method, 'exceptions');
  // Dallas pick data isn't in the demo slice, and the engine says so.
  assert.ok(result.unchecked.some((u) => u.includes('Dallas')));
});

test('without the minimum exception for Morris, the Lakers take back too much', () => {
  const league: League = structuredClone(demoLeague);
  league.teams.DAL.roster.find((p) => p.id === 'markieff-morris')!.minimumContract = false;
  const result = validateTrade(lukaTrade(), league);
  assert.deepEqual(
    result.issues.map((i) => [i.code, i.teamId]),
    [['FIRST_APRON_TAKEBACK', 'LAL']],
  );
});

test('Utah has to send something, which is why it paid cash', () => {
  const proposal = lukaTrade();
  proposal.transfers = proposal.transfers.filter((t) => t.asset.kind !== 'cash');
  assert.deepEqual(
    validateTrade(proposal, demoLeague).issues.map((i) => [i.code, i.teamId]),
    [['EMPTY_SIDE', 'UTA']],
  );
});

test('Stepien rule: the Lakers could trade their 2029 first but not their 2028', () => {
  const result = validateTrade(lukaTrade(2028), demoLeague);
  assert.deepEqual(
    result.issues.map((i) => [i.code, i.teamId]),
    [['STEPIEN_RULE', 'LAL']],
  );
});

test('Lakers cannot trade a pick they do not own', () => {
  const result = validateTrade(lukaTrade(2025), demoLeague);
  assert.ok(result.issues.some((i) => i.code === 'PICK_NOT_OWNED' && i.teamId === 'LAL'));
});

test('suggestions repair a lopsided Davis-for-Doncic-and-Kleber swap', () => {
  const proposal: TradeProposal = {
    date: '2025-02-02',
    transfers: [
      ...players('DAL', 'LAL', 'luka-doncic', 'maxi-kleber'),
      ...players('LAL', 'DAL', 'anthony-davis'),
    ],
  };
  const base = validateTrade(proposal, demoLeague);
  // The Lakers would also blow through their existing second-apron hard cap.
  assert.deepEqual(
    base.issues.map((i) => [i.code, i.teamId]),
    [
      ['HARD_CAP', 'LAL'],
      ['FIRST_APRON_TAKEBACK', 'LAL'],
    ],
  );

  const fixes = suggestFixes(proposal, demoLeague);
  assert.ok(fixes.length >= 2);
  assert.ok(fixes.every((f) => f.result.valid));
  const text = fixes.map((f) => f.description).join('\n');
  assert.match(text, /adds Gabe Vincent/);
  assert.match(text, /keeps Maxi Kleber/);
  // Adding Hachimura would push hard-capped Dallas over the first apron.
  assert.doesNotMatch(text, /Rui Hachimura/);
});
