import assert from 'node:assert/strict';
import { test } from 'node:test';
import { capView } from '../src/capView.ts';
import { validateTrade } from '../src/engine/validate.ts';
import { whyItWorks } from '../src/explain.ts';
import { EFFECTS } from '../src/effects.ts';
import { VOICES, voicesOf } from '../src/voices.ts';
import { SEASONS, expandedLimit } from '../src/seasons.ts';
import type { League, Player, TeamState, TradeProposal, TradeTransfer } from '../src/types.ts';

const M = 1_000_000;

const player = (id: string, salaryM: number, extra: Partial<Player> = {}): Player => ({
  id,
  name: id,
  salary: salaryM * M,
  ...extra,
});

const team = (
  id: string,
  salaryM: number,
  roster: Player[],
  extra: Partial<TeamState> = {},
): TeamState => ({ id, name: id, teamSalary: salaryM * M, roster, ...extra });

const league = (...teams: TeamState[]): League => ({
  season: '2026-27',
  teams: Object.fromEntries(teams.map((t) => [t.id, t])),
});

const send = (from: string, to: string, ...playerIds: string[]): TradeTransfer[] =>
  playerIds.map((playerId) => ({ from, to, asset: { kind: 'player', playerId } }));

const trade = (...transfers: TradeTransfer[][]): TradeProposal => ({
  transfers: transfers.flat(),
  date: '2026-12-20',
});

const codes = (p: TradeProposal, l: League) => validateTrade(p, l).issues.map((i) => i.code);

test('expanded matching tiers for 2026-27', () => {
  const s = SEASONS['2026-27'];
  assert.equal(expandedLimit(5 * M, s), 10_250_000); // 200% + $250K
  assert.equal(expandedLimit(20 * M, s), 29_096_000); // + scaled $7.5M
  assert.equal(expandedLimit(40 * M, s), 50_250_000); // 125% + $250K
});

test('team with cap room absorbs salary without matching', () => {
  const l = league(
    team('A', 150, [player('a1', 2)]),
    team('B', 190, [player('b1', 14)]),
  );
  const result = validateTrade(trade(send('A', 'B', 'a1'), send('B', 'A', 'b1')), l);
  assert.equal(result.valid, true);
  assert.equal(result.teams.find((t) => t.teamId === 'A')?.method, 'cap-room');
});

test('team below the first apron can take back extra salary and gets hard-capped', () => {
  const l = league(
    team('C', 190, [player('c1', 20)]),
    team('B', 150, [player('b1', 28)]),
  );
  const result = validateTrade(trade(send('C', 'B', 'c1'), send('B', 'C', 'b1')), l);
  assert.equal(result.valid, true);
  const c = result.teams.find((t) => t.teamId === 'C');
  assert.equal(c?.method, 'expanded-matching');
  assert.equal(c?.hardCapTriggered, 'first');
});

test('taking back more than the expanded limit is a mismatch with the exact excess', () => {
  const l = league(
    team('C', 190, [player('c1', 20)]),
    team('B', 150, [player('b1', 30)]),
  );
  const result = validateTrade(trade(send('C', 'B', 'c1'), send('B', 'C', 'b1')), l);
  assert.equal(result.valid, false);
  const issue = result.issues.find((i) => i.code === 'SALARY_MISMATCH');
  assert.equal(issue?.teamId, 'C');
  assert.equal(issue?.data?.excess, 904_000);
});

test('team that would finish above the first apron cannot take back more than it sends', () => {
  const l = league(
    team('C', 205, [player('c1', 20)]),
    team('B', 150, [player('b1', 28)]),
  );
  assert.deepEqual(codes(trade(send('C', 'B', 'c1'), send('B', 'C', 'b1')), l), [
    'FIRST_APRON_TAKEBACK',
  ]);
});

test('second-apron team cannot aggregate, but one-for-one still works', () => {
  const l = league(
    team('A', 225, [player('a1', 20), player('a2', 10)]),
    team('B', 150, [player('b1', 28), player('b2', 19)]),
  );
  assert.deepEqual(codes(trade(send('A', 'B', 'a1', 'a2'), send('B', 'A', 'b1')), l), [
    'SECOND_APRON_AGGREGATION',
  ]);

  const oneForOne = validateTrade(trade(send('A', 'B', 'a1'), send('B', 'A', 'b2')), l);
  assert.equal(oneForOne.valid, true);
  assert.equal(oneForOne.teams.find((t) => t.teamId === 'A')?.method, 'matching');
});

test('aggregating below the second apron triggers a second-apron hard cap', () => {
  const l = league(
    team('A', 212, [player('a1', 20), player('a2', 10)]),
    team('B', 150, [player('b1', 28)]),
  );
  const result = validateTrade(trade(send('A', 'B', 'a1', 'a2'), send('B', 'A', 'b1')), l);
  assert.equal(result.valid, true);
  const a = result.teams.find((t) => t.teamId === 'A');
  assert.equal(a?.method, 'aggregated-matching');
  assert.equal(a?.hardCapTriggered, 'second');
});

test('recently acquired player cannot be aggregated', () => {
  const l = league(
    team('A', 212, [player('a1', 20, { aggregatableOn: '2027-01-15' }), player('a2', 10)]),
    team('B', 150, [player('b1', 28)]),
  );
  assert.deepEqual(codes(trade(send('A', 'B', 'a1', 'a2'), send('B', 'A', 'b1')), l), [
    'AGGREGATION_RESTRICTED',
  ]);
});

test('existing hard cap blocks a trade that would cross it', () => {
  const l = league(
    team('A', 207, [player('a1', 20)], { hardCap: 'first' }),
    team('B', 150, [player('b1', 24)]),
  );
  assert.ok(codes(trade(send('A', 'B', 'a1'), send('B', 'A', 'b1')), l).includes('HARD_CAP'));
});

test('minimum-contract players need no matching salary', () => {
  const l = league(
    team('A', 215, [player('a1', 3)]),
    team('B', 190, [player('b1', 3), player('b2', 2.3, { minimumContract: true })]),
  );
  assert.equal(validateTrade(trade(send('A', 'B', 'a1'), send('B', 'A', 'b1', 'b2')), l).valid, true);
});

test('no-trade clause needs consent', () => {
  const l = league(
    team('A', 190, [player('a1', 20, { noTradeClause: true })]),
    team('B', 190, [player('b1', 20)]),
  );
  const p = trade(send('A', 'B', 'a1'), send('B', 'A', 'b1'));
  assert.deepEqual(codes(p, l), ['NO_TRADE_CLAUSE']);
  assert.equal(validateTrade({ ...p, consents: ['a1'] }, l).valid, true);
});

test('recently signed player is not yet tradable', () => {
  const l = league(
    team('A', 190, [player('a1', 20, { tradableOn: '2027-01-15' })]),
    team('B', 190, [player('b1', 20)]),
  );
  assert.deepEqual(codes(trade(send('A', 'B', 'a1'), send('B', 'A', 'b1')), l), ['NOT_YET_TRADABLE']);
});

test('unwaived trade bonus counts as incoming salary', () => {
  const l = league(
    team('A', 215, [player('a1', 20)]),
    team('B', 190, [player('b1', 19, { tradeBonus: 2 * M })]),
  );
  const p = trade(send('A', 'B', 'a1'), send('B', 'A', 'b1'));
  assert.deepEqual(codes(p, l), ['FIRST_APRON_TAKEBACK']);
  assert.equal(validateTrade({ ...p, waivedTradeBonuses: ['b1'] }, l).valid, true);
});

test('cash limits and second-apron cash ban', () => {
  const l = league(
    team('A', 190, [player('a1', 20)]),
    team('B', 190, [player('b1', 20)]),
    team('C', 225, [player('c1', 20)]),
  );
  const overLimit = trade(send('A', 'B', 'a1'), send('B', 'A', 'b1'), [
    { from: 'A', to: 'B', asset: { kind: 'cash', amount: 9 * M } },
  ]);
  assert.deepEqual(codes(overLimit, l), ['CASH_LIMIT', 'CASH_LIMIT']); // sender and receiver

  const apronCash = trade(send('C', 'B', 'c1'), send('B', 'C', 'b1'), [
    { from: 'C', to: 'B', asset: { kind: 'cash', amount: 1 * M } },
  ]);
  assert.deepEqual(codes(apronCash, l), ['SECOND_APRON_CASH']);
});

test('roster limit', () => {
  const l = league(
    team('A', 190, [player('a1', 20)], { rosterCount: 15 }),
    team('B', 190, [player('b1', 10), player('b2', 10)], { rosterCount: 15 }),
  );
  const result = validateTrade(trade(send('A', 'B', 'a1'), send('B', 'A', 'b1', 'b2')), l);
  assert.deepEqual(
    result.issues.map((i) => [i.code, i.teamId]),
    [['ROSTER_OVER', 'A']],
  );
});

test('picks more than seven drafts out are not tradable', () => {
  const l = league(
    team('A', 190, [player('a1', 20)], { picks: [{ year: 2034, round: 1, originalTeam: 'A' }] }),
    team('B', 190, [player('b1', 20)]),
  );
  const p = trade(send('A', 'B', 'a1'), send('B', 'A', 'b1'), [
    { from: 'A', to: 'B', asset: { kind: 'pick', year: 2034, round: 1, originalTeam: 'A' } },
  ]);
  assert.deepEqual(codes(p, l), ['PICK_OUT_OF_RANGE']);
});

test('bad input is reported, not thrown', () => {
  const l = league(team('A', 190, [player('a1', 20)]), team('B', 190, [player('b1', 20)]));
  const result = validateTrade(trade(send('A', 'B', 'nobody'), send('B', 'A', 'b1')), l);
  assert.equal(result.valid, false);
  assert.ok(result.issues.some((i) => i.code === 'UNKNOWN_PLAYER'));

  const unknownTeam = validateTrade(trade(send('A', 'ZZZ', 'a1')), l);
  assert.deepEqual(unknownTeam.issues.map((i) => i.code), ['UNKNOWN_TEAM']);
});

test('the cap picture places each team against the lines after the trade', () => {
  const l = league(
    // Counts $4M more toward the aprons than toward the cap and tax.
    team('C', 195, [player('c1', 20)], { apronSalary: 199 * M, rosterCount: 15 }),
    team('B', 150, [player('b1', 28)]),
  );
  const result = validateTrade(trade(send('C', 'B', 'c1'), send('B', 'C', 'b1')), l);
  assert.equal(result.valid, true);
  assert.equal(result.lines.luxuryTax, SEASONS['2026-27'].luxuryTax);

  const c = capView(result.teams.find((t) => t.teamId === 'C')!, result.lines);
  assert.equal(c.before, 195 * M);
  assert.equal(c.after, 203 * M);
  assert.equal(c.zone, 'tax');
  assert.equal(c.zoneBefore, 'over');
  assert.equal(c.standing, '$2.6M into the tax, $2.0M below the first apron');
  assert.deepEqual(c.hardCap, { level: 'first', room: 2_015_000, isNew: true });
  assert.equal(c.players, 15);
  // The apron mark sits where this team's payroll would reach it.
  assert.equal(c.marks.first - c.after, 2_015_000);

  const b = capView(result.teams.find((t) => t.teamId === 'B')!, result.lines);
  assert.equal(b.zone, 'room');
  assert.equal(b.zoneBefore, undefined);
  assert.equal(b.standing, '$23.0M of cap room');
  assert.equal(b.hardCap, undefined);
});

test('five differently named voices are offered for each of female, male and robot', () => {
  for (const kind of ['female', 'male', 'robot'] as const) assert.equal(voicesOf(kind).length, 5);
  assert.equal(new Set(VOICES.map((v) => v.id)).size, 15);
  assert.equal(new Set(VOICES.map((v) => v.name)).size, 15);
  // Every robot has an effect, and no two share one.
  assert.equal(new Set(voicesOf('robot').map((v) => v.effect)).size, 5);
});

test('each robot effect returns sound of a sensible length and volume', () => {
  const rate = 24_000;
  // A second of a voice-like tone that swells and fades.
  const voice = Float32Array.from({ length: rate }, (_, i) => {
    const t = i / rate;
    return 0.5 * Math.sin(Math.PI * t) * (Math.sin(2 * Math.PI * 140 * t) + 0.5 * Math.sin(2 * Math.PI * 420 * t));
  });
  const before = Float32Array.from(voice);
  for (const [id, effect] of Object.entries(EFFECTS)) {
    const out = effect.apply(voice, rate);
    assert.deepEqual(voice, before, `${id} changed its input`);
    // Generated at `speed`, the result lasts about as long as the plain voice would.
    const seconds = out.length / rate / effect.speed;
    assert.ok(seconds > 0.9 && seconds < 1.1, `${id} lasts ${seconds}s`);
    let peak = 0;
    let energy = 0;
    for (const s of out) {
      assert.ok(Number.isFinite(s), `${id} produced a bad sample`);
      peak = Math.max(peak, Math.abs(s));
      energy += s * s;
    }
    assert.ok(peak > 0.5 && peak <= 1, `${id} peaks at ${peak}`);
    assert.ok(Math.sqrt(energy / out.length) > 0.05, `${id} is nearly silent`);
    // It is not the voice passed straight through.
    assert.ok(out.length !== voice.length || out.some((s, i) => Math.abs(s - voice[i]) > 0.05), `${id} did nothing`);
  }
});

test('a legal trade is explained by the rule each team used', () => {
  // C is over the cap and below the first apron: it may take back more than it sends.
  const l = league(
    team('C', 190, [player('c1', 20)]),
    team('B', 150, [player('b1', 28)]),
  );
  const result = validateTrade(trade(send('C', 'B', 'c1'), send('B', 'C', 'b1')), l);
  const [c, b] = whyItWorks(result, l);
  assert.match(c, /sends \$20\.0M and takes back \$28\.0M, more than it sends/);
  assert.match(c, /what it sends plus \$9\.1M: here, up to \$29\.1M/);
  assert.match(c, /hard-caps them at the first apron[^.]*; they finish \$11\.0M below it/);
  assert.match(b, /finishes at or under the salary cap/);

  // Already hard-capped there: nothing new is imposed, and the reason says so.
  const capped = league(
    team('C', 190, [player('c1', 20)], { hardCap: 'first' }),
    team('B', 150, [player('b1', 28)]),
  );
  const again = whyItWorks(validateTrade(trade(send('C', 'B', 'c1'), send('B', 'C', 'b1')), capped), capped);
  assert.match(again[0], /already hard-capped at the first apron and finish \$11\.0M below it/);

  // A plain swap, and combining salaries above the first apron.
  const big = league(
    team('D', 215, [player('d1', 12), player('d2', 10)]),
    team('E', 190, [player('e1', 20)]),
  );
  const [d, e] = whyItWorks(validateTrade(trade(send('D', 'E', 'd1', 'd2'), send('E', 'D', 'e1')), big), big);
  assert.match(d, /add its outgoing salaries together/);
  assert.match(d, /hard-caps them at the second apron/);
  assert.match(e, /takes back \$22\.0M/);

  // Nothing to explain when the trade isn't legal.
  const bad = league(team('F', 215, [player('f1', 10)]), team('G', 190, [player('g1', 30)]));
  assert.deepEqual(whyItWorks(validateTrade(trade(send('F', 'G', 'f1'), send('G', 'F', 'g1')), bad), bad), []);
});
