// What an install made before the app was renamed keeps: run with `npm test`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { migrateKeys } from '../src/storageKeys.ts';

/** A device's storage, in memory. `failOn` makes writing one key fail, as a full disk would. */
function device(contents, failOn) {
  const kept = new Map(Object.entries(contents));
  return {
    kept,
    getAllKeys: async () => [...kept.keys()],
    getItem: async (key) => kept.get(key) ?? null,
    setItem: async (key, value) => {
      if (key === failOn) throw new Error('no room');
      kept.set(key, value);
    },
    removeItem: async (key) => void kept.delete(key),
  };
}

test('what was stored under the old name moves to the new one', async () => {
  const store = device({
    'trademic.saved-trades.v1': '[{"id":"a"}]',
    'trademic.settings.v1': '{"muted":true}',
    'trademic.daily.v1': '{"streak":4}',
    'trademic.analytics.v1': '{"id":"device-1"}',
    'trademic.rules.seen.guess': '1',
    'something.else': 'untouched',
  });
  assert.equal(await migrateKeys(store), 5);
  assert.deepEqual(Object.fromEntries(store.kept), {
    'capcourt.saved-trades.v1': '[{"id":"a"}]',
    'capcourt.settings.v1': '{"muted":true}',
    'capcourt.daily.v1': '{"streak":4}',
    'capcourt.analytics.v1': '{"id":"device-1"}',
    'capcourt.rules.seen.guess': '1',
    'something.else': 'untouched',
  });

  // A second start finds nothing left to move and changes nothing.
  assert.equal(await migrateKeys(store), 0);
  assert.equal(store.kept.get('capcourt.settings.v1'), '{"muted":true}');
});

test('a value already under the new name is kept, and the old one is cleared away', async () => {
  const store = device({ 'trademic.settings.v1': '{"muted":true}', 'capcourt.settings.v1': '{"muted":false}' });
  assert.equal(await migrateKeys(store), 0);
  assert.deepEqual(Object.fromEntries(store.kept), { 'capcourt.settings.v1': '{"muted":false}' });
});

test('a value that could not be written stays under its old name for the next start', async () => {
  const store = device({ 'trademic.saved-trades.v1': '[1]', 'trademic.stats.v1': '{"best":3}' }, 'capcourt.saved-trades.v1');
  assert.equal(await migrateKeys(store), 1);
  assert.deepEqual(Object.fromEntries(store.kept), { 'trademic.saved-trades.v1': '[1]', 'capcourt.stats.v1': '{"best":3}' });
});

test('storage that cannot be listed is left alone', async () => {
  const store = device({ 'trademic.stats.v1': '{}' });
  store.getAllKeys = async () => {
    throw new Error('unavailable');
  };
  assert.equal(await migrateKeys(store), 0);
  assert.equal(store.kept.get('trademic.stats.v1'), '{}');
});
