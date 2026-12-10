// What an error report carries, and what is taken out of it first: run with `npm test`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeError, scrub } from '../src/errorReport.ts';

test('an error is its kind, what it said, and where', () => {
  const error = new TypeError("Cannot read properties of undefined (reading 'score')");
  error.stack = "TypeError: Cannot read properties of undefined (reading 'score')\n    at finishRound (blitz.js:88:23)\n    at onVerdict (blitz.js:61:7)";
  assert.deepEqual(describeError(error), {
    type: 'TypeError',
    message: "Cannot read properties of undefined (reading 'score')",
    stack: 'at finishRound (blitz.js:88:23)\nat onVerdict (blitz.js:61:7)',
  });
});

test('what an error quotes is not sent', () => {
  assert.equal(scrub(`Unexpected token 'h', "hello my name is"... is not valid JSON`), `Unexpected token 'h', "…"... is not valid JSON`);
  assert.equal(scrub("No player called 'Le Bron James'"), "No player called '…'");
  assert.equal(scrub('Bad value `trade me now`'), 'Bad value "…"');
  // The first line of a stack trace repeats the message, so it is left out too.
  const error = new SyntaxError('Unexpected "secret words"');
  error.stack = 'SyntaxError: Unexpected "secret words"\n    at parse (native)';
  assert.deepEqual(describeError(error), { type: 'SyntaxError', message: 'Unexpected "…"', stack: 'at parse (native)' });
});

test('an address loses what follows its question mark', () => {
  assert.equal(scrub('Request to https://api.capcourt.app/trade?name=someone&x=1 failed'), 'Request to https://api.capcourt.app/trade failed');
  const error = new Error('x');
  error.stack = 'Error: x\nplay@http://localhost:8081/index.bundle?platform=android&dev=true:120:14';
  assert.equal(describeError(error).stack, 'play@http://localhost:8081/index.bundle:120:14');
});

test('things thrown that are not errors, and messages too long to tell apart', () => {
  assert.deepEqual(describeError('it broke'), { type: '', message: 'it broke', stack: undefined });
  assert.deepEqual(describeError(undefined), { type: '', message: '', stack: undefined });
  assert.deepEqual(describeError({ message: 42 }), { type: '', message: '', stack: undefined });
  assert.equal(describeError(new Error('a'.repeat(1000))).message.length, 300);
});
