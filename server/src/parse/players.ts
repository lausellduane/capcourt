import type { League, Player, TeamId } from '../types.ts';
import { normalize } from './teams.ts';

export interface PlayerMatch {
  teamId: TeamId;
  player: Player;
}

export type PlayerResolution =
  | { status: 'found'; match: PlayerMatch }
  | { status: 'ambiguous'; candidates: PlayerMatch[] }
  | { status: 'unknown' };

export function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(
        prev[j] + 1,
        row[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = row;
  }
  return prev[b.length];
}

/** Speech-to-text slips are usually a letter or two; allow more on longer names. */
const closeEnough = (a: string, b: string) =>
  editDistance(a, b) <= Math.max(1, Math.floor(Math.max(a.length, b.length) / 5));

const SOUND_GROUPS: [string, string][] = [
  ['bfpv', '1'],
  ['cgjkqsxz', '2'],
  ['dt', '3'],
  ['l', '4'],
  ['mn', '5'],
  ['r', '6'],
];

/**
 * A Soundex-style code for how a word sounds: consonants that are easily
 * confused share a digit (b/v/p/f, c/k/g/s…), vowels and spaces are dropped,
 * and repeats collapse. "kleber" and "cleaver" both give "2416".
 */
export function soundCode(word: string): string {
  let code = '';
  let last = '';
  for (const ch of word) {
    const digit = SOUND_GROUPS.find(([letters]) => letters.includes(ch))?.[1] ?? '';
    if (digit && digit !== last) {
      code += digit;
      last = digit;
    }
  }
  return code;
}

/** How many times the next candidate's salary a player must earn to win a shared name outright. */
const STAR_RATIO = 3;

/**
 * Finds the player a spoken name refers to. Tries, in order: exact id, exact
 * full name, a single word of the name ("Luka", "Davis"), then near-misses.
 * `fromTeam` narrows the result when more than one player matches.
 */
export function resolvePlayer(spoken: string, league: League, fromTeam?: TeamId): PlayerResolution {
  const all: PlayerMatch[] = Object.values(league.teams).flatMap((team) =>
    team.roster.map((player) => ({ teamId: team.id, player })),
  );
  const key = normalize(spoken);
  if (!key) return { status: 'unknown' };
  // "a d" and "add" both become "ad".
  const squeezed = key.replace(/ /g, '').replace(/(.)\1+/g, '$1');

  const nearMiss = (m: PlayerMatch) => closeEnough(normalize(m.player.name), key);
  const tiers: ((m: PlayerMatch) => boolean)[] = [
    (m) => m.player.id === spoken.trim() || normalize(m.player.id) === key,
    (m) => normalize(m.player.name) === key,
    // Part of the name: "Luka", "Davis", "Hood-Schifino".
    (m) => ` ${normalize(m.player.name)} `.includes(` ${key} `),
    // Nicknames from the data: "the Brow".
    (m) =>
      (m.player.aliases ?? []).some((a) => normalize(a).replace(/^the /, '') === key.replace(/^the /, '')),
    // Initials: "AD", "JHS" — also as recognizers hear them: "A D", "ADD".
    (m) => {
      const initials = normalize(m.player.name)
        .split(' ')
        .map((part) => part[0])
        .join('');
      return initials.length >= 2 && (initials === key || initials === squeezed);
    },
    nearMiss,
    // Each spoken word is a near-miss of the matching word: "Luca Donchich".
    (m) => {
      const parts = normalize(m.player.name).split(' ');
      const words = key.split(' ');
      return (
        words.length > 1 &&
        words.length === parts.length &&
        words.every(
          (w, i) => editDistance(w, parts[i]) <= Math.max(1, Math.floor(Math.max(w.length, parts[i].length) / 4)),
        )
      );
    },
    (m) => normalize(m.player.name).split(' ').some((part) => part.length > 3 && closeEnough(part, key)),
    // Sounds the same, spelled differently: "Cleaver" for Kleber. This is what
    // catches accents and foreign names the recognizer turns into English words.
    (m) => {
      const parts = normalize(m.player.name).split(' ');
      const words = key.split(' ');
      // Same kinds of consonant in the same order, and mostly the same letters: without the second
      // test an everyday word passes for a name ("tomorrow" has DeMar's consonants).
      const alike = (a: string, b: string) =>
        soundCode(a).length >= 3 &&
        soundCode(a) === soundCode(b) &&
        1 - editDistance(a, b) / Math.max(a.length, b.length) >= 0.4;
      return words.length === 1
        ? parts.some((part) => alike(part, key))
        : words.length === parts.length && words.every((w, i) => w === parts[i] || alike(w, parts[i]));
    },
    // The whole name run together, for names the recognizer split oddly: "Luca Don Chick".
    // The sound code keeps only kinds of consonant, so two quite different names can share one
    // ("Gente Mary" and Cam Whitmore): the letters have to be mostly the same as well.
    (m) => {
      const code = soundCode(key);
      const name = normalize(m.player.name);
      if (code.length < 4 || code !== soundCode(name)) return false;
      const [a, b] = [key.replace(/ /g, ''), name.replace(/ /g, '')];
      return 1 - editDistance(a, b) / Math.max(a.length, b.length) >= 0.45;
    },
  ];

  for (const matches of tiers) {
    let candidates = all.filter(matches);
    if (matches === nearMiss && candidates.length > 1) {
      // "Jovich" is one letter from Jovic and two from Jokic: the nearest spelling wins.
      const distance = (m: PlayerMatch) => editDistance(normalize(m.player.name), key);
      const nearest = Math.min(...candidates.map(distance));
      candidates = candidates.filter((c) => distance(c) === nearest);
    }
    if (candidates.length > 1 && fromTeam) {
      const onTeam = candidates.filter((c) => c.teamId === fromTeam);
      if (onTeam.length > 0) candidates = onTeam;
    }
    if (candidates.length > 1) {
      // "Luka" is Doncic, not the other Luka on a minimum deal: when one
      // candidate is paid far more than the rest, he is the one fans mean.
      const bySalary = [...candidates].sort((a, b) => b.player.salary - a.player.salary);
      if (bySalary[0].player.salary >= STAR_RATIO * bySalary[1].player.salary) candidates = [bySalary[0]];
    }
    if (candidates.length === 1) return { status: 'found', match: candidates[0] };
    if (candidates.length > 1) return { status: 'ambiguous', candidates };
  }
  return { status: 'unknown' };
}
