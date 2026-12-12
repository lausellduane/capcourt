import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openQueue, postId, wayKey } from '../src/rumorQueue.ts';
import type { RumorDraft } from '../src/rumors.ts';

const draft = (key: string, post = `post for ${key}`): RumorDraft => ({
  key,
  player: 'Some Player',
  from: 'AAA',
  to: key.split('>')[1],
  post,
  proposal: { transfers: [] },
  alsoWorks: [],
  ways: 1,
});
const folder = () => mkdtempSync(join(tmpdir(), 'capcourt-queue-'));

test('drafts are kept between openings, newest first', () => {
  const dir = folder();
  const first = openQueue(dir);
  first.add([draft('a>BBB')], new Date('2026-12-10T10:00:00Z'));
  first.add([draft('c>DDD')], new Date('2026-12-11T10:00:00Z'));
  const again = openQueue(dir);
  assert.deepEqual(again.all().map((d) => d.key), ['c>DDD', 'a>BBB']);
  assert.equal(again.all()[0].status, 'new');
});

test('a trade drafted in the last week is a repeat, unless asked for again', () => {
  const queue = openQueue(folder());
  queue.add([draft('a>BBB')], new Date('2026-12-10T10:00:00Z'));
  const soon = queue.add([draft('a>BBB'), draft('a>CCC')], new Date('2026-12-12T10:00:00Z'));
  assert.deepEqual([soon.added.map((d) => d.key), soon.repeats], [['a>CCC'], 1]);
  const later = queue.add([draft('a>BBB')], new Date('2026-12-18T10:00:00Z'));
  assert.equal(later.added.length, 1);
  const forced = queue.add([draft('a>BBB')], new Date('2026-12-19T10:00:00Z'), true);
  assert.equal(forced.added.length, 1);
  assert.equal(queue.all().length, 4);
});

test('wording and standing can be changed, and the first wording is kept', () => {
  const dir = folder();
  const queue = openQueue(dir);
  const [made] = queue.add([draft('a>BBB', 'as written')], new Date('2026-12-10T10:00:00Z')).added;
  queue.update(made.id, { post: 'as edited' });
  queue.update(made.id, { status: 'used' });
  const kept = openQueue(dir).all()[0];
  assert.deepEqual([kept.post, kept.written, kept.status], ['as edited', 'as written', 'used']);
  assert.equal(queue.update('nothing', { status: 'used' }), undefined);
});

test('a trade worked out again takes the old one\'s place', () => {
  const queue = openQueue(folder());
  const [made] = queue.add([draft('a>BBB', 'old')], new Date('2026-12-10T10:00:00Z')).added;
  queue.update(made.id, { post: 'old, edited' });
  const fresh = queue.replace(made.id, draft('a>BBB', 'new'));
  assert.deepEqual([fresh?.id, fresh?.made, fresh?.post, fresh?.written], [made.id, made.made, 'new', 'new']);
  assert.equal(queue.all().length, 1);
});

test('the trade a draft describes can be changed, with its wording', () => {
  const dir = folder();
  const queue = openQueue(dir);
  const [made] = queue.add([draft('a>BBB', 'first way')], new Date('2026-12-10T10:00:00Z')).added;
  queue.update(made.id, { post: 'first way, edited' });
  const changed = queue.setTrade(made.id, { transfers: [], date: '2026-01-02' }, 'second way');
  assert.deepEqual([changed?.post, changed?.written, changed?.proposal.date], ['second way', 'second way', '2026-01-02']);
  assert.equal(openQueue(dir).all()[0].post, 'second way');
  assert.equal(queue.setTrade('nothing', { transfers: [] }, 'x'), undefined);
});

test('a draft made before ways were kept can be given them without changing its wording', () => {
  const queue = openQueue(folder());
  const [made] = queue.add([draft('a>BBB', 'my wording')], new Date('2026-12-10T10:00:00Z')).added;
  const way = { back: ['A'], along: [], post: 'a way', proposal: { transfers: [] } };
  const given = queue.setOptions(made.id, [way, way], 5);
  assert.deepEqual([given?.post, given?.options?.length, given?.ways], ['my wording', 2, 5]);
  assert.equal(queue.setOptions('nothing', [way], 1), undefined);
});

test('where a post went up and which ways were replied with are kept', () => {
  const dir = folder();
  const queue = openQueue(dir);
  const [made] = queue.add([draft('a>BBB')], new Date('2026-12-10T10:00:00Z')).added;
  queue.update(made.id, { status: 'used', postedAt: 'https://x.com/capcourt/status/123456789' });
  queue.setReplied(made.id, 'x>BBB,y>AAA', true);
  queue.setReplied(made.id, 'x>BBB,y>AAA', true);
  queue.setReplied(made.id, 'z>BBB', true);
  let kept = openQueue(dir).all()[0];
  assert.deepEqual([kept.postedAt, kept.replied], ['https://x.com/capcourt/status/123456789', ['x>BBB,y>AAA', 'z>BBB']]);
  queue.setReplied(made.id, 'z>BBB', false);
  queue.update(made.id, { postedAt: '' });
  kept = openQueue(dir).all()[0];
  assert.deepEqual([kept.postedAt, kept.replied], [undefined, ['x>BBB,y>AAA']]);
});

test('a post\'s number is read from its address, and nothing else is taken for one', () => {
  assert.equal(postId('https://x.com/capcourt/status/1234567890123456789'), '1234567890123456789');
  assert.equal(postId(' https://twitter.com/Some_Name/status/123456?s=20 '), '123456');
  assert.equal(postId('https://mobile.x.com/a/status/123456/photo/1'), '123456');
  for (const not of ['', 'x.com/a/status/123456', 'http://x.com/a/status/123456', 'https://x.com/a', 'https://evil.example/x.com/a/status/123456', 'https://x.com.evil.example/a/status/123456', 'https://x.com/a/status/12abc', 'javascript:alert(1)']) {
    assert.equal(postId(not), undefined, not);
  }
});

test('a way is named by who goes where, however it is ordered, and picks do not change it', () => {
  const move = (playerId: string, from: string, to: string) => ({ from, to, asset: { kind: 'player' as const, playerId } });
  const pick = { from: 'AAA', to: 'BBB', asset: { kind: 'pick' as const, year: 2029, round: 1 as const, originalTeam: 'AAA' } };
  assert.equal(wayKey({ transfers: [move('x', 'AAA', 'BBB'), move('y', 'BBB', 'AAA'), pick] }), wayKey({ transfers: [move('y', 'BBB', 'AAA'), move('x', 'AAA', 'BBB')] }));
  assert.notEqual(wayKey({ transfers: [move('x', 'AAA', 'BBB')] }), wayKey({ transfers: [move('z', 'AAA', 'BBB')] }));
});

test('drafts written before there was a queue are taken in once', () => {
  const dir = folder();
  writeFileSync(join(dir, 'drafts-2026-12-12T040153.json'), JSON.stringify({ made: '2026-12-12T04:01:53.000Z', drafts: [draft('a>BBB'), draft('c>DDD')] }));
  writeFileSync(join(dir, 'drafts-broken.json'), '{ not json');
  const queue = openQueue(dir);
  assert.deepEqual(queue.all().map((d) => d.key).sort(), ['a>BBB', 'c>DDD']);
  // Counted as drafted then, so the same rumor a day later is a repeat.
  assert.equal(queue.add([draft('a>BBB')], new Date('2026-12-13T10:00:00Z')).repeats, 1);
  // Once the queue has been saved, the old files are not read again.
  queue.add([draft('e>FFF')], new Date('2026-12-13T10:00:00Z'));
  assert.equal(openQueue(dir).all().length, 3);
  assert.equal(JSON.parse(readFileSync(join(dir, 'queue.json'), 'utf8')).drafts.length, 3);
});
