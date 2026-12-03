import { Platform } from 'react-native';
import type { BoardView } from '../server/src/boardTypes';
import type { FixPuzzle } from '../server/src/fixPuzzle';
import type { GmMission, GmProgress, GmState, WhoGuess, WhoPuzzle } from '../server/src/gamePuzzles';
import type { HigherPlayer } from '../server/src/higher';
import type { RoomBoard } from '../server/src/room';
import type { HeldPick, TeamId, TradeProposal, ValidationResult } from '../server/src/types';

export type { HeldPick, HigherPlayer, TradeProposal, ValidationResult };

// Where the Cap Court server runs. On a physical phone, set EXPO_PUBLIC_API_URL
// to your computer's address on the local network, e.g. http://192.168.1.20:8787.
// The Android emulator reaches the host machine at 10.0.2.2.
export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ??
  (Platform.OS === 'android' ? 'http://10.0.2.2:8787' : 'http://localhost:8787');

export interface TradeLeg {
  from: TeamId;
  fromName: string;
  to: TeamId;
  toName: string;
  assets: { label: string; detail?: string }[];
}

export interface Suggestion {
  description: string;
  proposal: TradeProposal;
  /** The fix as short lines, the biggest change first. Missing from an older server. */
  lines?: string[];
  /** How many other fixes make the same biggest change with different smaller ones. */
  similar?: number;
}

export interface Evaluation {
  status: 'validated';
  reply: string;
  proposal: TradeProposal;
  trade: TradeLeg[];
  result: ValidationResult;
  suggestions: Suggestion[];
  /** Set when the suggestions answer what was asked, the ways a team could take a player: how many there are. */
  ways?: number;
  /** For a legal trade, the rule that let each team do its part. Missing from an older server. */
  why?: string[];
}

/** An unanswered "who did you mean?"; sent back with the next thing the user says. */
export interface PendingQuestion {
  text: string;
  unknown: string;
  pickYear?: boolean;
  /** Whose pick the question is about, and the picks already chosen for this sentence. The server reads these back. */
  pick?: { team: TeamId; round: 1 | 2 };
  picked?: Record<string, { year: number; originalTeam?: TeamId }[]>;
}

/** A ready-made answer to a question; `say` is sent as if the user had said it. */
export interface Choice {
  label: string;
  say: string;
  detail?: string;
}

export type TurnResult =
  | { status: 'clarify'; reply: string; proposal?: TradeProposal; pending?: PendingQuestion; options?: Choice[]; choose?: number }
  | Evaluation;

async function post<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    // Without a body it is a plain GET.
    res = await fetch(
      `${API_URL}${path}`,
      body === undefined
        ? undefined
        : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    );
  } catch {
    throw new Error(`Can't reach the Cap Court server at ${API_URL}. Is it running?`);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `Server error ${res.status}`);
  // A server started before the latest code change won't send the trade breakdown.
  if (data?.status === 'validated' && !Array.isArray(data.trade)) {
    throw new Error('The Cap Court server is running an older version. Stop it and start it again.');
  }
  return data as T;
}

/** Player and team names to hint to the speech recognizer. Empty if the server can't be reached. */
export async function vocabulary(): Promise<string[]> {
  try {
    const res = await fetch(`${API_URL}/api/vocabulary`);
    const data = await res.json();
    return Array.isArray(data?.phrases) ? data.phrases : [];
  } catch {
    return [];
  }
}

/** Sends what the user said, along with the trade so far, and gets the verdict back. */
// `daily` is the day of a daily challenge still unsolved: a try at it comes back without fixes.
// `alternatives` are the speech recognizer's other guesses at the same sentence, tried when the first makes no trade.
export const talk = (
  text: string,
  currentProposal?: TradeProposal,
  pending?: PendingQuestion,
  daily?: string,
  alternatives?: string[],
) => post<TurnResult>('/api/trades/talk', { text, currentProposal, pending, daily, alternatives });

/** Validates an exact trade, e.g. one of the suggested fixes. */
export const validate = (proposal: TradeProposal, daily?: string) =>
  post<Evaluation>('/api/trades/validate', { proposal, daily });

/** The draft picks each of some teams holds, for the pick chooser. */
export const teamPicks = async (teams: TeamId[]) =>
  (await post<{ teams: Record<TeamId, HeldPick[]> }>(`/api/picks?teams=${teams.join(',')}`)).teams;

/** A made-up trade for the guessing game, with the verdict the app holds back until the guess. */
export const quiz = (level: string) => post<Evaluation & { hints?: string[] }>(`/api/quiz?level=${level}`);

/** A trade that isn't legal, for the fixing game, with what a fix has to keep. */
export type FixQuestion = Evaluation & { puzzle: FixPuzzle };
export const fixPuzzle = (level: string) => post<FixQuestion>(`/api/fix?level=${level}`);

/** A board for the Cap Room game. */
export const roomBoard = (level: string) => post<RoomBoard>(`/api/room?level=${level}`);

/** A run of players for the higher-or-lower game; `after` is the salary of the man it carries on from. */
export const higherDeck = async (level: string, after?: number) =>
  (await post<{ players: HigherPlayer[] }>(`/api/higher?level=${level}${after ? `&after=${after}` : ''}`)).players;

/** A batch of trades to call against the clock in Blitz. */
export const blitzTrades = async (level: string) =>
  (await post<{ trades: Evaluation[] }>(`/api/blitz?level=${level}`)).trades;

/** A player to name from clues. */
export const whoPuzzle = (level: string) => post<WhoPuzzle>(`/api/who?level=${level}`);
/** What the server makes of a guess at him. */
export const whoGuess = (playerId: string, text: string) => post<WhoGuess>('/api/who/guess', { playerId, text });

/** The ten trades a challenge code stands for. */
export const challengeTrades = async (level: string, seed: string, day: number) =>
  (await post<{ trades: Evaluation[] }>(`/api/challenge?level=${level}&seed=${seed}&day=${day}`)).trades;

/** GM mode: a new mission, and where its team stands at the start. */
export const gmStart = (level: string) => post<{ mission: GmMission; state: GmState }>(`/api/gm?level=${level}`);
/** Where the mission's team stands after the trades made so far. */
export const gmStateOf = (progress: GmProgress) => post<GmState>('/api/gm/state', { progress });
/** A trade that would help from here, in words, or null if none turned up. */
export const gmHint = async (progress: GmProgress) => (await post<{ hint: string | null }>('/api/gm/hint', { progress })).hint;
/** One turn of talking through a trade, checked against the league as the mission's trades have left it. */
export const gmTalk = (progress: GmProgress, text: string, currentProposal?: TradeProposal, pending?: PendingQuestion) =>
  post<TurnResult>('/api/gm/talk', { progress, text, currentProposal, pending });

// ---- Leaderboards. `player` is the random id this device made up; see board.ts. ----

export const boardJoin = (player: string, name: string) => post<{ name: string }>('/api/board/join', { player, name });
export const boardLeave = (player: string) => post<{ left: boolean }>('/api/board/leave', { player });
export const boardScore = (player: string, board: string, level: string | null, value: number) =>
  post<{ kept: boolean }>('/api/board/score', { player, board, level, value });
export const boardDaily = (player: string, date: string, proposal: TradeProposal, tries: number) =>
  post<{ kept: boolean }>('/api/board/daily', { player, date, proposal, tries });
export const boardTitle = (player: string, title: number) =>
  post<{ title: number }>('/api/board/title', { player, title });
/** A board's best. `player` may be empty; with it, the server marks that player's own row. */
export const boardView = (board: string, level: string | null, date: string | null, player: string) =>
  post<BoardView>(
    `/api/board?board=${board}${level ? `&level=${level}` : ''}${date ? `&date=${date}` : ''}${player ? `&player=${player}` : ''}`,
  );
