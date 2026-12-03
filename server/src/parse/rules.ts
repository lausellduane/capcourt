import { MISHEARINGS } from '../data/mishearings-2026-27.ts';
import { HEARD } from '../data/mishearings-heard.ts';
import type { League, TeamId, TradeProposal } from '../types.ts';
import type { Extractor } from './claude.ts';
import { ALL_IN_TRADE } from './interpret.ts';
import { PLAYER_NICKNAMES } from './nicknames.ts';
import type { SpokenTrade } from './interpret.ts';
import { editDistance, resolvePlayer, soundCode } from './players.ts';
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

/** The question "did you mean A or B?", with the words it is about and the players it could be. */
function whichOf(said: string, names: string[]): Unclear {
  const question = new Unclear(`Did you mean ${names.join(' or ')}?`);
  question.among = { said, choices: names };
  return question;
}

/** Thrown with the question to put to the user. */
class Unclear extends Error {
  /** The name that could not be matched, when that is the problem. */
  unknown?: string;
  /** When the question is which of several players was meant: what was said, and who it could be. */
  among?: { said: string; choices: string[] };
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

// ---- Words the looser reading knows ----
//
// The fixed phrasings above cover how a trade is usually typed. Speech is
// freer: "ship Jaquez to Detroit and Reed goes the other way". The looser
// reading below does not match a sentence shape. It accounts for every word:
// each is a team, part of a player's name, or one of the ordinary words listed
// here. A word it can't place is asked about, never guessed at, so a sentence
// it doesn't fully follow becomes a question (or goes to the language model)
// and not a wrong trade.

/** Words that point at where a player is going, coming from, or being exchanged for. */
const TO_WORDS = new Set(['to', 'joins', 'join', 'joining']);
const FROM_WORDS = new Set(['from', 'off']);
const FOR_WORDS = new Set(['for']);
const GET_WORDS = new Set(
  `${GET}|got|landing|acquiring|receiving|take|takes|taking|add|adds|adding|bring|brings|bringing|grab|grabs|grabbing|nab|nabs|snag|snags|welcome|welcomes|pick|picks|picking`.split('|'),
);
const SEND_WORDS = new Set(
  `${SEND}|sent|trading|traded|giving|dealing|dealt|shipping|shipped|moving|moved|flip|flips|flipping|flipped|swap|swaps|swapping|swapped|route|routes|routing|dump|dumps|dumping|unload|unloads|offload|offloads|part|parts|parting|exchange|exchanges|exchanging|package|packages|packaging|redirect|redirects|reroute|reroutes`.split('|'),
);
/** Verbs after which "in Detroit" says where a player ends up. */
const ARRIVE_WORDS = new Set('land lands landing end ends ending wind winds winding up'.split(' '));

/** Ordinary words that say nothing about who goes where. */
const PLAIN_WORDS = new Set(
  `a an the and or but so then also too plus while as with of on at by in into over out up down back away off about around
   i im ive id ill we were weve wed you youre they theyre he hes she it its that thats this these those there theres here heres what whats who how why when where
   is are was be been being am do does did done have has had get go goes going gone went head heads heading come comes coming
   would could should can will might may must lets let make makes making made see think thinking thought want wants like love say says mean feel guess know
   if suppose imagine maybe perhaps probably possibly definitely certainly surely obviously apparently literally please okay ok alright right yeah yes no not just only really actually basically honestly simply kind sort
   idea thinking thought plan deal trade swap move package return exchange side sides way ways direction other others another each both all same straight even one two three
   team teams guy guys player players man big wing guard forward center star rookie veteran vet
   over there well now today hear me out listen look boom done easy simple quick real talk imo
   their his her my our your him them us me whole thing stuff lot bit
   ends end winds wind lands land up
   in turn meanwhile along instead still again first second next finally last
   themselves himself itself new old young little
   between across through
   three-team two-team three team
   turn turns turned turning around work works working worked finish finishes close closes hands hand out west east
   hear ya yall folks everybody everyone boys fellas gonna wanna gotta lemme gimme
   pull pulls trigger happen happens done call calls it em em' him he's shot shots
   straight clean cleanly fair square swapped swapping places spots jerseys uniforms cities coasts homes
   way round robin threeway three-way way-trade triangle circle loop piece pieces part parts leg legs final lastly rounding completing complete completes
   wind winds wound headed bound packing bags town home new club squad roster
   much many more less than better worse bigger smaller good great nice solid
   year years season now right after before during
   name names called heard said saying tell told
   who which whom whose that's
   is isn't isnt dont doesnt wont cant
   very super pretty quite total totally fully entire entirely
   swaparoo switcheroo flipparoo
   via through per`
    .split(/\s+/)
    .filter(Boolean),
);
/** Tacked onto a name; carries no information the roster doesn't have. */
const SUFFIX_WORDS = new Set(['jr', 'junior', 'sr', 'senior', 'ii', 'iii', 'iv']);
/** Team abbreviations that are also English words ("was", "den", "min") only count when said as a name. */
const SPOKEN_ABBREVIATIONS = new Set(['okc', 'gsw', 'nyk', 'nola', 'dc']);

/** Whether the parser already takes a word for an ordinary one: a direction, a verb of trading, or filler. */
export const isOrdinaryWord = (word: string) =>
  PLAIN_WORDS.has(word) ||
  TO_WORDS.has(word) ||
  FROM_WORDS.has(word) ||
  FOR_WORDS.has(word) ||
  GET_WORDS.has(word) ||
  SEND_WORDS.has(word) ||
  SUFFIX_WORDS.has(word);

function clean(text: string): string {
  let t = text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\b([a-z])\.\s?([a-z])\.(?=\s|,|$)/g, '$1$2 ')
    .replace(/'s\b/g, '')
    .replace(/'/g, '')
    .replace(/(\d),(?=\d{3})/g, '$1')
    .replace(/\b(?:in exchange for|in return for)\b/g, 'for')
    // A dump is a one-way send: "dump Green on the Nets", "LaVine to Brooklyn for nothing".
    .replace(/\b(?:salary[- ])?(?:dumps?|dumping|unloads?|unloading|offloads?|offloading) (.+?) (?:onto|on to|on) /g, 'send $1 to ')
    .replace(/\bsalary[- ]dumps?\b/g, 'send')
    .replace(/ for (?:nothing(?: back| in return)?|free)\b/g, '')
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

/** "two firsts", "a couple of seconds": how many picks a count in front of them asks for. */
const COUNTS: Record<string, number> = { both: 2, two: 2, three: 3, four: 4, five: 5, six: 6, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6 };
const COUNTED = /^(?:(two|three|four|five|six|both|[2-6])|(?:a )?(?:couple|pair)(?: of)?) (?!20\d\d)/;

/** One item of a list, as the assets it names: several for "three firsts". */
function parseAssets(raw: string): Asset[] {
  const item = raw.trim().replace(/^(?:a|an|the|their|his|that|its|some) /, '');
  const counted = item.match(COUNTED);
  if (counted && /\b(?:first|1st|second|2nd)s?\b|\bpicks\b/.test(item)) {
    const one = parseAsset(item.slice(counted[0].length));
    if (one.kind === 'pick') return Array.from({ length: counted[1] ? COUNTS[counted[1]] : 2 }, () => ({ ...one }));
  }
  return [parseAsset(raw)];
}

const PICK_WORDS = '(?:(?:first|1st|second|2nd)s?(?:[- ]round(?:ers?)?)?(?: picks?)?)';
const YEARS = '(?:20\\d\\d(?: ?, ?(?:and )?| and | & )){1,6}20\\d\\d';
/** "2029, 2031 and 2033 firsts" and "firsts in 2029 and 2031", said out as one pick for each year. */
function spreadYears(list: string): string {
  const each = (years: string, words: string) => (years.match(/20\d\d/g) ?? []).map((year) => `${year} ${words}`).join(' and ');
  return list
    .replace(new RegExp(`(${YEARS}) ((?:unprotected |future )?${PICK_WORDS})`, 'g'), (_, years: string, words: string) => each(years, words))
    .replace(new RegExp(`(${PICK_WORDS}) (?:in|from) (${YEARS})`, 'g'), (_, words: string, years: string) => each(years, words));
}

const SWAP_HELP = "Pick swaps aren't something I can check yet. Say the pick itself, like: a 2030 first.";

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
    if (/\bswaps?\b|\bswap rights\b/.test(item)) throw new Unclear(SWAP_HELP);
    const year = item.match(/\b(20\d\d)\b/);
    const rest = item
      .replace(/\b20\d\d\b/, '')
      .replace(/\b(?:first|1st|second|2nd)s?\b/, '')
      .replace(/\b(?:top|lottery)[- ](?:\w+[- ])?protected\b/g, '')
      .replace(/\b(?:round|rounder|picks?|draft|future|unprotected|protected|lottery|in|one|two|three)\b/g, '')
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
  spreadYears(list)
    .split(/ ?, ?| and | plus | & | along with | as well as /)
    .map((s) => s.replace(/^and /, '').trim())
    .filter(Boolean)
    .flatMap(parseAssets);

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
      // A pick goes in as it stands today: a protection made up for this trade isn't something the check knows.
      const notes = /\bprotected\b/.test(consent.rest)
        ? ["I can't put new protections on a pick yet, so it is checked as it stands today."]
        : [];
      return {
        transfers: extract(consent.rest, current, league),
        notes,
        clarification: null,
        consents: consent.who,
        waivedTradeBonuses: bonus.who,
      };
    } catch (e) {
      if (e instanceof Unclear) {
        return { transfers: [], clarification: e.message, unknownPlayer: e.unknown, ...(e.among ? { among: e.among } : {}) };
      }
      throw e;
    }
  };
}

function extract(text: string, current: TradeProposal | undefined, league: League): Transfer[] {
  const everyone = Object.values(league.teams).flatMap((team) =>
    team.roster.map((player) => ({
      teamId: team.id,
      player,
      words: normalize(player.name)
        .split(' ')
        .filter((w) => !SUFFIX_WORDS.has(w)),
    })),
  );
  type Known = (typeof everyone)[number];

  // Names the recognizer wrote as other words are put back first, where the table of mishearings knows
  // them: "rudy go bear" becomes Rudy Gobert before anything else looks at the sentence. Every entry in
  // the table was checked to mean one player only.
  {
    const words = text.split(' ');
    const out: string[] = [];
    for (let i = 0; i < words.length; ) {
      let hit: { length: number; name: string; stop: string } | undefined;
      for (let n = Math.min(5, words.length - i); n >= 1 && !hit; n--) {
        const chunk = words.slice(i, i + n);
        // Not across a comma or a full stop, though the last word may end a sentence.
        if (chunk.some((w, k) => w === ',' || (w.includes('.') && k < n - 1))) continue;
        const heard = normalize(chunk.join(' '));
        const id = MISHEARINGS[heard] ?? HEARD[heard];
        const player = id ? everyone.find((m) => m.player.id === id) : undefined;
        if (player) hit = { length: n, name: player.words.join(' '), stop: chunk[n - 1].endsWith('.') ? '.' : '' };
      }
      if (hit) {
        // A misheard last name often follows a first name heard nearly right: "Nick" before "bat tum",
        // "Lowry" before "Markanen". That word is part of the same man, not somebody else.
        const first = hit.name.split(' ')[0];
        const before = out[out.length - 1] ?? '';
        const alike =
          before.slice(0, 3) === first.slice(0, 3) ||
          editDistance(before, first) <= 2 ||
          (soundCode(before).length >= 2 && soundCode(before) === soundCode(first) && before[0] === first[0]);
        if (before && /^[a-z]+$/.test(before) && !isOrdinaryWord(before) && !resolveTeam(before) && alike) out.pop();
        out.push(hit.name + hit.stop);
        i += hit.length;
      } else {
        out.push(words[i++]);
      }
    }
    text = out.join(' ');
  }

  /** Whether `said` are words of `name`, in order: "trey murphy" and "murphy" both are of "trey murphy". */
  const within = (said: string[], name: string[], same: (a: string, b: string) => boolean) => {
    let at = 0;
    for (const word of said) {
      while (at < name.length && !same(word, name[at])) at++;
      if (at++ >= name.length) return false;
    }
    return true;
  };
  const exactly = (a: string, b: string) => a === b;
  /** "cam" for Cameron, "nic" for Nicolas. */
  const shortFor = (a: string, b: string) => a === b || (a.length >= 3 && b.startsWith(a));
  const soundsLike = (a: string, b: string) =>
    a === b ||
    editDistance(a, b) <= Math.max(1, Math.floor(Math.max(a.length, b.length) / 4)) ||
    (soundCode(a) === soundCode(b) &&
      (soundCode(a).length >= 3 || (soundCode(a).length === 2 && a[0] === b[0] && editDistance(a, b) <= 2)));
  /** A name as its words, without "Jr." and the like. */
  const wordsOf = (name: string) =>
    normalize(name)
      .split(' ')
      .filter((w) => w && !SUFFIX_WORDS.has(w));
  /** The player a nickname stands for, if he is in the league. */
  const nicknamed = (said: string[]): Known | undefined => {
    const id = PLAYER_NICKNAMES[said.join(' ').replace(/^the /, '')];
    return id ? everyone.find((m) => m.player.id === id) : undefined;
  };
  /** Players the words spell exactly: part of the name in order, a nickname from the data, or initials. */
  const exact = (said: string[]): Known[] => {
    const key = said.join(' ').replace(/^the /, '');
    const nick = nicknamed(said);
    if (nick) return [nick];
    return everyone.filter(
      (m) =>
        within(said, m.words, exactly) ||
        (m.player.aliases ?? []).some((alias) => normalize(alias).replace(/^the /, '') === key) ||
        (said.length === 1 && said[0].length >= 2 && said[0].length <= 4 && m.words.map((w) => w[0]).join('') === said[0]),
    );
  };
  /** A first name cut short with the rest as written: "Cam Johnson". Two words or more, so "book" isn't Booker. */
  const shortened = (said: string[]): Known[] => (said.length >= 2 ? everyone.filter((m) => within(said, m.words, shortFor)) : []);
  /** Players whose whole name is, word for word, close to what was heard. */
  const heardAs = (said: string[]): Known[] =>
    said.length >= 2 ? everyone.filter((m) => said.length === m.words.length && said.every((word, i) => soundsLike(word, m.words[i]))) : [];

  /** Finds a named player, or asks. */
  const find = (name: string, team?: TeamId) => {
    const said = wordsOf(name);
    const onTeam = (list: Known[]) => {
      const here = team ? list.filter((m) => m.teamId === team) : [];
      return here.length > 0 ? here : list;
    };
    const nick = nicknamed(said);
    if (nick) return nick;
    // A shortened first name is settled before the looser matching below can take it for someone else.
    const short = onTeam(shortened(said));
    if (short.length === 1 && exact(said).length === 0) return short[0];

    const found = resolvePlayer(name, league, team);
    if (found.status === 'unknown') {
      throw new Unclear(`I couldn't find a player called "${name}". Who did you mean?`, name);
    }
    if (found.status === 'ambiguous') {
      throw whichOf(name, found.candidates.map((c) => c.player.name));
    }
    // Heard, not spelled: if it is as close to another player's name, it could be either. "Jaylen Williams"
    // with Jalen and Jaylin on one team is a question, not a guess.
    const spelled = exact(said).some((m) => m.player.id === found.match.player.id);
    if (!spelled && said.length >= 2) {
      let alike = onTeam(heardAs(said));
      // Of names that sound as close, the one with more of its words said exactly is the one meant:
      // "Nicola Jovic" is Nikola Jovic, not Nikola Jokic.
      const exactWords = (m: Known) => said.filter((word, i) => word === m.words[i]).length;
      const most = Math.max(0, ...alike.map(exactWords));
      if (alike.filter((m) => exactWords(m) === most).length === 1) alike = alike.filter((m) => exactWords(m) === most);
      if (alike.length === 1) return { teamId: alike[0].teamId, player: alike[0].player };
      if (alike.length > 1 && alike.some((m) => m.player.id === found.match.player.id)) {
        throw whichOf(name, alike.map((m) => m.player.name));
      }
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
    if (words.length < 2 || known(name) || nicknamed(wordsOf(name)) || shortened(wordsOf(name)).length > 0) return [name];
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

  /**
   * The looser reading (see the note by the word lists above). Players only:
   * a pick or cash has no roster to say whose it is, so those sentences keep
   * to the fixed phrasings.
   */
  /** Stands for "LA" said alone, until the rest of the sentence says Lakers or Clippers. */
  const LA = 'LA?';
  const loose = (t: string): Transfer[] => {
    if (/\b(?:picks?|first|1st|firsts|seconds?|2nd|rounder|cash|dollars?)\b|\$/.test(t)) throw new Unclear(HELP);
    const words = t
      .replace(/\.(?!\d)|;/g, ' | ')
      .split(/\s+/)
      .map((w) => (w === '|' || w === ',' ? w : normalize(w)))
      .filter(Boolean);

    type Item =
      | { kind: 'team'; id: TeamId }
      | { kind: 'name'; text: string }
      | { kind: 'word'; text: string }
      | { kind: 'break' };
    const items: Item[] = [];
    for (let i = 0; i < words.length; ) {
      if (words[i] === '|') {
        items.push({ kind: 'break' });
        i++;
        continue;
      }
      // A comma ends a run of names ("Durant, Green") without ending the thought.
      if (words[i] === ',') {
        items.push({ kind: 'word', text: ',' });
        i++;
        continue;
      }
      // The longest run of words that names a team: "golden state warriors", "new orleans", "bucks".
      let team: { id: TeamId; length: number } | undefined;
      for (let n = Math.min(3, words.length - i); n >= 1 && !team; n--) {
        const chunk = words.slice(i, i + n);
        if (chunk.includes('|') || chunk.includes(',')) continue;
        const text = chunk.join(' ');
        const id = resolveTeam(text);
        const abbreviation = n === 1 && text.length <= 3;
        if (id && (!abbreviation || SPOKEN_ABBREVIATIONS.has(text))) team = { id, length: n };
      }
      if (team && team.length === 1 && exact([words[i]]).length > 0) {
        // A word that is a team and a player both, like Washington: a player when he is the one going somewhere.
        // After "to" or "from" it is the place; otherwise he is the one being sent.
        const previous = words[i - 1] === 'the' ? (words[i - 2] ?? '') : (words[i - 1] ?? '');
        const next = words[i + 1] ?? '';
        const place = TO_WORDS.has(previous) || FROM_WORDS.has(previous) || previous === 'in';
        if (!place && (TO_WORDS.has(next) || FOR_WORDS.has(next) || ['goes', 'heads', 'lands', 'ends', 'and', ','].includes(next))) team = undefined;
      }
      if (team) {
        items.push({ kind: 'team', id: team.id });
        i += team.length;
        continue;
      }
      // "LA" and "Los Angeles" alone are two teams; which one is settled below.
      if (words[i] === 'la' || (words[i] === 'los' && words[i + 1] === 'angeles')) {
        items.push({ kind: 'team', id: LA });
        i += words[i] === 'la' ? 1 : 2;
        continue;
      }
      const word = words[i++];
      if (SUFFIX_WORDS.has(word)) continue;
      const known =
        TO_WORDS.has(word) || FROM_WORDS.has(word) || FOR_WORDS.has(word) || GET_WORDS.has(word) || SEND_WORDS.has(word) || PLAIN_WORDS.has(word);
      const last = items[items.length - 1];
      if (known) items.push({ kind: 'word', text: word });
      else if (last?.kind === 'name') last.text += ` ${word}`;
      else items.push({ kind: 'name', text: word });
    }

    const cue = items.some(
      (item) => item.kind === 'word' && (TO_WORDS.has(item.text) || FOR_WORDS.has(item.text) || GET_WORDS.has(item.text) || SEND_WORDS.has(item.text)),
    );
    if (!cue) throw new Unclear(HELP);

    // ---- Who is meant by each run of name words ----
    //
    // Stricter than the name slots of the fixed phrasings, because here a word is only taken
    // for a name by being nothing else. One unknown word is a player only if it is exactly part
    // of his name (or his nickname or initials): "turns" must not become Terance. Two or more
    // may be a shortened or misheard full name, if only one player fits.
    const namesIn = (run: string): string[] => {
      const said = wordsOf(run);
      // A run that is one player as it stands is not cut up: "nic batum" is not Nic Claxton and Batum.
      if (exact(said).length > 0 || shortened(said).length > 0 || heardAs(said).length > 0) return [run];
      return splitRun(run);
    };
    const names = items.flatMap((item) => (item.kind === 'name' ? namesIn(item.text) : []));

    // The teams the sentence is about: the ones it names, and those of players it names beyond doubt.
    const mentioned = new Set<TeamId>(items.flatMap((item) => (item.kind === 'team' && item.id !== LA ? [item.id] : [])));
    const about = new Set<TeamId>(mentioned);
    for (const name of names) {
      const only = exact(wordsOf(name));
      if (only.length === 1) about.add(only[0].teamId);
    }
    // "LA" is whichever of the two the sentence is otherwise about, if it is about only one.
    if (items.some((item) => item.kind === 'team' && item.id === LA)) {
      const which = (['LAL', 'LAC'] as TeamId[]).filter((id) => about.has(id));
      if (which.length !== 1) throw new Unclear('Did you mean the Lakers or the Clippers?');
      for (const item of items) if (item.kind === 'team' && item.id === LA) item.id = which[0];
      mentioned.add(which[0]);
    }

    const settle = (name: string): { id: string; team: TeamId } => {
      const said = wordsOf(name);
      const unknown = () => new Unclear(`I couldn't find a player called "${name}". Who did you mean?`, name);
      const which = (among: Known[]) => whichOf(name, among.map((c) => c.player.name));
      const chosen = (m: Known) => ({ id: m.player.id, team: m.teamId });

      for (const candidates of [exact(said), shortened(said)]) {
        if (candidates.length === 0) continue;
        if (candidates.length === 1) return chosen(candidates[0]);
        // A name several players share: the one on a team this sentence is about.
        const here = candidates.filter((c) => about.has(c.teamId));
        if (here.length === 1) return chosen(here[0]);
        if (here.length > 1) throw which(here);
        // None of them is: the one fans mean by that name alone, if there is such a one.
        const famous = resolvePlayer(name, league);
        const pick = famous.status === 'found' ? candidates.find((c) => c.player.id === famous.match.player.id) : undefined;
        if (pick) return chosen(pick);
        throw which(candidates);
      }

      // A misheard full name: every word close to its counterpart, and only one player it could be.
      const close = heardAs(said);
      if (close.length === 1) return chosen(close[0]);
      if (close.length > 1) {
        const here = close.filter((c) => about.has(c.teamId));
        throw which(here.length > 1 ? here : close);
      }
      throw unknown();
    };

    interface Moving {
      id: string;
      team: TeamId;
      to?: TeamId;
    }
    const moving: Moving[] = [];
    /** Players named but not yet given somewhere to go. */
    let waiting: Moving[] = [];
    /** The team a "<team> gets" is filling, and the team a "<team> sends" is emptying. */
    let receiver: TeamId | undefined;
    let sender: TeamId | undefined;
    let from: TeamId | undefined;
    /** After "for": where what comes back goes, when the sentence has said. */
    let returning = false;
    /** The team the players last sent somewhere came from: what is given "for" them goes back there. */
    let lastOrigin: TeamId | undefined;

    const place = (player: Moving, to: TeamId | undefined) => {
      // Nobody is traded to the team he is already on: that wasn't what was meant, so he waits for a clearer word.
      if (to && to !== player.team) player.to = to;
      else waiting.push(player);
    };
    const meet = (found: { id: string; team: TeamId }) => {
      const before = moving.find((m) => m.id === found.id);
      if (before) return; // Named twice: the first mention stands.
      const player: Moving = { ...found };
      moving.push(player);
      if (returning) place(player, sender ?? from ?? lastOrigin);
      else place(player, receiver);
    };

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'break') {
        receiver = sender = from = undefined;
        returning = false;
        continue;
      }
      if (item.kind === 'name') {
        for (const name of namesIn(item.text)) meet(settle(name));
        continue;
      }
      if (item.kind === 'team') {
        // What the team is doing in the sentence is told by the words around it.
        let before = i - 1;
        while (before >= 0 && items[before].kind === 'word' && (items[before] as { text: string }).text === 'the') before--;
        const lead = before >= 0 && items[before].kind === 'word' ? (items[before] as { text: string }).text : '';
        const arriving = lead === 'in' && items.slice(Math.max(0, before - 3), before).some((x) => x.kind === 'word' && ARRIVE_WORDS.has(x.text));
        if (TO_WORDS.has(lead) || arriving) {
          const group = waiting;
          waiting = [];
          if (new Set(group.map((p) => p.team)).size > 1) {
            throw new Unclear('Those players are on different teams. Tell me which team sends what.');
          }
          for (const player of group) place(player, item.id);
          const origins = new Set(group.filter((p) => p.to).map((p) => p.team));
          if (origins.size === 1) lastOrigin = [...origins][0];
          if (!returning) receiver = undefined;
          continue;
        }
        if (FROM_WORDS.has(lead)) {
          from = item.id;
          continue;
        }
        // "<team> gets" and "<team> sends": the verb within a word or two after the name.
        const after = items.slice(i + 1, i + 4);
        const verb = after.find((x) => x.kind !== 'word' || GET_WORDS.has(x.text) || SEND_WORDS.has(x.text));
        if (verb?.kind === 'word' && GET_WORDS.has(verb.text)) {
          receiver = item.id;
          sender = from = undefined;
          returning = false;
        } else if (verb?.kind === 'word' && SEND_WORDS.has(verb.text)) {
          sender = item.id;
          receiver = from = undefined;
          returning = false;
        }
        continue;
      }
      // A plain word.
      if (FOR_WORDS.has(item.text)) {
        // What follows is the other side of the exchange.
        const origins = new Set(moving.filter((p) => p.to).map((p) => p.team));
        if (!lastOrigin && origins.size === 1) lastOrigin = [...origins][0];
        returning = true;
        receiver = undefined;
      } else if (GET_WORDS.has(item.text) && sender && !receiver) {
        // "The Lakers send X to Utah and get Y": the team that was sending is now receiving.
        const previous = items[i - 1];
        if (previous?.kind !== 'name') {
          receiver = sender;
          returning = false;
        }
      }
    }

    if (moving.length === 0) throw new Unclear(HELP);
    // With two teams in the trade, a player with nowhere said to go is going to the other one.
    const teams = new Set<TeamId>([...mentioned, ...moving.flatMap((m) => (m.to ? [m.team, m.to] : [m.team]))]);
    for (const player of moving) {
      if (player.to) continue;
      const others = [...teams].filter((team) => team !== player.team);
      if (others.length !== 1) {
        const name = league.teams[player.team]?.roster.find((p) => p.id === player.id)?.name ?? player.id;
        throw new Unclear(`Which team is ${name} going to?`);
      }
      player.to = others[0];
    }
    return moving.map((m) => transfer({ kind: 'player', name: m.id }, m.team, m.to!));
  };

  /**
   * A trade said from scratch. The looser reading goes first: it answers only when it has placed every
   * word, so what it returns can be trusted. When it is in doubt about who or where, that doubt is the
   * question. When it meets a word it doesn't know, or the trade has picks or cash in it, the fixed
   * phrasings have their say, as they always did.
   */
  const fresh = (t: string): Transfer[] => {
    let doubt: Unclear;
    try {
      return loose(t);
    } catch (e) {
      if (!(e instanceof Unclear)) throw e;
      doubt = e;
    }
    if (doubt.message !== HELP && !doubt.unknown) throw doubt;
    try {
      return parseAll(t);
    } catch (e) {
      if (!(e instanceof Unclear)) throw e;
      if (e.message === HELP && doubt.message !== HELP) throw doubt;
      // Both stopped at a name, and the looser reading's is the smaller part of the other's: it had
      // already set aside the teams and ordinary words around it, so its question is the sharper one.
      if (doubt.unknown && e.unknown && e.unknown !== doubt.unknown && e.unknown.includes(doubt.unknown)) throw doubt;
      throw e;
    }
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
  if (base.length === 0) return fresh(text);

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
  return fresh(text);
}
