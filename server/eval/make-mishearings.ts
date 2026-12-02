/**
 * Builds the table of how players' names get misheard.
 *
 * A phone's speech recognition turns names it doesn't know into words it
 * does: "Rudy Gobert" comes out as "Rudy go bear". For every player in the
 * league, Claude lists the ways that happens. Each one is then checked, and
 * kept only if it can mean that player and nobody else. What survives is
 * written to src/data/mishearings-2026-27.ts, which the free parser reads.
 *
 *   npm run eval:mishearings -- --model claude-sonnet-5-5 --max-usd 5
 *   npm run eval:mishearings -- --build-only        # rebuild the table from what was already asked
 *
 * What Claude answered is kept in eval/results/, so asking again costs
 * nothing for players already done. It spends API credit: it stops at --max-usd.
 */
import { writeFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { currentLeague } from '../src/data/current-2026-27.ts';
import { editDistance, soundCode } from '../src/parse/players.ts';
import { isOrdinaryWord } from '../src/parse/rules.ts';
import { normalize, resolveTeam } from '../src/parse/teams.ts';
import { HERE, RESULTS, appendLine, args, costOf, inParallel, readLines } from './lib.ts';
import type { Usage } from './lib.ts';

const options = args();
const MODEL = options.model ?? 'claude-sonnet-5-5';
const MAX_USD = Number(options['max-usd'] ?? 5);
const WIDTH = Number(options.parallel ?? 4);
const PER_CALL = 8;
const OUT = `${HERE}/../src/data/mishearings-2026-27.ts`;

interface Heard {
  id: string;
  model: string;
  variants: { text: string; ordinary: boolean }[];
}

const Answer = z.object({
  players: z.array(
    z.object({
      id: z.string(),
      variants: z.array(
        z.object({
          text: z.string().describe('The name as speech recognition wrote it, lowercase, words only.'),
          ordinary: z
            .boolean()
            .describe('True if it is made only of everyday English words that could turn up in a sentence without meaning this player.'),
        }),
      ),
    }),
  ),
});

const INSTRUCTIONS = `You help an app that listens to basketball fans say NBA trades aloud. A phone's speech recognition (Google's on Android, Apple's on iPhone) does not know most players' names, so it writes down the nearest words it does know. Your job is to predict what it writes.

For each player you are given, list about 14 ways speech recognition would plausibly transcribe his name when a fan says it:
- about 9 for his full name, and about 5 for his last name said alone (fans often say only the last name);
- real mis-transcriptions: the name split into ordinary words ("rudy go bear"), swapped for a more common name that sounds the same ("jaylen" for "jalen", "reid" for "reed"), a familiar word standing in for a foreign one, a dropped or added syllable;
- how the name actually sounds when said by an American fan, not how it is spelled. If you know the usual pronunciation, use it;
- include the suffix only as fans say it ("junior"), and only in a few.

Do not include the name spelled correctly, and do not include anything a recognizer would never produce. Lowercase, letters and spaces only.

For each variant say whether it is "ordinary": made only of everyday English words that could appear in a sentence about a trade without meaning this player (for example "book her" or "green"). A variant with any name-like or unusual word in it is not ordinary.

Return every player you were given, with the id exactly as given.`;

const everyone = Object.values(currentLeague.teams).flatMap((team) =>
  team.roster.map((player) => ({
    id: player.id,
    name: player.name,
    team: team.name,
    words: normalize(player.name)
      .split(' ')
      .filter((w) => !['jr', 'sr', 'ii', 'iii', 'iv'].includes(w)),
  })),
);

// ---- Ask ----

const raw = `${RESULTS}/mishearings.jsonl`;
if (!options['build-only']) {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    console.error('No API key found. Run it through npm so server/.env.local is read: npm run eval:mishearings');
    process.exit(1);
  }
  const asked = new Set(readLines<Heard>(raw).filter((h) => h.model === MODEL).map((h) => h.id));
  const todo = everyone.filter((p) => !asked.has(p.id));
  const groups: (typeof everyone)[] = [];
  for (let i = 0; i < todo.length; i += PER_CALL) groups.push(todo.slice(i, i + PER_CALL));
  console.log(`${everyone.length} players, ${asked.size} already asked of ${MODEL}, ${todo.length} to ask in ${groups.length} requests.`);

  const client = new Anthropic();
  let spent = 0;
  let failed = 0;
  await inParallel(
    groups,
    WIDTH,
    async (group) => {
      try {
        const response = await client.beta.messages.parse({
          model: MODEL,
          max_tokens: 8000,
          output_config: { effort: 'low', format: betaZodOutputFormat(Answer) },
          system: [{ type: 'text', text: INSTRUCTIONS, cache_control: { type: 'ephemeral' } }],
          messages: [
            { role: 'user', content: `The players:\n${group.map((p) => `- id: ${p.id} | name: ${p.name} | team: ${p.team}`).join('\n')}` },
          ],
        });
        const usage: Usage = {
          input: response.usage.input_tokens,
          output: response.usage.output_tokens,
          cacheRead: response.usage.cache_read_input_tokens ?? 0,
          cacheWrite: response.usage.cache_creation_input_tokens ?? 0,
        };
        spent += costOf(MODEL, usage);
        const ids = new Set(group.map((p) => p.id));
        for (const player of response.parsed_output?.players ?? []) {
          if (!ids.has(player.id)) continue;
          const line: Heard = { id: player.id, model: MODEL, variants: player.variants };
          appendLine(raw, line);
        }
      } catch (e) {
        failed++;
        console.error(`A request failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
    () => spent >= MAX_USD,
  );
  console.log(`Asked. Spent about $${spent.toFixed(3)}${failed ? `, ${failed} requests failed` : ''}.`);
  if (spent >= MAX_USD) console.log(`Stopped at the --max-usd limit of $${MAX_USD}. Run it again to carry on.`);
}

// ---- Check, and keep what can only mean one player ----

const soundsLike = (a: string, b: string) =>
  a === b ||
  editDistance(a, b) <= Math.max(1, Math.floor(Math.max(a.length, b.length) / 4)) ||
  (soundCode(a).length >= 3 && soundCode(a) === soundCode(b));
/** Whether `said` are words of `name`, in order. */
const within = (said: string[], name: string[]) => {
  let at = 0;
  for (const word of said) {
    while (at < name.length && word !== name[at]) at++;
    if (at++ >= name.length) return false;
  }
  return true;
};

const SUFFIXES = ['jr', 'junior', 'sr', 'senior', 'ii', 'iii', 'iv', 'second', 'third'];
const dropped: Record<string, number> = {};
const drop = (why: string) => {
  dropped[why] = (dropped[why] ?? 0) + 1;
  return false;
};

const byId = new Map(everyone.map((p) => [p.id, p]));
const claims = new Map<string, Set<string>>();
for (const heard of readLines<Heard>(raw)) {
  const player = byId.get(heard.id);
  if (!player) continue;
  for (const variant of heard.variants) {
    const text = normalize(variant.text);
    // "Junior" and the like say nothing about who it is: "porter jr" is just "porter".
    const said = text.split(' ').filter((word) => word && !SUFFIXES.includes(word));
    const keep = (() => {
      if (said.length === 0 || said.length > 5) return drop('empty or too long');
      // His name spelled right needs no entry.
      if (within(said, player.words)) return drop('already his name');
      // Words that are some other player's name belong to that player.
      if (everyone.some((other) => other.id !== player.id && within(said, other.words))) return drop("another player's name");
      if (said.some((word) => resolveTeam(word)) || resolveTeam(text)) return drop('has a team in it');
      // A real name with a filler word beside it ("barnes and") would be found inside ordinary sentences
      // about anyone of that name: "Scottie Barnes and Allen Graves".
      const solid = said.filter((word) => !isOrdinaryWord(word));
      if (solid.length < said.length && everyone.some((other) => within(solid, other.words))) return drop('a real name plus filler');
      // Made only of everyday words: it would be taken for him in sentences that never meant him.
      const anchored = said.some((word) => player.words.includes(word));
      if (said.every((word) => isOrdinaryWord(word))) return drop("only the parser's ordinary words");
      if (variant.ordinary && !anchored) return drop('ordinary words');
      if (said.length === 1 && said[0].length < 4) return drop('one short word');
      // As close to another player's whole name as to his: it could be either.
      if (
        everyone.some(
          (other) => other.id !== player.id && other.words.length === said.length && said.every((word, i) => soundsLike(word, other.words[i])),
        )
      ) {
        return drop("sounds like another player's name too");
      }
      // One word standing for a last name must not be near someone else's.
      if (said.length === 1 && everyone.some((other) => other.id !== player.id && other.words.some((word) => soundsLike(said[0], word)))) {
        return drop("one word near another player's name");
      }
      return true;
    })();
    if (!keep) continue;
    const key = said.join(' ');
    if (!claims.has(key)) claims.set(key, new Set());
    claims.get(key)!.add(player.id);
  }
}

const table: [string, string][] = [];
for (const [text, ids] of claims) {
  if (ids.size > 1) drop('claimed by two players');
  else table.push([text, [...ids][0]]);
}
table.sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]));

const lines = [
  '// Written by eval/make-mishearings.ts. Do not edit by hand.',
  "// How speech recognition writes players' names when it gets them wrong, and who was meant.",
  '// Each entry was checked to mean one player only. Plain data.',
  'export const MISHEARINGS: Record<string, string> = {',
  ...table.map(([text, id]) => `  ${JSON.stringify(text)}: ${JSON.stringify(id)},`),
  '};',
  '',
];
writeFileSync(OUT, lines.join('\n'));
const covered = new Set(table.map(([, id]) => id)).size;
console.log(`\nKept ${table.length} mishearings for ${covered} of ${everyone.length} players.`);
console.log(`Dropped: ${Object.entries(dropped).sort((a, b) => b[1] - a[1]).map(([why, n]) => `${n} ${why}`).join(', ')}`);
