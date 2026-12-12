import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateTrade } from '../src/engine/validate.ts';
import { currentLeague } from './fixtures/league-2026-12-02.ts';
import { draftAll, draftsFor, draftsPage, picksIn, playersOnly, postFor, readRumors, receivedBy, replyFor, tradeWithPicks } from '../src/rumors.ts';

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
    // Every way kept to choose between is legal too, and the first is the one the post describes.
    assert.ok(draft.options && draft.options.length >= 1 && draft.options.length <= 8);
    assert.equal(draft.options[0].post, draft.post);
    assert.deepEqual(draft.options[0].proposal, draft.proposal);
    assert.equal(new Set(draft.options.map((o) => JSON.stringify(o.proposal.transfers))).size, draft.options.length, 'no way twice');
    for (const way of draft.options) {
      const checked = validateTrade(way.proposal, currentLeague);
      assert.deepEqual(checked.issues.filter((i) => i.severity === 'violation' && i.code !== 'EMPTY_SIDE'), [], `${draft.key} option`);
      assert.ok(way.post.length <= 280);
    }
  }
});

test('draft picks can be added to a trade, and the engine has the last word', () => {
  const [draft] = draftsFor({ player: 'Jarred Vanderbilt', from: 'Lakers', suitors: ['Jazz'], reporter: 'R' }, currentLeague, TODAY).drafts;
  assert.ok(draft, 'there is a trade to add to');
  const about = { id: 'jarred-vanderbilt', name: draft.player };
  const own = (team: string, round: 1 | 2) => {
    const pick = (currentLeague.teams[team].picks ?? []).find((p) => p.round === round && p.originalTeam === team && !p.conditional && !p.frozen);
    assert.ok(pick, `${team} has a round ${round} pick of its own`);
    return { from: team, year: pick.year, round: pick.round, originalTeam: pick.originalTeam };
  };

  const second = own('UTA', 2);
  const made = tradeWithPicks(draft.proposal, [second], draft.from, draft.to, currentLeague, TODAY);
  assert.ok('proposal' in made, 'a second-round pick can go along');
  assert.deepEqual(picksIn(made.proposal), [second]);
  assert.deepEqual(playersOnly(made.proposal).transfers, playersOnly(draft.proposal).transfers);
  // The pick goes to the other team, and the post and the card both say so.
  const got = receivedBy('LAL', made.proposal, currentLeague);
  assert.equal(got[got.length - 1].label, `${second.year} second-round pick`);
  const post = postFor('R', about, draft.from, draft.to, made.proposal, currentLeague);
  assert.match(post, new RegExp(`LAL get .+ and a ${second.year} second`));
  assert.ok(post.length <= 280);
  // The player the rumor is about leads his new team's side.
  assert.equal(receivedBy('UTA', made.proposal, currentLeague, about.id)[0].label, 'Jarred Vanderbilt');

  // Adding again from the result replaces the picks, it does not pile them up.
  const again = tradeWithPicks(made.proposal, [], draft.from, draft.to, currentLeague, TODAY);
  assert.ok('proposal' in again);
  assert.deepEqual(picksIn(again.proposal), []);

  // A pick from a team outside the trade, and one the team does not have.
  assert.ok('problems' in tradeWithPicks(draft.proposal, [own('BOS', 2)], draft.from, draft.to, currentLeague, TODAY));
  const madeUp = tradeWithPicks(draft.proposal, [{ from: 'UTA', year: 2031, round: 1, originalTeam: 'XYZ' }], draft.from, draft.to, currentLeague, TODAY);
  assert.ok('problems' in madeUp && madeUp.problems.length > 0);
});

test('a reply gives another way without saying the rumor again', () => {
  const [draft] = draftsFor({ player: 'Jarred Vanderbilt', from: 'Lakers', suitors: ['Jazz'], reporter: 'R' }, currentLeague, TODAY).drafts;
  assert.ok(draft?.options && draft.options.length > 1, 'there is more than one way');
  const reply = replyFor({ id: 'jarred-vanderbilt', name: draft.player }, draft.from, draft.to, draft.options[1].proposal, currentLeague);
  assert.match(reply, /^Another way it works under the CBA:\nUTA get Jarred Vanderbilt/);
  assert.match(reply, /\nLAL get .+\n\nChecked with Cap Court$/);
  assert.doesNotMatch(reply, /rumor/i);
  assert.ok(reply.length <= 280);
  assert.notEqual(reply, replyFor({ id: 'jarred-vanderbilt', name: draft.player }, draft.from, draft.to, draft.options[0].proposal, currentLeague));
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
