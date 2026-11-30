import type { League, TeamId, TradeProposal } from '../types.ts';
import type { Extractor } from './claude.ts';
import { ALL_IN_TRADE } from './interpret.ts';
import type { SpokenTrade } from './interpret.ts';
import { resolvePlayer } from './players.ts';
import { normalize, resolveTeam } from './teams.ts';

// A free, offline stand-in for the language model. It understands a fixed set
// of phrasings and asks the user to rephrase anything else:
//
//   "Luka and Kleber to the Lakers for AD"
//   "trade Luka for Anthony Davis"
//   "Lakers send AD and a 2029 first to Dallas for Luka. Jazz get Hood-Schifino from the Lakers."
//   edits to the current trade: "add Gabe Vincent", "remove Kleber",
//   "swap Kleber for Morris", "also Lakers send a 2025 second to Utah"

type Transfer = SpokenTrade['transfers'][number];

type Asset =
  | { kind: 'player'; name: string }
  | { kind: 'pick'; year: number | null; round: number | null; original: TeamId | null }
  | { kind: 'cash'; amount: number | null };

/** Thrown with the question to put to the user. */
class Unclear extends Error {
  /** The name that could not be matched, when that is the problem. */
  unknown?: string;
  constructor(message: string, unknown?: string) {
    super(message);
    this.unknown = unknown;
  }
}

const HELP =
  "I didn't follow that. Try something like: Vanderbilt to the Jazz for Josh Green.";

const SEND = 'send|sends|sending|trade|trades|give|gives|deal|deals|ship|ships|move|moves';
const GET = 'get|gets|getting|receive|receives|acquire|acquires|land|lands';
const SUBJECT_VERBS = new Set(`${SEND}|${GET}`.split('|'));

const FILLER =
  /^(?:ok|okay|so|hey|well|um|uh|please|now|what if|how about|what about|can you|could you|i want to|i would like to|id like to|let|lets|say|suppose|imagine|maybe|i think|we should|we could|we|make it)[ ,]+/;

function clean(text: string): string {
  let t = text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/'s\b/g, '')
    .replace(/'/g, '')
    .replace(/(\d),(?=\d{3})/g, '$1')
    .replace(/\b(?:in exchange for|in return for)\b/g, 'for')
    .replace(/[?!]/g, '')
    .replace(/,/g, ' , ')
    .replace(/\s+/g, ' ')
    .trim();
  while (FILLER.test(t)) t = t.replace(FILLER, '');
  return t;
}

const trimClause = (s: string) =>
  s
    .replace(/^(?:[ ,]|and )+/, '')
    .replace(/(?:[ ,.]| and| while| plus)+$/, '')
    .trim();

/** Splits on sentence breaks and wherever a new "<team> sends/gets" begins. */
function splitClauses(text: string): string[] {
  const clauses: string[] = [];
  for (const sentence of text.split(/\.(?!\d)|;| then /)) {
    const words = sentence.trim().split(' ');
    const starts: number[] = [];
    for (let i = 1; i < words.length; i++) {
      if (!SUBJECT_VERBS.has(words[i])) continue;
      for (let n = Math.min(3, i); n >= 1; n--) {
        if (resolveTeam(words.slice(i - n, i).join(' '))) {
          let start = i - n;
          if (words[start - 1] === 'the') start--;
          starts.push(start);
          break;
        }
      }
    }
    const cuts = [0, ...starts.filter((s) => s > 0), words.length];
    for (let k = 0; k < cuts.length - 1; k++) {
      const clause = trimClause(words.slice(cuts[k], cuts[k + 1]).join(' '));
      if (clause) clauses.push(clause);
    }
  }
  return clauses;
}

function parseAsset(raw: string): Asset {
  const item = raw.trim().replace(/^(?:a|an|the|their|his|that|its|some) /, '');

  if (/\bcash\b|\bdollars?\b|\$/.test(item)) {
    const m = item.match(/(\d+(?:\.\d+)?) ?(million|mil|m|thousand|k)?\b/);
    if (!m) return { kind: 'cash', amount: null };
    const scale = !m[2] ? 1 : m[2].startsWith('m') ? 1e6 : 1e3;
    return { kind: 'cash', amount: Number(m[1]) * scale };
  }

  const round = item.match(/\b(first|1st|second|2nd)s?\b/);
  if (round || /\bpicks?\b/.test(item)) {
    const year = item.match(/\b(20\d\d)\b/);
    const rest = item
      .replace(/\b20\d\d\b/, '')
      .replace(/\b(?:first|1st|second|2nd)s?\b/, '')
      .replace(/\b(?:round|rounder|picks?|draft|future|unprotected|protected|in|one|two|three)\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      kind: 'pick',
      year: year ? Number(year[1]) : null,
      round: round ? (/first|1st/.test(round[1]) ? 1 : 2) : null,
      original: rest ? (resolveTeam(rest) ?? null) : null,
    };
  }

  return { kind: 'player', name: item };
}

const parseList = (list: string): Asset[] =>
  list
    .split(/ ?, ?| and | plus | & | along with | as well as /)
    .map((s) => s.replace(/^and /, '').trim())
    .filter(Boolean)
    .map(parseAsset);

const CONSENT =
  / (?:consents?|agrees?|approves?|oks|okays|is (?:ok|okay|fine|good|cool) with (?:it|that|the trade|the deal)|signs? off|waives? (?:his |her |their |the )?(?:no[- ]trade(?: clause)?|ntc|veto(?: right)?))(?: (?:to|on) (?:it|that|this|the trade|the deal|this trade|being traded|a trade))?(?= |$)/;
const WAIVES_BONUS = / waives? (?:his |her |their |the )?(?:trade )?(?:bonus|kicker)(?= |$)/;
const PRONOUN = /^(?:he|she|they|him|the player|everyone|everybody|both|all of them|each of them)?$/;

/**
 * Takes "Lillard consents" and "he waives his trade bonus" out of the text.
 * Returns what is left and who each statement was about (`ALL_IN_TRADE` for "he" or "they").
 */
function pullStatements(text: string, verb: RegExp): { rest: string; who: string[] } {
  const who: string[] = [];
  let rest = ` ${text}`;
  for (let m = verb.exec(rest); m; m = verb.exec(rest)) {
    const before = rest.slice(0, m.index);
    // The subject is whatever follows the last break before the verb.
    const cut = Math.max(
      ...[' , ', ' and ', ' but ', ' if ', ' with ', ' when ', ' assuming ', ' provided ', '. ', '; '].map((d) => {
        const at = before.lastIndexOf(d);
        return at < 0 ? 0 : at + d.length;
      }),
    );
    const subject = before.slice(cut).replace(/^(?:and|also|then) /, '').trim();
    who.push(PRONOUN.test(subject) ? ALL_IN_TRADE : subject);
    rest = `${before.slice(0, cut)} ${rest.slice(m.index + m[0].length)}`;
  }
  return { rest: trimClause(rest.replace(/\s+/g, ' ').replace(/(?: and| but| if| with| ,)+ *$/, '')), who };
}

export function createRuleExtractor(): Extractor {
  return async (text, current, league) => {
    try {
      const bonus = pullStatements(clean(text), WAIVES_BONUS);
      const consent = pullStatements(bonus.rest, CONSENT);
      return {
        transfers: extract(consent.rest, current, league),
        clarification: null,
        consents: consent.who,
        waivedTradeBonuses: bonus.who,
      };
    } catch (e) {
      if (e instanceof Unclear) {
        return { transfers: [], clarification: e.message, unknownPlayer: e.unknown };
      }
      throw e;
    }
  };
}

function extract(text: string, current: TradeProposal | undefined, league: League): Transfer[] {
  /** Finds a named player, or asks. */
  const find = (name: string, team?: TeamId) => {
    const found = resolvePlayer(name, league, team);
    if (found.status === 'unknown') {
      throw new Unclear(`I couldn't find a player called "${name}". Who did you mean?`, name);
    }
    if (found.status === 'ambiguous') {
      throw new Unclear(`Did you mean ${found.candidates.map((c) => c.player.name).join(' or ')}?`);
    }
    return found.match;
  };

  const transfer = (asset: Asset, from: TeamId, to: TeamId): Transfer => ({
    from,
    to,
    kind: asset.kind,
    player: asset.kind === 'player' ? find(asset.name, from).player.id : null,
    pickYear: asset.kind === 'pick' ? asset.year : null,
    pickRound: asset.kind === 'pick' ? asset.round : null,
    pickOriginalTeam: asset.kind === 'pick' ? asset.original : null,
    cashAmount: asset.kind === 'cash' ? asset.amount : null,
  });

  /**
   * Speech has no commas: "Nikola Jovic Andrew Wiggins" arrives as one name.
   * When a name matches nobody, it is split into the names it contains. Words
   * that match nobody are left as their own name ("lego Andrew Wiggins" is
   * "lego" and Andrew Wiggins), so the question can be about just that word.
   */
  const splitRun = (name: string, team?: TeamId): string[] => {
    const known = (n: string) => resolvePlayer(n, league, team).status !== 'unknown';
    const words = name.split(' ');
    if (words.length < 2 || known(name)) return [name];
    // A lone word must be spelled as part of a real name and point at exactly one player:
    // "John" could be anyone, and a near-miss of one word is too easy to hit by accident.
    const spelled = (word: string) =>
      Object.values(league.teams).some((t) =>
        t.roster.some((p) => normalize(p.name).split(' ').includes(word)),
      );
    const part = (n: string) =>
      n.includes(' ') ? known(n) : spelled(n) && resolvePlayer(n, league, team).status === 'found';

    interface Split {
      names: string[];
      /** Words that matched nobody; fewer is better, then fewer names. */
      stray: number;
      /** The last name is a run of unmatched words still being collected. */
      open: boolean;
    }
    const better = (a: Split, b: Split | undefined) =>
      !b || a.stray < b.stray || (a.stray === b.stray && a.names.length < b.names.length);
    const best: (Split | undefined)[] = [{ names: [], stray: 0, open: false }];
    for (let end = 1; end <= words.length; end++) {
      // This word matches nobody: it joins the unmatched run before it.
      const prev = best[end - 1];
      if (prev) {
        const names = prev.open
          ? [...prev.names.slice(0, -1), `${prev.names[prev.names.length - 1]} ${words[end - 1]}`]
          : [...prev.names, words[end - 1]];
        best[end] = { names, stray: prev.stray + 1, open: true };
      }
      // Or the last few words are a player.
      for (let start = Math.max(0, end - 4); start < end; start++) {
        const before = best[start];
        const chunk = words.slice(start, end).join(' ');
        if (!before || !part(chunk)) continue;
        const candidate = { names: [...before.names, chunk], stray: before.stray, open: false };
        if (better(candidate, best[end])) best[end] = candidate;
      }
    }
    const split = best[words.length];
    if (!split || split.stray === words.length) return [name];
    // Beside an unmatched word, only a full name counts: "John Smithers" is not John plus a stray.
    if (split.stray > 0 && split.names.some((n) => known(n) && !n.includes(' '))) return [name];
    return split.names;
  };

  /** A spoken list of assets; `team` is who is sending them, when the sentence said. */
  const list = (text: string, team?: TeamId): Asset[] =>
    parseList(text).flatMap((asset) =>
      asset.kind === 'player'
        ? splitRun(asset.name, team).map((name): Asset => ({ kind: 'player', name }))
        : [asset],
    );

  /** The one team a list of assets belongs to, judging by its players. */
  const ownerOf = (assets: Asset[]): TeamId | undefined => {
    const teams = new Set<TeamId>();
    for (const a of assets) if (a.kind === 'player') teams.add(find(a.name).teamId);
    if (teams.size > 1) {
      throw new Unclear('Those players are on different teams. Tell me which team sends what.');
    }
    return [...teams][0];
  };

  const parseClause = (clause: string): Transfer[] => {
    // "<team> sends <assets> to <team> [for <assets>]"
    let m = clause.match(
      new RegExp(`^(?:the )?(.+?) (?:${SEND}) (.+?) to (?:the )?(.+?)(?: for (.+))?$`),
    );
    if (m) {
      const from = resolveTeam(m[1]);
      const to = resolveTeam(m[3]);
      if (from && to) {
        return [
          ...list(m[2], from).map((a) => transfer(a, from, to)),
          ...(m[4] ? list(m[4], to).map((a) => transfer(a, to, from)) : []),
        ];
      }
    }

    // "<team> gets <assets> [from <team>]"
    m = clause.match(new RegExp(`^(?:the )?(.+?) (?:${GET}) (.+?)(?: from (?:the )?(.+))?$`));
    if (m) {
      const to = resolveTeam(m[1]);
      if (to) {
        const named = (m[3] && resolveTeam(m[3])) || undefined;
        const assets = list(m[2], named);
        const from = named || ownerOf(assets);
        if (!from) throw new Unclear(`Which team is sending that to ${m[1]}?`);
        return assets.map((a) => transfer(a, from, to));
      }
    }

    const body = clause.replace(new RegExp(`^(?:${SEND}) `), '');

    // "<assets> to <team> [for <assets>]"
    m = body.match(/^(.+?) to (?:the )?(.+?)(?: for (.+))?$/);
    if (m) {
      const to = resolveTeam(m[2]);
      if (to) {
        const assets = list(m[1]);
        const from = ownerOf(assets);
        if (!from) throw new Unclear(`Which team is sending that to ${m[2]}?`);
        return [
          ...assets.map((a) => transfer(a, from, to)),
          ...(m[3] ? list(m[3], to).map((a) => transfer(a, to, from)) : []),
        ];
      }
    }

    // "<assets> for <assets>"
    m = body.match(/^(.+?) for (.+)$/);
    if (m) {
      const left = list(m[1]);
      const right = list(m[2]);
      const a = ownerOf(left);
      const b = ownerOf(right);
      if (!a || !b || a === b) throw new Unclear('Which two teams are making that trade?');
      return [...left.map((x) => transfer(x, a, b)), ...right.map((x) => transfer(x, b, a))];
    }

    throw new Unclear(HELP);
  };

  const parseAll = (t: string) => {
    const clauses = splitClauses(t);
    if (clauses.length === 0) throw new Unclear(HELP);
    return clauses.flatMap(parseClause);
  };

  const base: Transfer[] = (current?.transfers ?? []).map((t) => ({
    from: t.from,
    to: t.to,
    kind: t.asset.kind,
    player: t.asset.kind === 'player' ? t.asset.playerId : null,
    pickYear: t.asset.kind === 'pick' ? t.asset.year : null,
    pickRound: t.asset.kind === 'pick' ? t.asset.round : null,
    pickOriginalTeam: t.asset.kind === 'pick' ? t.asset.originalTeam : null,
    cashAmount: t.asset.kind === 'cash' ? t.asset.amount : null,
  }));
  // Nothing but "he consents": the trade itself is unchanged.
  if (!text && base.length > 0) return base;
  if (base.length === 0) return parseAll(text);

  // ---- Edits to the current trade ----

  const swap = (oldName: string, newName: string) => {
    const old = find(oldName);
    const index = base.findIndex((t) => t.player === old.player.id);
    if (index < 0) throw new Unclear(`${old.player.name} isn't in the trade.`);
    const next = [...base];
    next[index] = { ...base[index], player: find(newName, base[index].from).player.id };
    return next;
  };

  let m = text.match(/^(?:swap|replace|switch|sub|substitute)(?: out)? (.+?) (?:for|with) (.+)$/);
  if (m) return swap(m[1], m[2]);
  m = text.match(/^(?:use )?(.+) instead of (.+)$/);
  if (m) return swap(m[2], m[1]);

  m =
    text.match(/^(?:remove|take out|drop|leave out|lose) (.+)$/) ?? text.match(/^take (.+) out\b.*$/);
  if (m) {
    let next = base;
    for (const asset of list(m[1].replace(/ (?:from|of|out of) (?:the|this) (?:trade|deal)$/, ''))) {
      const before = next.length;
      if (asset.kind === 'player') {
        const who = find(asset.name);
        next = next.filter((t) => t.player !== who.player.id);
        if (next.length === before) throw new Unclear(`${who.player.name} isn't in the trade.`);
      } else if (asset.kind === 'pick') {
        next = next.filter(
          (t) =>
            !(
              t.kind === 'pick' &&
              (asset.year === null || t.pickYear === asset.year) &&
              (asset.round === null || t.pickRound === asset.round)
            ),
        );
        if (next.length === before) throw new Unclear("That pick isn't in the trade.");
      } else {
        next = next.filter((t) => t.kind !== 'cash');
      }
    }
    return next;
  }

  m = text.match(/^(?:and |also |plus )?(?:add in|add|include|throw in) (.+?)(?: to (?:the )?(.+))?$/);
  if (m) {
    const named = m[2] && !/^(?:trade|deal|it|that|mix)$/.test(m[2]) ? m[2] : undefined;
    const dest = named ? resolveTeam(named) : undefined;
    if (named && !dest) throw new Unclear(`Which team did you mean by "${named}"?`);
    const inTrade = new Set(base.flatMap((t) => [t.from, t.to]));
    const added = list(m[1]).map((asset) => {
      const from = asset.kind === 'player' ? find(asset.name).teamId : asset.kind === 'pick' ? asset.original : null;
      if (!from) throw new Unclear('Which team is adding that?');
      const others = [...inTrade].filter((t) => t !== from);
      const to = dest ?? (others.length === 1 ? others[0] : undefined);
      if (!to) throw new Unclear('Which team is that going to?');
      return transfer(asset, from, to);
    });
    return [...base, ...added];
  }

  m = text.match(/^(?:also|and|plus) (.+)$/);
  if (m) return [...base, ...parseAll(m[1])];

  // Anything else is a fresh trade.
  return parseAll(text);
}
