import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentLeague } from '../src/data/current-2026-27.ts';
import { SEASONS } from '../src/seasons.ts';

// The one test that looks at the league data the server really uses. Every other test runs on a
// copy kept in fixtures, so a real trade can't break them. The daily refresh runs this by name
// and publishes nothing if it fails.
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

  // The scheduled refresh publishes only if this test passes, so it also
  // guards against a source page changing shape and coming back empty.
  const teams = Object.values(currentLeague.teams);
  const players = teams.flatMap((t) => t.roster);
  assert.equal(teams.length, 30);
  assert.ok(teams.every((t) => (t.picks ?? []).length > 0), 'every team has picks');
  assert.ok(players.filter((p) => p.salary > 0).length >= 390, 'salaries were read');
  assert.ok(players.some((p) => p.tradeBonus), 'trade bonuses were read');
  assert.ok(players.some((p) => p.noTradeClause), 'vetoes were read');
  assert.ok(players.some((p) => p.twoWay), 'two-way players were read');
  assert.ok(teams.some((t) => (t.tradeExceptions ?? []).length > 0), 'trade exceptions were read');
});
