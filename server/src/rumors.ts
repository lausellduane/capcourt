/**
 * Turns trade rumors into drafts of posts: for each team said to want a
 * player, a trade that would be legal, checked by the rules engine. Finding
 * the rumors is someone else's job (see scripts/rumor-prompt.md); nothing
 * here reads the internet, and nothing here posts anything. A person reads
 * each draft before it goes anywhere.
 */
import { money } from './engine/salary.ts';
import { validateTrade } from './engine/validate.ts';
import { resolvePlayer } from './parse/players.ts';
import { resolveTeam, teamNickname } from './parse/teams.ts';
import { returnPackages } from './suggest.ts';
import type { League, Player, TeamId, TradeProposal } from './types.ts';

/** One rumor, as the scan reports it. */
export interface Rumor {
  player: string;
  /** The team he is on, to tell apart players who share a name. */
  from?: string;
  /** Teams said to want him. */
  suitors: string[];
  /** Who reported it. */
  reporter?: string;
  /** Where it was reported. */
  link?: string;
  /** What was said, in a sentence. */
  summary?: string;
}

/** The most a post on X can hold. */
const POST_LIMIT = 280;
/** How many ways to make each trade are kept with a draft, to choose between. */
const WAYS_KEPT = 8;
/** How many of the other ways are written out on the page of text. */
const WAYS_LISTED = 2;
const SIGN_OFF = 'Checked with Cap Court';

/** One way to make the trade: a package the team wanting the player could send back. */
export interface RumorOption {
  /** Who the team wanting the player sends back, with what each is paid. Empty when nobody has to. */
  back: string[];
  /** Who else the player's team sends along to make it legal. */
  along: string[];
  /** The post for this way. */
  post: string;
  proposal: TradeProposal;
}

export interface RumorDraft {
  /** The same player to the same team is the same draft, whoever reports it. */
  key: string;
  player: string;
  from: TeamId;
  to: TeamId;
  reporter?: string;
  link?: string;
  summary?: string;
  /** The post, ready to read over. */
  post: string;
  /** The trade the post describes. */
  proposal: TradeProposal;
  /** Other packages that also work, as sentences. */
  alsoWorks: string[];
  /** The ways to make the trade, simplest first; the first is the one the post describes. */
  options?: RumorOption[];
  /** How many packages were found in all. */
  ways: number;
}

export interface RumorSkip {
  rumor: Rumor;
  /** The team this is about, when it is one suitor and not the whole rumor. */
  suitor?: string;
  why: string;
}

/**
 * The rumors in a scan's answer. The answer may have words around the list,
 * or a code fence; the list itself is what is read. Entries without a player
 * or a suitor are dropped. Throws when there is no list to read.
 */
export function readRumors(text: string): Rumor[] {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) throw new Error('No list of rumors found: expected a JSON list between [ and ].');
  const body = text.slice(start, end + 1);
  let entries: unknown;
  try {
    entries = JSON.parse(body);
  } catch (e) {
    // A scan often writes a nickname in quotation marks inside a value, which is not valid JSON.
    // With one field to a line, as it writes them, each can still be read.
    entries = readLoosely(body);
    if (!entries) throw new Error(`The list of rumors is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!Array.isArray(entries)) throw new Error('Expected a list of rumors.');
  const words = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
  return entries.flatMap((entry): Rumor[] => {
    if (!entry || typeof entry !== 'object') return [];
    const fields = entry as Record<string, unknown>;
    const player = words(fields.player);
    const suitors = (Array.isArray(fields.suitors) ? fields.suitors : []).flatMap((s) => words(s) ?? []);
    if (!player || suitors.length === 0) return [];
    // Only a web address is kept as a link, since it is shown to a person to tap. A scan may
    // wrap it as "[words](address)"; the address is what is wanted.
    const link = /https:\/\/[^\s)\]"'<>]+/.exec(words(fields.link) ?? '')?.[0];
    return [
      {
        player,
        suitors,
        ...(words(fields.from) ? { from: words(fields.from) } : {}),
        ...(words(fields.reporter) ? { reporter: words(fields.reporter) } : {}),
        ...(link ? { link } : {}),
        ...(words(fields.summary) ? { summary: words(fields.summary) } : {}),
      },
    ];
  });
}

/**
 * Reads a list whose values have stray quotation marks in them, a line at a time: a value runs
 * from the first quotation mark after the colon to the last one on the line. Undefined when
 * nothing could be read this way.
 */
function readLoosely(body: string): Record<string, unknown>[] | undefined {
  const entries: Record<string, unknown>[] = [];
  let entry: Record<string, unknown> | undefined;
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('{')) entry = {};
    const field = /^\{?\s*"(\w+)"\s*:\s*(.*?),?\s*\}?\s*,?$/.exec(trimmed);
    if (entry && field) {
      const [, name, value] = field;
      if (value.startsWith('[')) {
        // Names in a list have no quotation marks of their own to trip over.
        entry[name] = [...value.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
      } else if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
        entry[name] = value.slice(1, -1).replace(/\\"/g, '"');
      }
    }
    if (entry && /\}\s*,?$/.test(trimmed)) {
      entries.push(entry);
      entry = undefined;
    }
  }
  return entries.length > 0 ? entries : undefined;
}

const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]);

/** One thing a team receives, as a card shows it: what it is, and a detail under it. */
export interface Received {
  label: string;
  detail?: string;
  /** How a post names it, with and without what a player is paid. */
  said: string;
  saidShort: string;
}

/**
 * What a team receives in a trade, the player the rumor is about first, then
 * the other players in the order the trade lists them, then draft picks.
 */
export function receivedBy(team: TeamId, proposal: TradeProposal, league: League, about?: string): Received[] {
  const players: Received[] = [];
  const picks: Received[] = [];
  for (const t of proposal.transfers) {
    if (t.to !== team) continue;
    const asset = t.asset;
    if (asset.kind === 'player') {
      const player = league.teams[t.from]?.roster.find((p) => p.id === asset.playerId);
      if (!player) continue;
      const one = {
        label: player.name,
        detail: player.twoWay ? 'Two-way' : money(player.salary),
        said: player.twoWay ? player.name : `${player.name} (${money(player.salary)})`,
        saidShort: player.name,
      };
      if (player.id === about) players.unshift(one);
      else players.push(one);
    } else if (asset.kind === 'pick') {
      const round = asset.round === 1 ? 'first' : 'second';
      const via = asset.originalTeam === t.from ? '' : ` (via ${asset.originalTeam})`;
      picks.push({
        // Written short: "second-round pick" doesn't fit half a card on two lines.
        label: `${asset.year} ${asset.round === 1 ? '1st' : '2nd'}-round pick`,
        ...(via ? { detail: `via ${asset.originalTeam}` } : {}),
        said: `a ${asset.year} ${round}${via}`,
        saidShort: `a ${asset.year} ${round}${via}`,
      });
    }
  }
  return [...players, ...picks];
}

/** The post for a trade between the two teams. Salaries are left out if that is what it takes to fit. */
export function postFor(
  reporter: string | undefined,
  player: Pick<Player, 'id' | 'name'>,
  giver: TeamId,
  taker: TeamId,
  proposal: TradeProposal,
  league: League,
): string {
  // The reporter is named as the source of the rumor only. The trade is this app's own idea of
  // how it could be done, and the post has to read that way.
  const opening = `Trade rumor${reporter ? ` (per ${reporter})` : ''}: ${player.name} to the ${teamNickname(taker)}?`;
  const goes = receivedBy(taker, proposal, league, player.id);
  const comes = receivedBy(giver, proposal, league);
  const say = (short: boolean) => {
    const name = (r: Received) => (short ? r.saidShort : r.said);
    return [
      opening,
      '',
      'One way it is legal under the CBA:',
      `${taker} get ${list(goes.map(name))}`,
      comes.length > 0 ? `${giver} get ${list(comes.map(name))}` : `${giver} get cap room: nobody has to come back`,
      '',
      SIGN_OFF,
    ].join('\n');
  };
  const full = say(false);
  return full.length > POST_LIMIT ? say(true) : full;
}

/**
 * Another way to make the same trade, written as a reply under the post about
 * the first: it doesn't say the rumor again, since the post above it does.
 */
export function replyFor(player: Pick<Player, 'id' | 'name'>, giver: TeamId, taker: TeamId, proposal: TradeProposal, league: League): string {
  const goes = receivedBy(taker, proposal, league, player.id);
  const comes = receivedBy(giver, proposal, league);
  const say = (short: boolean) => {
    const name = (r: Received) => (short ? r.saidShort : r.said);
    return [
      'Another way it works under the CBA:',
      `${taker} get ${list(goes.map(name))}`,
      comes.length > 0 ? `${giver} get ${list(comes.map(name))}` : `${giver} get cap room: nobody has to come back`,
      '',
      SIGN_OFF,
    ].join('\n');
  };
  const full = say(false);
  return full.length > POST_LIMIT ? say(true) : full;
}

/** A draft pick put into a trade: who sends it, and which pick it is. */
export interface PickMove {
  from: TeamId;
  year: number;
  round: 1 | 2;
  originalTeam: TeamId;
}

/** The players of a trade, without any picks that were added to it. */
export const playersOnly = (proposal: TradeProposal): TradeProposal => ({
  ...proposal,
  transfers: proposal.transfers.filter((t) => t.asset.kind === 'player'),
});

/** The picks in a trade, as they were put in. */
export const picksIn = (proposal: TradeProposal): PickMove[] =>
  proposal.transfers.flatMap((t) =>
    t.asset.kind === 'pick' ? [{ from: t.from, year: t.asset.year, round: t.asset.round, originalTeam: t.asset.originalTeam }] : [],
  );

/**
 * A trade's players with these picks added, each going to the other team, if
 * the engine calls the result legal; otherwise what is wrong with it.
 */
export function tradeWithPicks(
  proposal: TradeProposal,
  picks: PickMove[],
  giver: TeamId,
  taker: TeamId,
  league: League,
  today: string,
): { proposal: TradeProposal } | { problems: string[] } {
  const other = (team: TeamId) => (team === giver ? taker : giver);
  if (picks.some((pick) => pick.from !== giver && pick.from !== taker)) return { problems: ['A pick can only come from one of the two teams.'] };
  const whole: TradeProposal = {
    ...playersOnly(proposal),
    date: today,
    transfers: [
      ...playersOnly(proposal).transfers,
      ...picks.map((pick) => ({
        from: pick.from,
        to: other(pick.from),
        asset: { kind: 'pick' as const, year: pick.year, round: pick.round, originalTeam: pick.originalTeam },
      })),
    ],
  };
  const wrong = validateTrade(whole, league).issues.filter((i) => i.severity === 'violation' && i.code !== 'EMPTY_SIDE');
  return wrong.length > 0 ? { problems: wrong.map((i) => i.message) } : { proposal: whole };
}

/**
 * Drafts for one rumor: one for each team said to want the player that could
 * legally trade for him today, and a reason for each that couldn't.
 */
export function draftsFor(rumor: Rumor, league: League, today: string): { drafts: RumorDraft[]; skipped: RumorSkip[] } {
  const drafts: RumorDraft[] = [];
  const skipped: RumorSkip[] = [];
  const fromTeam = rumor.from ? resolveTeam(rumor.from) : undefined;
  const found = resolvePlayer(rumor.player, league, fromTeam);
  if (found.status !== 'found') {
    const why =
      found.status === 'ambiguous'
        ? `More than one player fits "${rumor.player}": ${found.candidates.map((c) => `${c.player.name} (${c.teamId})`).join(', ')}.`
        : `No player called "${rumor.player}" is in the league data.`;
    return { drafts, skipped: [{ rumor, why }] };
  }
  const { player, teamId: giver } = found.match;
  // A rumor that has him on another team is about someone else, or is out of date.
  if (fromTeam && fromTeam !== giver) {
    return { drafts, skipped: [{ rumor, why: `${player.name} is on ${giver} in the league data, not ${fromTeam}.` }] };
  }

  const seen = new Set<TeamId>();
  for (const suitor of rumor.suitors) {
    const taker = resolveTeam(suitor);
    if (!taker || !league.teams[taker]) {
      skipped.push({ rumor, suitor, why: `"${suitor}" is not a team.` });
      continue;
    }
    if (taker === giver || seen.has(taker)) continue;
    seen.add(taker);

    const asked: TradeProposal = {
      date: today,
      transfers: [{ from: giver, to: taker, asset: { kind: 'player', playerId: player.id } }],
    };
    const result = validateTrade(asked, league);
    const blocked = result.issues.filter((i) => i.code === 'NO_TRADE_CLAUSE' || i.code === 'NOT_YET_TRADABLE');
    if (blocked.length > 0) {
      skipped.push({ rumor, suitor, why: blocked.map((i) => i.message).join(' ') });
      continue;
    }
    const paid = (p: Player) => `${p.name} (${money(p.salary)})`;
    const option = (proposal: TradeProposal, back: Player[], along: Player[]): RumorOption => ({
      back: back.map(paid),
      along: along.map(paid),
      post: postFor(rumor.reporter, player, giver, taker, proposal, league),
      proposal,
    });
    const draft = (options: RumorOption[], alsoWorks: string[], ways: number) =>
      drafts.push({
        key: `${player.id}>${taker}`,
        player: player.name,
        from: giver,
        to: taker,
        ...(rumor.reporter ? { reporter: rumor.reporter } : {}),
        ...(rumor.link ? { link: rumor.link } : {}),
        ...(rumor.summary ? { summary: rumor.summary } : {}),
        post: options[0].post,
        proposal: options[0].proposal,
        alsoWorks,
        options,
        ways,
      });

    // Nothing wrong but that nothing comes back: the team has the room to take him as he is.
    if (result.issues.every((i) => i.severity !== 'violation' || i.code === 'EMPTY_SIDE')) {
      draft([option(asked, [], [])], [], 1);
      continue;
    }
    // Every package, not one for each best-paid player: here they are laid out to choose between.
    const { suggestions, total } = returnPackages(asked, giver, taker, league, WAYS_KEPT, false);
    if (total === 0) {
      const reasons = result.issues.filter((i) => i.severity === 'violation' && i.code !== 'EMPTY_SIDE').slice(0, 2);
      skipped.push({
        rumor,
        suitor,
        why: `No package of ${league.teams[taker].name} players makes it legal. ${reasons.map((i) => i.message).join(' ')}`.trim(),
      });
      continue;
    }
    const moved = (proposal: TradeProposal, from: TeamId) =>
      proposal.transfers.flatMap((t) => {
        const asset = t.asset;
        if (t.from !== from || asset.kind !== 'player' || asset.playerId === player.id) return [];
        const mover = league.teams[from].roster.find((p) => p.id === asset.playerId);
        return mover ? [mover] : [];
      });
    draft(
      suggestions.map((s) => option(s.proposal, moved(s.proposal, taker), moved(s.proposal, giver))),
      suggestions.slice(1, 1 + WAYS_LISTED).map((s) => s.description),
      total,
    );
  }
  return { drafts, skipped };
}

/** Every draft for a scan's rumors, each trade once, in the order the rumors came. */
export function draftAll(rumors: Rumor[], league: League, today: string): { drafts: RumorDraft[]; skipped: RumorSkip[] } {
  const drafts: RumorDraft[] = [];
  const skipped: RumorSkip[] = [];
  const keys = new Set<string>();
  for (const rumor of rumors) {
    const one = draftsFor(rumor, league, today);
    skipped.push(...one.skipped);
    for (const draft of one.drafts) {
      if (keys.has(draft.key)) continue;
      keys.add(draft.key);
      drafts.push(draft);
    }
  }
  return { drafts, skipped };
}

/** The drafts as a page to read over, one section for each. */
export function draftsPage(drafts: RumorDraft[], skipped: RumorSkip[], made: string): string {
  const out = [`# Rumor drafts, ${made}`, '', 'Nothing here has been posted. Check each rumor at its source before using a draft.', ''];
  for (const draft of drafts) {
    out.push(`## ${draft.player}: ${draft.from} to ${draft.to}`, '');
    if (draft.summary) out.push(`Rumor: ${draft.summary}`);
    out.push(`Source: ${draft.reporter ?? 'not given'}${draft.link ? `, ${draft.link}` : ''}`, '', '```', draft.post, '```', '');
    out.push(`${draft.post.length} characters. ${draft.ways === 1 ? 'This is the only way found.' : `${draft.ways} ways found.`}`);
    if (draft.alsoWorks.length > 0) out.push('', 'Also works:', ...draft.alsoWorks.map((way) => `- ${way}`));
    out.push('');
  }
  if (drafts.length === 0) out.push('No drafts this time.', '');
  if (skipped.length > 0) {
    out.push('## Left out', '');
    for (const skip of skipped) out.push(`- ${skip.rumor.player}${skip.suitor ? ` to ${skip.suitor}` : ''}: ${skip.why}`);
    out.push('');
  }
  return out.join('\n');
}
