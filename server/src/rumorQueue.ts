/**
 * The drafts made from rumors, kept in one file so they can be read over,
 * changed, and marked as used or discarded. Everything here is on the
 * computer the drafts were made on: nothing is sent anywhere.
 */
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RumorDraft, RumorOption, RumorSkip } from './rumors.ts';
import type { TradeProposal } from './types.ts';

/** A trade drafted this recently is not drafted again: the same rumor comes round many times. */
export const FRESH_DAYS = 7;

export type DraftStatus = 'new' | 'used' | 'discarded';

export interface QueuedDraft extends RumorDraft {
  /** Its place in the queue: the trade and when it was drafted. */
  id: string;
  /** When it was drafted, as an ISO date and time. */
  made: string;
  status: DraftStatus;
  /** The post as first written, kept so a change can be undone. */
  written: string;
  /** Where the post went up, once it has: its address on X. */
  postedAt?: string;
  /** The other ways already put up as replies under it, each named by its trade (see `wayKey`). */
  replied?: string[];
}

/** A name for a way to make a trade that stays the same however its parts are ordered: who goes where. */
export const wayKey = (proposal: TradeProposal): string =>
  proposal.transfers
    .flatMap((t) => (t.asset.kind === 'player' ? [`${t.asset.playerId}>${t.to}`] : []))
    .sort()
    .join(',');

/** The number X gives a post, from its address; undefined if the address isn't a post's. */
export const postId = (address: string): string | undefined =>
  /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/[A-Za-z0-9_]{1,20}\/status\/(\d{5,25})(?:[/?#].*)?$/.exec(address.trim())?.[1];

interface Stored {
  drafts: QueuedDraft[];
}

const daysBetween = (from: string, to: string) => (Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86_400_000;

export interface Queue {
  /** Every draft, newest first. */
  all(): QueuedDraft[];
  /**
   * Adds the drafts that aren't repeats of a trade drafted in the last week,
   * and returns those added and how many were repeats. With `redo`, repeats
   * are added too.
   */
  add(drafts: RumorDraft[], now: Date, redo?: boolean): { added: QueuedDraft[]; repeats: number };
  /** Changes a draft's wording or where it stands. Undefined if there is no such draft. */
  update(id: string, change: { status?: DraftStatus; post?: string; postedAt?: string }): QueuedDraft | undefined;
  /** Records that a way has been put up as a reply, or takes that back. */
  setReplied(id: string, way: string, replied: boolean): QueuedDraft | undefined;
  /** Changes the trade a draft describes, with the wording that goes with it. */
  setTrade(id: string, proposal: TradeProposal, post: string): QueuedDraft | undefined;
  /** Gives a draft made before ways were kept its ways to choose between, leaving its wording alone. */
  setOptions(id: string, options: RumorOption[], ways: number): QueuedDraft | undefined;
  /** Puts a newly worked-out trade in a draft's place, keeping its id and where it stands. */
  replace(id: string, draft: RumorDraft): QueuedDraft | undefined;
}

/** Opens the queue kept in `folder`, making the folder and taking in drafts from before there was a queue. */
export function openQueue(folder: string): Queue {
  mkdirSync(folder, { recursive: true });
  const file = join(folder, 'queue.json');
  let stored: Stored;
  try {
    stored = JSON.parse(readFileSync(file, 'utf8')) as Stored;
    if (!Array.isArray(stored.drafts)) throw new Error('not a queue');
  } catch {
    stored = { drafts: earlier(folder) };
  }
  const save = () => {
    // Written beside it and moved into place, so a crash can't leave half a file.
    writeFileSync(`${file}.new`, `${JSON.stringify(stored, null, 2)}\n`);
    renameSync(`${file}.new`, file);
  };

  return {
    all: () => [...stored.drafts].sort((a, b) => b.made.localeCompare(a.made)),
    add(drafts, now, redo = false) {
      const made = now.toISOString();
      const added: QueuedDraft[] = [];
      let repeats = 0;
      for (const draft of drafts) {
        const recent = stored.drafts.some((old) => old.key === draft.key && daysBetween(old.made, made) < FRESH_DAYS);
        if (recent && !redo) {
          repeats++;
          continue;
        }
        const queued: QueuedDraft = { ...draft, id: `${draft.key}@${made}`, made, status: 'new', written: draft.post };
        // The same trade twice in one go would share an id.
        if (stored.drafts.some((old) => old.id === queued.id)) continue;
        stored.drafts.push(queued);
        added.push(queued);
      }
      if (added.length > 0) save();
      return { added, repeats };
    },
    update(id, change) {
      const draft = stored.drafts.find((d) => d.id === id);
      if (!draft) return undefined;
      if (change.status) draft.status = change.status;
      if (typeof change.post === 'string') draft.post = change.post;
      // An empty address takes it away again.
      if (typeof change.postedAt === 'string') {
        if (change.postedAt) draft.postedAt = change.postedAt;
        else delete draft.postedAt;
      }
      save();
      return draft;
    },
    setReplied(id, way, replied) {
      const draft = stored.drafts.find((d) => d.id === id);
      if (!draft) return undefined;
      const others = (draft.replied ?? []).filter((key) => key !== way);
      draft.replied = replied ? [...others, way] : others;
      save();
      return draft;
    },
    setTrade(id, proposal, post) {
      const draft = stored.drafts.find((d) => d.id === id);
      if (!draft) return undefined;
      draft.proposal = proposal;
      draft.post = post;
      draft.written = post;
      save();
      return draft;
    },
    setOptions(id, options, ways) {
      const draft = stored.drafts.find((d) => d.id === id);
      if (!draft) return undefined;
      draft.options = options;
      draft.ways = ways;
      save();
      return draft;
    },
    replace(id, fresh) {
      const at = stored.drafts.findIndex((d) => d.id === id);
      if (at < 0) return undefined;
      const old = stored.drafts[at];
      stored.drafts[at] = { ...fresh, id: old.id, made: old.made, status: old.status, written: fresh.post };
      save();
      return stored.drafts[at];
    },
  };
}

/** Drafts written as separate files before the queue existed, so none are lost. */
function earlier(folder: string): QueuedDraft[] {
  const drafts: QueuedDraft[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(folder).filter((name) => /^drafts-.*\.json$/.test(name)).sort();
  } catch {
    return drafts;
  }
  for (const name of names) {
    try {
      const page = JSON.parse(readFileSync(join(folder, name), 'utf8')) as { made?: string; drafts?: RumorDraft[]; skipped?: RumorSkip[] };
      const made = page.made ?? new Date(0).toISOString();
      for (const draft of page.drafts ?? []) {
        const id = `${draft.key}@${made}`;
        if (!drafts.some((d) => d.id === id)) drafts.push({ ...draft, id, made, status: 'new', written: draft.post });
      }
    } catch {
      // A file that can't be read is left where it is.
    }
  }
  return drafts;
}
