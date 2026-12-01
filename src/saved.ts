import { track } from './analytics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { validate } from './api';
import type { Evaluation, TradeLeg, TradeProposal, ValidationResult } from './api';

/** A trade the user chose to keep. Stored on the device only. */
export interface SavedTrade {
  id: string;
  /** When it was saved, as an ISO timestamp. */
  savedAt: string;
  proposal: TradeProposal;
  /** The trade as it was shown when saved. */
  trade: TradeLeg[];
  /** Always true for new saves: only legal trades are saved. Opening one checks it again. */
  valid: boolean;
  /** Each team's payroll against the cap lines, as it stood when saved. Missing on older saves until filled in. */
  cap?: CapSnapshot;
}

export type CapSnapshot = Pick<ValidationResult, 'teams' | 'lines'>;

const snapshot = (result: ValidationResult): CapSnapshot | undefined =>
  result.lines && result.teams.length > 0 ? { teams: result.teams, lines: result.lines } : undefined;

const STORAGE_KEY = 'trademic.saved-trades.v1';

let trades: SavedTrade[] = [];
const listeners = new Set<() => void>();

const changed = (next: SavedTrade[], persist = true) => {
  trades = next;
  for (const listener of listeners) listener();
  if (persist) void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
};

void AsyncStorage.getItem(STORAGE_KEY)
  .then((stored) => {
    const parsed: unknown = stored ? JSON.parse(stored) : [];
    // Anything saved before the stored list finished loading stays on top.
    if (Array.isArray(parsed)) {
      const fresh = new Set(trades.map((t) => t.id));
      changed([...trades, ...(parsed as SavedTrade[]).filter((t) => !fresh.has(t.id))], trades.length > 0);
    }
  })
  .catch(() => {});

/** The same trade whatever order its parts were said in. */
export const keyOf = (proposal: TradeProposal) =>
  proposal.transfers
    .map((t) => `${t.from}>${t.to}:${JSON.stringify(t.asset)}`)
    .sort()
    .join('|');

export const findSaved = (proposal: TradeProposal, list: SavedTrade[] = trades) => {
  const key = keyOf(proposal);
  return list.find((t) => keyOf(t.proposal) === key);
};

/** Saves a legal trade, newest first. Saving the same trade twice keeps one copy. */
export function saveTrade(evaluation: Evaluation): void {
  track('trade_saved');
  // Only trades that pass the check are worth keeping.
  if (!evaluation.result.valid || findSaved(evaluation.proposal)) return;
  const now = new Date();
  changed([
    {
      id: `${now.getTime()}-${Math.round(Math.random() * 1e6)}`,
      savedAt: now.toISOString(),
      proposal: evaluation.proposal,
      trade: evaluation.trade,
      valid: evaluation.result.valid,
      cap: snapshot(evaluation.result),
    },
    ...trades,
  ]);
}

let filling = false;

/**
 * Trades saved before the cap picture existed have none: this asks the server
 * for each one's and keeps it. Quietly does nothing if the server is away.
 */
export async function fillCapPictures(): Promise<void> {
  if (filling) return;
  filling = true;
  try {
    for (const missing of trades.filter((t) => !t.cap)) {
      const cap = snapshot((await validate(missing.proposal)).result);
      if (!cap) return;
      // The list may have changed while waiting.
      changed(trades.map((t) => (t.id === missing.id ? { ...t, cap } : t)));
    }
  } catch {
    // Tried again the next time the saved trades are shown.
  } finally {
    filling = false;
  }
}

export function removeTrade(id: string): void {
  changed(trades.filter((t) => t.id !== id));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The saved trades, newest first; re-renders when they change. */
export const useSavedTrades = () =>
  useSyncExternalStore(
    subscribe,
    () => trades,
    () => trades,
  );

// ---- Opening a saved trade on the Trade tab ----

let opener: ((trade: SavedTrade) => void) | undefined;
// A trade asked for before the Trade tab has been shown for the first time.
let waiting: SavedTrade | undefined;

/** The Trade tab registers here to be handed a saved trade to open. */
export function onOpenSaved(handler: (trade: SavedTrade) => void): () => void {
  opener = handler;
  if (waiting) {
    const trade = waiting;
    waiting = undefined;
    handler(trade);
  }
  return () => {
    if (opener === handler) opener = undefined;
  };
}

export const openSaved = (trade: SavedTrade) => {
  if (opener) opener(trade);
  else waiting = trade;
};
