/**
 * The page for reading over rumor drafts: `npm run rumors:review`, then open
 * the address it prints. It runs on this computer only and can't be reached
 * from another one. Nothing is posted from here: "Open in X" opens X's own
 * compose page with the text filled in, and the posting is done there, by hand.
 */
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// The colours the app wears for each team: the picture card uses the same.
import { TEAMS } from '../src/teamColors.ts';
import { currentLeague } from '../src/data/current-2026-27.ts';
import { heldPicks } from '../src/draft.ts';
import { validateTrade } from '../src/engine/validate.ts';
import { openQueue, postId, wayKey } from '../src/rumorQueue.ts';
import type { DraftStatus, QueuedDraft } from '../src/rumorQueue.ts';
import { draftAll, draftsFor, picksIn, playersOnly, postFor, readRumors, receivedBy, replyFor, tradeWithPicks } from '../src/rumors.ts';
import type { PickMove } from '../src/rumors.ts';
import type { TradeProposal } from '../src/types.ts';

const PORT = Number(process.env.RUMORS_PORT ?? 8792);
const MAX_BODY = 200_000;
const folder = join(process.env.CAPCOURT_DATA_DIR ?? fileURLToPath(new URL('../data', import.meta.url)), 'rumors');
const queue = openQueue(folder);
const PAGE = readFileSync(fileURLToPath(new URL('./rumor-review.html', import.meta.url)), 'utf8');

const today = () => new Date().toISOString().slice(0, 10);

/** Whether the trade a draft describes is still legal with today's league data. */
function stillWorks(draft: QueuedDraft): boolean {
  const result = validateTrade({ ...draft.proposal, date: today() }, currentLeague);
  return result.issues.every((issue) => issue.severity !== 'violation' || issue.code === 'EMPTY_SIDE');
}

/** The id of the player a draft is about, from its key. */
const aboutOf = (draft: QueuedDraft) => draft.key.split('>')[0];

/**
 * What the picture card needs: each team in the trade, its colour, and what it receives.
 * The team wanting the player comes second, as on the app's own cards the trade is read left to right.
 */
function cardOf(proposal: TradeProposal, from: string, to: string, about: string) {
  const side = (team: string) => ({
    id: team,
    color: TEAMS.find((t) => t.id === team)?.accent ?? '#a1a1aa',
    gets: receivedBy(team, proposal, currentLeague, about).map(({ label, detail }) => ({ label, ...(detail ? { detail } : {}) })),
  });
  return { sides: [side(from), side(to)] };
}

const shown = (draft: QueuedDraft) => ({
  ...draft,
  stale: draft.status === 'new' && !stillWorks(draft),
  card: cardOf(draft.proposal, draft.from, draft.to, aboutOf(draft)),
  // The picks each team could put in, and the ones that are in.
  picks:
    draft.status === 'new'
      ? { [draft.from]: heldPicks(currentLeague.teams[draft.from], currentLeague), [draft.to]: heldPicks(currentLeague.teams[draft.to], currentLeague) }
      : {},
  picksIn: picksIn(draft.proposal),
  // Once it is up, the other ways it could be done, each ready to go under it as a reply.
  replies:
    draft.status === 'used'
      ? (draft.options ?? [])
          .filter((way) => wayKey(way.proposal) !== wayKey(draft.proposal))
          .map((way) => ({
            way: wayKey(way.proposal),
            back: way.back,
            along: way.along,
            text: replyFor({ id: aboutOf(draft), name: draft.player }, draft.from, draft.to, way.proposal, currentLeague),
            card: cardOf(way.proposal, draft.from, draft.to, aboutOf(draft)),
            replied: (draft.replied ?? []).includes(wayKey(way.proposal)),
            // A way the league data no longer allows is not offered.
            works: validateTrade({ ...way.proposal, date: today() }, currentLeague).issues.every((i) => i.severity !== 'violation' || i.code === 'EMPTY_SIDE'),
          }))
      : [],
  postId: draft.postedAt ? postId(draft.postedAt) : undefined,
});

/** The first couple of things wrong with a trade, and how many more there are. */
const briefly = (problems: string[]) =>
  problems.length <= 2 ? problems.join(' ') : `${problems.slice(0, 2).join(' ')} And ${problems.length - 2} more like ${problems.length - 2 === 1 ? 'it' : 'these'}.`;

/** The post for a draft's rumor with another trade in it. */
const postOf = (draft: QueuedDraft, proposal: TradeProposal) =>
  postFor(draft.reporter, { id: aboutOf(draft), name: draft.player }, draft.from, draft.to, proposal, currentLeague);

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('Too much text.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!body || typeof body !== 'object') throw new Error('Expected an object.');
        resolve(body as Record<string, unknown>);
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
    req.on('error', reject);
  });
}

// Drafts made before the ways to make a trade were kept get them now, so every draft waiting
// has its table of packages. The wording and the trade each one describes are left as they are.
for (const old of queue.all()) {
  if (old.status !== 'new' || old.options || !stillWorks(old)) continue;
  const [again] = draftsFor(
    { player: old.player, suitors: [old.to], reporter: old.reporter, link: old.link, summary: old.summary },
    currentLeague,
    today(),
  ).drafts;
  if (again?.options) queue.setOptions(old.id, again.options, again.ways);
}

const STATUSES: DraftStatus[] = ['new', 'used', 'discarded'];

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(PAGE);
    }
    if (req.method === 'GET' && req.url === '/api/queue') {
      return send(res, 200, { drafts: queue.all().map(shown) });
    }
    if (req.method === 'POST') {
      // Only this page may change anything. A page on another site can't send JSON here without
      // asking first, and is never told yes; a request naming another host is someone else's.
      const host = req.headers.host ?? '';
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) || !(req.headers['content-type'] ?? '').startsWith('application/json')) {
        return send(res, 403, { error: 'Not from this page.' });
      }
      const body = await readJson(req);

      // The scan's answer, pasted in: drafted and added to the queue.
      if (req.url === '/api/scan') {
        let rumors;
        try {
          rumors = readRumors(typeof body.text === 'string' ? body.text : '');
        } catch (e) {
          return send(res, 400, { error: e instanceof Error ? e.message : String(e) });
        }
        const now = new Date();
        const all = draftAll(rumors, currentLeague, today());
        const { added, repeats } = queue.add(all.drafts, now);
        return send(res, 200, {
          rumors: rumors.length,
          added: added.length,
          repeats,
          skipped: all.skipped.map((skip) => `${skip.rumor.player}${skip.suitor ? ` to ${skip.suitor}` : ''}: ${skip.why}`),
          drafts: queue.all().map(shown),
        });
      }

      const id = typeof body.id === 'string' ? body.id : '';
      // A change of wording, or of where a draft stands.
      if (req.url === '/api/draft') {
        const status = STATUSES.find((s) => s === body.status);
        const post = typeof body.post === 'string' ? body.post.slice(0, 2000) : undefined;
        // Where it was posted: only a post's own address on X is kept, since it is made into a link.
        let postedAt: string | undefined;
        if (typeof body.postedAt === 'string') {
          postedAt = body.postedAt.trim();
          if (postedAt && !postId(postedAt)) {
            return send(res, 200, { error: "That isn't the address of a post on X. It looks like https://x.com/name/status/123." });
          }
        }
        const draft = queue.update(id, {
          ...(status ? { status } : {}),
          ...(post !== undefined ? { post } : {}),
          ...(postedAt !== undefined ? { postedAt } : {}),
        });
        return draft ? send(res, 200, { draft: shown(draft) }) : send(res, 404, { error: 'No such draft.' });
      }
      // Another of the draft's ways, made the one it describes. Picks already added go with it
      // if the trade is still legal with them, and are taken off if it isn't.
      if (req.url === '/api/choose') {
        const old = queue.all().find((d) => d.id === id);
        const way = old?.options?.[typeof body.option === 'number' ? body.option : -1];
        if (!old || !way) return send(res, 404, { error: 'No such package.' });
        const kept = tradeWithPicks(way.proposal, picksIn(old.proposal), old.from, old.to, currentLeague, today());
        const proposal = 'proposal' in kept ? kept.proposal : way.proposal;
        const draft = queue.setTrade(id, proposal, postOf(old, proposal));
        return draft
          ? send(res, 200, { draft: shown(draft), ...('problems' in kept ? { note: `The draft picks were taken off, because with this package: ${briefly(kept.problems)}` } : {}) })
          : send(res, 404, { error: 'No such draft.' });
      }
      // A way marked as put up in reply, or not.
      if (req.url === '/api/replied') {
        const draft = queue.setReplied(id, typeof body.way === 'string' ? body.way.slice(0, 500) : '', body.replied === true);
        return draft ? send(res, 200, { draft: shown(draft) }) : send(res, 404, { error: 'No such draft.' });
      }
      // Draft picks put into the trade, or taken out of it. The engine decides whether it is still legal.
      if (req.url === '/api/picks') {
        const old = queue.all().find((d) => d.id === id);
        if (!old) return send(res, 404, { error: 'No such draft.' });
        const picks: PickMove[] = [];
        for (const entry of Array.isArray(body.picks) ? body.picks.slice(0, 12) : []) {
          const pick = entry as Partial<PickMove> | null;
          const held = heldPicks(currentLeague.teams[pick?.from ?? ''], currentLeague).find(
            (h) => h.year === pick?.year && h.round === pick?.round && h.originalTeam === pick?.originalTeam,
          );
          if (!pick || !held) return send(res, 400, { error: 'One of those picks is not one the team holds.' });
          if (held.blocked) return send(res, 200, { error: held.blocked });
          picks.push({ from: pick.from!, year: held.year, round: held.round, originalTeam: held.originalTeam });
        }
        const made = tradeWithPicks(playersOnly(old.proposal), picks, old.from, old.to, currentLeague, today());
        if ('problems' in made) return send(res, 200, { error: briefly(made.problems) });
        const draft = queue.setTrade(id, made.proposal, postOf(old, made.proposal));
        return draft ? send(res, 200, { draft: shown(draft) }) : send(res, 404, { error: 'No such draft.' });
      }
      // The same rumor worked out again with today's league data.
      if (req.url === '/api/redo') {
        const old = queue.all().find((d) => d.id === id);
        if (!old) return send(res, 404, { error: 'No such draft.' });
        const { drafts, skipped } = draftsFor(
          { player: old.player, suitors: [old.to], reporter: old.reporter, link: old.link, summary: old.summary },
          currentLeague,
          today(),
        );
        if (drafts.length === 0) return send(res, 200, { error: skipped[0]?.why ?? 'No trade works now.' });
        const draft = queue.replace(id, drafts[0]);
        return draft ? send(res, 200, { draft: shown(draft) }) : send(res, 404, { error: 'No such draft.' });
      }
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    send(res, 400, { error: e instanceof Error ? e.message : String(e) });
  }
});

// This computer only.
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Rumor drafts: http://localhost:${PORT}`);
  console.log(`Kept in ${folder}`);
});
