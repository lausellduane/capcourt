import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byteRange } from '../src/range.ts';

test('no header, or one in another form, means the whole file', () => {
  assert.equal(byteRange(undefined, 100), undefined);
  assert.equal(byteRange('items=0-1', 100), undefined);
  assert.equal(byteRange('bytes=0-1,5-6', 100), undefined);
  assert.equal(byteRange('bytes=-', 100), undefined);
});

test('the first two bytes, as an iPhone asks before playing', () => {
  assert.deepEqual(byteRange('bytes=0-1', 100), { start: 0, end: 1 });
});

test('an open end runs to the end of the file, and a far end stops there', () => {
  assert.deepEqual(byteRange('bytes=10-', 100), { start: 10, end: 99 });
  assert.deepEqual(byteRange('bytes=10-5000', 100), { start: 10, end: 99 });
});

test('a count from the end', () => {
  assert.deepEqual(byteRange('bytes=-30', 100), { start: 70, end: 99 });
  assert.deepEqual(byteRange('bytes=-300', 100), { start: 0, end: 99 });
});

test('bytes the file does not have', () => {
  assert.equal(byteRange('bytes=100-', 100), 'none');
  assert.equal(byteRange('bytes=50-40', 100), 'none');
  assert.equal(byteRange('bytes=-0', 100), 'none');
});
