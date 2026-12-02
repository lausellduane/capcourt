/**
 * This device's place on the leaderboards: a random id made up here, and
 * the name the player chose. Until a name is chosen nothing is sent; after
 * that, only the name and best scores are.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { track } from './analytics';
import { boardDaily, boardJoin, boardLeave, boardScore, boardTitle } from './api';
import type { TradeProposal } from './api';

interface Identity {
  /** Stands for this device on the server. Never shown, and not tied to anything else about the player. */
  id: string;
  /** The name on the boards, or null while the player hasn't joined. */
  name: string | null;
}

const STORAGE_KEY = 'trademic.board.v1';

function newId(): string {
  const bytes = new Uint8Array(16);
  const random = (globalThis as { crypto?: { getRandomValues?: (array: Uint8Array) => void } }).crypto;
  if (random?.getRandomValues) random.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

let identity: Identity = { id: newId(), name: null };
let loaded = false;
const listeners = new Set<() => void>();
const changed = (next: Identity) => {
  identity = next;
  for (const listener of listeners) listener();
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
};

const stored = AsyncStorage.getItem(STORAGE_KEY)
  .then((text) => {
    if (text) identity = { ...identity, ...(JSON.parse(text) as Partial<Identity>) };
  })
  .catch(() => {})
  .finally(() => {
    loaded = true;
    for (const listener of listeners) listener();
  });

/** Joins the leaderboards under a name, or changes it. Throws with the server's reason if the name won't do. */
export async function joinBoard(name: string): Promise<void> {
  await stored;
  const renaming = identity.name !== null;
  const result = await boardJoin(identity.id, name);
  changed({ ...identity, name: result.name });
  // That someone joined. Not the name, and not the id the leaderboard knows them by.
  track(renaming ? 'leaderboard_renamed' : 'leaderboard_joined');
}

/** Leaves: the server deletes the name and every score, and this device stops reporting. */
export async function leaveBoard(): Promise<void> {
  await stored;
  await boardLeave(identity.id);
  // A fresh id, so nothing links a later return to what was deleted.
  changed({ id: newId(), name: null });
  track('leaderboard_left');
}

/** The id to ask the server with, so it can mark this player's own row. Empty until the player has joined. */
export const boardPlayer = () => (identity.name ? identity.id : '');

/**
 * Tells the server a best score, if the player has joined. Sent and
 * forgotten: a game never waits on it, and a failure costs only the row.
 */
export function report(board: string, level: string | null, value: number): void {
  if (!identity.name || value < 1) return;
  void boardScore(identity.id, board, level, value).catch(() => {});
}

/** Tells the server a day's challenge was solved, with the trade that did it, which the server checks. */
export function reportDaily(date: string, proposal: TradeProposal, tries: number): void {
  if (!identity.name) return;
  void boardDaily(identity.id, date, proposal, tries).catch(() => {});
}

/** Tells the server the player's job title, as its place on the ladder, to show beside their name. */
export function reportTitle(title: number): void {
  void stored
    .then(() => (identity.name ? boardTitle(identity.id, title) : undefined))
    .catch(() => {});
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The name on the boards (null if not joined), and whether the stored choice has been read yet. */
export function useBoardName() {
  const current = useSyncExternalStore(
    subscribe,
    () => identity,
    () => identity,
  );
  return { name: current.name, loaded };
}
