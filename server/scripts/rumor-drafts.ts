/**
 * Turns a scan of trade rumors into drafts of posts.
 *
 *   npm run rumors -- answer.txt     the scan's answer, saved to a file
 *   pbpaste | npm run rumors         or piped in (on a Mac, straight from the clipboard)
 *   npm run rumors -- answer.txt --all   also redo trades drafted in the last week
 *
 * The answer is what the prompt in rumor-prompt.md asks for: a JSON list.
 * The drafts are written as a page to read, with the same as data beside it,
 * in the data folder's `rumors`. Nothing is posted anywhere.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { currentLeague } from '../src/data/current-2026-27.ts';
import { draftAll, draftsPage, readRumors } from '../src/rumors.ts';

/** A trade drafted this recently is not drafted again: the same rumor comes round many times. */
const FRESH_DAYS = 7;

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
mkdirSync(folder, { recursive: true });
const seenFile = join(folder, 'seen.json');
let seen: Record<string, string> = {};
try {
  seen = JSON.parse(readFileSync(seenFile, 'utf8')) as Record<string, string>;
} catch {
  // The first run: nothing drafted yet.
}

const now = new Date();
const today = now.toISOString().slice(0, 10);
const daysSince = (date: string) => (Date.parse(today) - Date.parse(date)) / 86_400_000;

let rumors;
try {
  rumors = readRumors(readFileSync(file ?? 0, 'utf8'));
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}

const all = draftAll(rumors, currentLeague, today);
const drafts = redo ? all.drafts : all.drafts.filter((draft) => !(seen[draft.key] && daysSince(seen[draft.key]) < FRESH_DAYS));
const repeats = all.drafts.length - drafts.length;

// To the second, so two runs in one minute don't write over each other.
const stamp = now.toISOString().slice(0, 19).replace(/:/g, '');
const page = join(folder, `drafts-${stamp}.md`);
writeFileSync(page, draftsPage(drafts, all.skipped, `${today} ${now.toISOString().slice(11, 16)} UTC`));
writeFileSync(join(folder, `drafts-${stamp}.json`), `${JSON.stringify({ made: now.toISOString(), drafts, skipped: all.skipped }, null, 2)}\n`);
for (const draft of drafts) seen[draft.key] = today;
writeFileSync(seenFile, `${JSON.stringify(seen, null, 2)}\n`);

console.log(
  `${rumors.length} rumor${rumors.length === 1 ? '' : 's'} read: ${drafts.length} drafted, ${all.skipped.length} left out${
    repeats > 0 ? `, ${repeats} already drafted this week` : ''
  }.`,
);
console.log(page);
