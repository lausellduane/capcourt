import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyTrades, readTrades } from '../scripts/league-trades.ts';
import type { MovableTeam } from '../scripts/league-trades.ts';

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const M = 1_000_000;

const teams = (): MovableTeam[] => [
  {
    id: 'NOP',
    teamSalary: 100 * M,
    rosterCount: 15,
    listedContracts: 15,
    roster: [
      { id: 'big-star', name: 'Big Star', salary: 40 * M },
      { id: 'trey-murphy', name: 'Trey Murphy', salary: 27 * M, tradeBonus: 2 * M },
      { id: 'two-way-guy', name: 'Two Way Guy', salary: 0, twoWay: true },
    ],
  },
  {
    id: 'BKN',
    teamSalary: 90 * M,
    rosterCount: 14,
    listedContracts: 14,
    roster: [
      { id: 'net-one', name: 'Net One', salary: 30 * M },
      { id: 'net-two', name: 'Net Two', salary: 5 * M },
    ],
  },
];

const TRADE = `
# a comment
2026-12-10
Trey Murphy: NOP > BKN
  Net One: BKN>NOP
`;

test('the trades file is read, and a slip in it is an error', () => {
  assert.deepEqual(readTrades(TRADE), [
    {
      date: '2026-12-10',
      players: [
        { name: 'Trey Murphy', from: 'NOP', to: 'BKN' },
        { name: 'Net One', from: 'BKN', to: 'NOP' },
      ],
    },
  ]);
  assert.deepEqual(readTrades('# nothing yet\n\n'), []);
  assert.throws(() => readTrades('Trey Murphy: NOP > BKN'), /can't read/);
  assert.throws(() => readTrades('2026-12-10\nTrey Murphy to Brooklyn'), /can't read/);
  assert.throws(() => readTrades('2026-12-10\nTrey Murphy: NOP > NOP'), /his own team/);
  assert.throws(() => readTrades('2026-12-10\n2026-12-11\nA: NOP > BKN'), /no players under it/);
  assert.throws(() => readTrades('2026-13-45\nA: NOP > BKN'), /not a real date/);
});

test('a trade the pages have not caught up with moves the players and the money', () => {
  const league = teams();
  const notes = applyTrades(league, readTrades(TRADE), slug, '2026-12-12');
  const [nop, bkn] = league;
  assert.deepEqual(nop.roster.map((p) => p.id), ['big-star', 'net-one', 'two-way-guy']);
  assert.deepEqual(bkn.roster.map((p) => p.id), ['trey-murphy', 'net-two']);
  assert.equal(nop.teamSalary, (100 - 27 + 30) * M);
  assert.equal(bkn.teamSalary, (90 + 27 - 30) * M);
  assert.equal(nop.salaryMoved, 3 * M);
  assert.equal(bkn.salaryMoved, -3 * M);
  assert.equal(nop.rosterCount, 15);
  assert.equal(bkn.rosterCount, 14);
  const murphy = bkn.roster[0];
  assert.equal(murphy.tradeBonus, undefined, 'the bonus was paid in the trade');
  assert.equal(murphy.aggregatableOn, '2027-02-10');
  assert.deepEqual(notes, [
    'recent trade: Trey Murphy moved NOP to BKN (2026-12-10)',
    'recent trade: Net One moved BKN to NOP (2026-12-10)',
  ]);
});

test('once the pages show the trade nothing is changed, and the entry is called ready to delete', () => {
  const league = teams();
  applyTrades(league, readTrades(TRADE), slug, '2026-12-12');
  const before = JSON.stringify(league);
  const notes = applyTrades(league, readTrades(TRADE), slug, '2026-12-12');
  assert.equal(JSON.stringify(league), before);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /the pages now show the trade of 2026-12-10 \(Trey Murphy, Net One\): delete it/);
});

test('a page that has caught up for one player and not the other', () => {
  const league = teams();
  // Brooklyn's page already lists Murphy; New Orleans's still does too.
  league[1].roster.push({ id: 'trey-murphy', name: 'Trey Murphy', salary: 27 * M });
  league[1].teamSalary += 27 * M;
  league[1].listedContracts++;
  league[1].rosterCount++;
  const notes = applyTrades(league, readTrades('2026-12-10\nTrey Murphy: NOP > BKN'), slug, '2026-12-12');
  assert.equal(league[0].roster.some((p) => p.id === 'trey-murphy'), false);
  assert.equal(league[1].roster.filter((p) => p.id === 'trey-murphy').length, 1);
  assert.equal(league[0].teamSalary, 73 * M);
  assert.equal(league[1].teamSalary, 117 * M);
  assert.match(notes[0], /taken off NOP/);
});

test('a name or team that fits nothing is reported and changes nothing', () => {
  const league = teams();
  const before = JSON.stringify(league);
  const notes = applyTrades(league, readTrades('2026-12-10\nNobody Real: NOP > BKN\nBig Star: NOP > XYZ\nBig Star: BKN > NOP'), slug, '2026-12-12');
  assert.equal(JSON.stringify(league), before);
  assert.equal(notes.length, 2);
  assert.match(notes[0], /Nobody Real .* is on no roster/);
  assert.match(notes[1], /names a team that isn't one/);
});

test('a date the published list already gave him is kept', () => {
  const league = teams();
  league[0].roster[1].aggregatableOn = '2027-02-10';
  applyTrades(league, readTrades('2026-12-11\nTrey Murphy: NOP > BKN'), slug, '2026-12-12');
  assert.equal(league[1].roster.find((p) => p.id === 'trey-murphy')?.aggregatableOn, '2027-02-10');
});

test('a date written on the line is used as it is, and "now" means no wait', () => {
  const read = readTrades('2026-12-11\nTrey Murphy: NOP > BKN, combine 2027-02-10\nNet One: BKN > NOP, combine now');
  assert.deepEqual(read[0].players.map((p) => p.combine), ['2027-02-10', 'now']);
  const league = teams();
  league[1].roster[0].aggregatableOn = '2027-01-20';
  applyTrades(league, read, slug, '2026-12-12');
  assert.equal(league[1].roster.find((p) => p.id === 'trey-murphy')?.aggregatableOn, '2027-02-10');
  assert.equal(league[0].roster.find((p) => p.id === 'net-one')?.aggregatableOn, undefined);
  assert.throws(() => readTrades('2026-12-11\nTrey Murphy: NOP > BKN, combine soon'), /can't read/);
});

test('the wait to combine his salary is not set once it has passed', () => {
  const league = teams();
  applyTrades(league, readTrades('2026-09-01\nTrey Murphy: NOP > BKN'), slug, '2026-12-12');
  assert.ok(league[1].roster.some((p) => p.id === 'trey-murphy'));
  assert.equal(league[1].roster.find((p) => p.id === 'trey-murphy')?.aggregatableOn, undefined);
});
