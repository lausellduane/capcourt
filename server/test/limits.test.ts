import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dailyAllowance, numberFrom } from '../src/limits.ts';

const DAY = 86_400_000;

test('an allowance runs out, and comes back the next day', () => {
  let now = 10 * DAY + 1000;
  const allowance = dailyAllowance(2, () => now);
  assert.equal(allowance.left(), true);
  allowance.take();
  allowance.take();
  assert.equal(allowance.left(), false);
  assert.equal(allowance.used(), 2);
  // Later the same day: still none.
  now += DAY / 2;
  assert.equal(allowance.left(), false);
  // The next day it starts again.
  now += DAY / 2;
  assert.equal(allowance.left(), true);
  assert.equal(allowance.used(), 0);
});

test('an allowance of 0 never runs out', () => {
  const allowance = dailyAllowance(0);
  for (let i = 0; i < 1000; i++) allowance.take();
  assert.equal(allowance.left(), true);
});

test('a number from the environment falls back when it is missing or not a whole number', () => {
  assert.equal(numberFrom(undefined, 300), 300);
  assert.equal(numberFrom('', 300), 300);
  assert.equal(numberFrom('lots', 300), 300);
  assert.equal(numberFrom('-5', 300), 300);
  assert.equal(numberFrom('2.5', 300), 300);
  assert.equal(numberFrom('50', 300), 50);
  assert.equal(numberFrom('0', 300), 0);
});
