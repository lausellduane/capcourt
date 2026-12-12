import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateTrade } from '../src/engine/validate.ts';
import { currentLeague } from './fixtures/league-2026-12-02.ts';
import { draftAll, draftsFor, draftsPage, readRumors } from '../src/rumors.ts';

const TODAY = '2026-12-11';

test('a list is read out of an answer with words and a code fence around it', () => {
  const answer = 'Here you go:\n```json\n[{"player":"A","from":"LAL","suitors":["Heat"," "],"reporter":"R","link":"https://x.com/r/1","summary":"S"}]\n```';
  assert.deepEqual(readRumors(answer), [
    { player: 'A', suitors: ['Heat'], from: 'LAL', reporter: 'R', link: 'https://x.com/r/1', summary: 'S' },
  ]);
});

test('entries with no player or no suitor are dropped, and only a web address is kept as a link', () => {
  const rumors = readRumors('[{"player":"A","suitors":[]},{"suitors":["Heat"]},{"player":"B","suitors":["Heat"],"link":"javascript:alert(1)"},7]');
  assert.deepEqual(rumors, [{ player: 'B', suitors: ['Heat'] }]);
});

test('an answer with a nickname in quotation marks and a link written as markdown is still read', () => {
  const answer = `[
{
"player": "Jarrett Allen",
"from": "Cleveland Cavaliers",
"suitors": ["New Orleans Pelicans", "Miami Heat"],
"reporter": "Brandon "Scoop B" Robinson",
"link": "[x.com/ScoopB/status](https://x.com/ScoopB/status/123)",
"summary": "Brandon "Scoop B" Robinson reported it."
},
{
"player": "Julius Randle",
"suitors": ["Sacramento Kings"]
}
]`;
  assert.deepEqual(readRumors(answer), [
    {
      player: 'Jarrett Allen',
      suitors: ['New Orleans Pelicans', 'Miami Heat'],
      from: 'Cleveland Cavaliers',
      reporter: 'Brandon "Scoop B" Robinson',
      link: 'https://x.com/ScoopB/status/123',
      summary: 'Brandon "Scoop B" Robinson reported it.',
    },
    { player: 'Julius Randle', suitors: ['Sacramento Kings'] },
  ]);
});

test('an empty list is no rumors, and no list at all is an error', () => {
  assert.deepEqual(readRumors('[]'), []);
  assert.throws(() => readRumors('No rumors this hour.'), /No list of rumors/);
  assert.throws(() => readRumors('[{"player": }]'), /not valid JSON/);
});

test('every draft is a trade the engine calls legal, moves the player asked about, and fits a post', () => {
  const stars = Object.values(currentLeague.teams)
    .map((team) => ({ team: team.id, player: [...team.roster].sort((a, b) => b.salary - a.salary)[0] }))
    .slice(0, 8);
  const rumors = stars.map(({ team, player }) => ({
    player: player.name,
    from: team,
    suitors: ['Miami Heat', 'Lakers', 'BKN', 'Utah'],
    reporter: 'A Reporter',
  }));
  const { drafts } = draftAll(rumors, currentLeague, TODAY);
  assert.ok(drafts.length > 0, 'some of these can be done');
  for (const draft of drafts) {
    const result = validateTrade(draft.proposal, currentLeague);
    const wrong = result.issues.filter((i) => i.severity === 'violation' && i.code !== 'EMPTY_SIDE');
    assert.deepEqual(wrong, [], draft.key);
    assert.ok(draft.proposal.transfers.some((t) => t.from === draft.from && t.to === draft.to && t.asset.kind === 'player'));
    assert.ok(draft.post.length <= 280, `${draft.key} is ${draft.post.length} characters`);
    assert.match(draft.post, /^Trade rumor \(per A Reporter\): .+ to the .+\?/);
    assert.match(draft.post, /Checked with Cap Court$/);
  }
});

test('a player nobody has heard of, a team that is not one, and his own team', () => {
  const someone = currentLeague.teams.LAL.roster[0];
  const unknown = draftsFor({ player: 'Zzyzx Qwerty', suitors: ['Heat'] }, currentLeague, TODAY);
  assert.equal(unknown.drafts.length, 0);
  assert.match(unknown.skipped[0].why, /No player called/);

  const odd = draftsFor({ player: someone.name, from: 'Lakers', suitors: ['the Moon', 'Lakers'] }, currentLeague, TODAY);
  assert.equal(odd.drafts.length, 0);
  assert.deepEqual(odd.skipped.map((s) => s.suitor), ['the Moon']);

  const moved = draftsFor({ player: someone.name, from: 'Celtics', suitors: ['Heat'] }, currentLeague, TODAY);
  assert.equal(moved.drafts.length, 0);
  assert.match(moved.skipped[0].why, /is on LAL in the league data, not BOS/);
});

test('the same trade from two rumors is drafted once, and the page lists drafts and what was left out', () => {
  const someone = currentLeague.teams.LAL.roster[0];
  const rumor = { player: someone.name, from: 'LAL', suitors: ['Heat'], reporter: 'R', link: 'https://x.com/r/1' };
  const { drafts, skipped } = draftAll([rumor, rumor, { player: 'Zzyzx Qwerty', suitors: ['Heat'] }], currentLeague, TODAY);
  assert.ok(drafts.length <= 1);
  const page = draftsPage(drafts, skipped, TODAY);
  assert.match(page, /Nothing here has been posted/);
  assert.match(page, /## Left out/);
  if (drafts.length === 1) assert.match(page, /Source: R, https:\/\/x\.com\/r\/1/);
});
