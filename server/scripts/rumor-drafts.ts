/**
 * Turns a scan of trade rumors into drafts of posts.
 *
 *   npm run rumors -- answer.txt     the scan's answer, saved to a file
 *   pbpaste | npm run rumors         or piped in (on a Mac, straight from the clipboard)
 *   npm run rumors -- answer.txt --all   also redo trades drafted in the last week
 *
 * The answer is what the prompt in rumor-prompt.md asks for: a JSON list.
 * The drafts go into the queue that `npm run rumors:review` shows, and are also
 * written as a page to read, in the data folder's `rumors`. Nothing is posted anywhere.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { currentLeague } from '../src/data/current-2026-27.ts';
import { openQueue } from '../src/rumorQueue.ts';
import { draftAll, draftsPage, readRumors } from '../src/rumors.ts';

const args = process.argv.slice(2);
const redo = args.includes('--all');
const file = args.find((arg) => !arg.startsWith('--'));
if (!file && process.stdin.isTTY) {
  console.error('Give the file holding the scan\'s answer, or pipe the answer in. See scripts/rumor-drafts.ts.');
  process.exit(1);
}

const folder = join(
  process.env.CAPCOURT_DATA_DIR ?? fileURLToPath(new URL('../data', import.meta.url)),
  'rumors',
);
const queue = openQueue(folder);
const now = new Date();
const today = now.toISOString().slice(0, 10);

let rumors;
try {
  rumors = readRumors(readFileSync(file ?? 0, 'utf8'));
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}

const all = draftAll(rumors, currentLeague, today);
const { added: drafts, repeats } = queue.add(all.drafts, now, redo);

// To the second, so two runs in one minute don't write over each other.
const stamp = now.toISOString().slice(0, 19).replace(/:/g, '');
const page = join(folder, `drafts-${stamp}.md`);
writeFileSync(page, draftsPage(drafts, all.skipped, `${today} ${now.toISOString().slice(11, 16)} UTC`));

console.log(
  `${rumors.length} rumor${rumors.length === 1 ? '' : 's'} read: ${drafts.length} drafted, ${all.skipped.length} left out${
    repeats > 0 ? `, ${repeats} already drafted this week` : ''
  }.`,
);
console.log(page);
console.log('To read them over in a browser: npm run rumors:review');
