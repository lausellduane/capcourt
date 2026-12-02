/**
 * The leaderboards: who has joined, under what name, and each player's best
 * on each board. Kept in one SQLite file. A player is known only by a
 * random id their app made up and the name they chose; nothing else about
 * them is stored, and leaving deletes all of it.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BOARDS, TITLE_MOST, boardKind } from './boardTypes.ts';
import type { BoardRow, BoardView } from './boardTypes.ts';
import { dailyChallenge, meetsChallenge } from './daily.ts';
import { validateTrade } from './engine/validate.ts';
import { LEVELS } from './levels.ts';
import type { League, TradeProposal } from './types.ts';

/** A request the app got wrong, as against the server failing: told to the player as it is. */
export class BoardError extends Error {}

const ID = /^[A-Za-z0-9-]{16,64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const NAME_MIN = 3;
export const NAME_MAX = 16;
const ROWS = 20;

/** A name as it will be shown: trimmed, single spaces, and only letters, digits, spaces, dashes and underscores. */
export function cleanName(name: unknown): string {
  if (typeof name !== 'string') throw new BoardError('Pick a name.');
  const clean = name.replace(/\s+/g, ' ').trim();
  if (clean.length < NAME_MIN || clean.length > NAME_MAX) {
    throw new BoardError(`A name is ${NAME_MIN} to ${NAME_MAX} characters.`);
  }
  if (!/^[\p{L}\p{N} _-]+$/u.test(clean)) throw new BoardError('A name can have letters, numbers, spaces, dashes and underscores.');
  return clean;
}

/** The key a board is stored under: the kind, and the level or the day where there is one. */
function boardKey(board: string, level?: string | null, date?: string | null): string {
  const kind = boardKind(board);
  if (!kind) throw new BoardError('There is no such board.');
  if (kind.id === 'daily') {
    if (!date || !DATE.test(date)) throw new BoardError('That board needs a date.');
    return `daily:${date}`;
  }
  if (!kind.byLevel) return kind.id;
  if (!LEVELS.some((option) => option.id === level)) throw new BoardError('That board needs a level.');
  return `${kind.id}:${level}`;
}

export function openBoard(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      joined TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS scores (
      board TEXT NOT NULL,
      player TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      value INTEGER NOT NULL,
      at TEXT NOT NULL,
      PRIMARY KEY (board, player)
    );
    CREATE INDEX IF NOT EXISTS scores_by_board ON scores (board, value);
  `);
  db.exec('PRAGMA foreign_keys = ON');
  // Job titles came after the first boards did.
  const columns = db.prepare('PRAGMA table_info(players)').all() as { name: string }[];
  if (!columns.some((column) => column.name === 'title')) {
    db.exec('ALTER TABLE players ADD COLUMN title INTEGER NOT NULL DEFAULT 0');
  }

  const now = () => new Date().toISOString();
  const playerOf = (id: unknown) => {
    if (typeof id !== 'string' || !ID.test(id)) throw new BoardError('That is not a player this app knows.');
    return db.prepare('SELECT id, name FROM players WHERE id = ?').get(id) as { id: string; name: string } | undefined;
  };
  const joined = (id: unknown) => {
    const player = playerOf(id);
    if (!player) throw new BoardError('Join the leaderboard first.');
    return player;
  };

  /** Keeps a score if it is the player's best on that board. Returns whether it was. */
  const keep = (key: string, player: string, value: number, lowerIsBetter: boolean): boolean => {
    const had = db.prepare('SELECT value FROM scores WHERE board = ? AND player = ?').get(key, player) as
      | { value: number }
      | undefined;
    if (had && (lowerIsBetter ? value >= had.value : value <= had.value)) return false;
    db.prepare(
      'INSERT INTO scores (board, player, value, at) VALUES (?, ?, ?, ?) ON CONFLICT (board, player) DO UPDATE SET value = excluded.value, at = excluded.at',
    ).run(key, player, value, now());
    return true;
  };

  return {
    /** Joins, or changes the name of a player already in. */
    join(id: unknown, name: unknown): { name: string } {
      const clean = cleanName(name);
      if (typeof id !== 'string' || !ID.test(id)) throw new BoardError('That is not a player this app knows.');
      db.prepare(
        'INSERT INTO players (id, name, joined) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name',
      ).run(id, clean, now());
      return { name: clean };
    },

    /** The player's job title in the app, taken on trust like the scores: it only decorates the name. */
    title(id: unknown, title: unknown): { title: number } {
      const player = joined(id);
      if (typeof title !== 'number' || !Number.isInteger(title) || title < 0 || title > TITLE_MOST) {
        throw new BoardError('That is not a title this app gives.');
      }
      db.prepare('UPDATE players SET title = ? WHERE id = ?').run(title, player.id);
      return { title };
    },

    /** Takes a player off every board and forgets them. */
    leave(id: unknown): void {
      if (typeof id !== 'string' || !ID.test(id)) return;
      db.prepare('DELETE FROM scores WHERE player = ?').run(id);
      db.prepare('DELETE FROM players WHERE id = ?').run(id);
    },

    /**
     * A best the app reports. The server can't replay these games, so the
     * number is taken on trust, within what the game could give.
     */
    report(id: unknown, board: unknown, level: unknown, value: unknown): { kept: boolean } {
      const player = joined(id);
      const kind = typeof board === 'string' ? boardKind(board) : undefined;
      if (!kind || kind.id === 'daily' || kind.id === 'dailySolved') throw new BoardError('There is no such board.');
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > kind.most) {
        throw new BoardError('That is not a score this game gives.');
      }
      const key = boardKey(kind.id, typeof level === 'string' ? level : null);
      return { kept: keep(key, player.id, value, Boolean(kind.lowerIsBetter)) };
    },

    /**
     * A day's challenge solved. The trade is checked here, so only a real
     * solution counts; the number of tries is the app's word.
     */
    solveDaily(id: unknown, date: unknown, proposal: unknown, tries: unknown, league: League): { kept: boolean } {
      const player = joined(id);
      if (typeof date !== 'string' || !DATE.test(date)) throw new BoardError('That board needs a date.');
      // A day or so either side of the server's own date, for players in other time zones.
      if (Math.abs(Date.parse(date) - Date.now()) > 2 * 86_400_000) throw new BoardError("That isn't today's challenge.");
      if (typeof tries !== 'number' || !Number.isInteger(tries) || tries < 1 || tries > 99) {
        throw new BoardError('That is not a number of tries.');
      }
      const trade = proposal as TradeProposal;
      if (!trade || !Array.isArray(trade.transfers) || trade.transfers.length > 40) throw new BoardError('That is not a trade.');
      const { challenge } = dailyChallenge(league, date);
      if (!meetsChallenge(trade, challenge) || !validateTrade({ ...trade, date }, league).valid) {
        throw new BoardError("That trade doesn't solve the day's challenge.");
      }
      const first = !db.prepare('SELECT 1 FROM scores WHERE board = ? AND player = ?').get(`daily:${date}`, player.id);
      const kept = keep(`daily:${date}`, player.id, tries, true);
      if (first) {
        const days = db.prepare("SELECT COUNT(*) AS n FROM scores WHERE player = ? AND board LIKE 'daily:%'").get(player.id) as { n: number };
        keep('dailySolved', player.id, days.n, false);
      }
      return { kept };
    },

    /** A board's best, and where the player asking stands on it. */
    view(board: unknown, level: unknown, date: unknown, asking?: unknown): BoardView {
      const kind = typeof board === 'string' ? boardKind(board) : undefined;
      if (!kind) throw new BoardError('There is no such board.');
      const key = boardKey(kind.id, typeof level === 'string' ? level : null, typeof date === 'string' ? date : null);
      const me = typeof asking === 'string' && ID.test(asking) ? asking : '';
      // Best first; level on that, whoever got there first.
      const order = kind.lowerIsBetter ? 's.value ASC, s.at ASC, s.rowid ASC' : 's.value DESC, s.at ASC, s.rowid ASC';
      const rows = db
        .prepare(`SELECT s.player, p.name, p.title, s.value FROM scores s JOIN players p ON p.id = s.player WHERE s.board = ? ORDER BY ${order}`)
        .all(key) as { player: string; name: string; title: number; value: number }[];
      const ranked: (BoardRow & { player: string })[] = rows.map((row, i) => ({
        rank: i + 1,
        name: row.name,
        title: row.title,
        value: row.value,
        you: row.player === me,
        player: row.player,
      }));
      // Players level on score share a rank.
      for (let i = 1; i < ranked.length; i++) if (ranked[i].value === ranked[i - 1].value) ranked[i].rank = ranked[i - 1].rank;
      const strip = ({ player: _player, ...row }: BoardRow & { player: string }): BoardRow => row;
      const mine = ranked.find((row) => row.you);
      return {
        top: ranked.slice(0, ROWS).map(strip),
        you: mine && ranked.indexOf(mine) >= ROWS ? strip(mine) : undefined,
        players: ranked.length,
      };
    },

    close: () => db.close(),
  };
}

export type Board = ReturnType<typeof openBoard>;
export { BOARDS };
