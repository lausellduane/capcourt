/**
 * The names things are stored under on the device. They began with the app's
 * first name; this moves what an existing install has to the new names, once,
 * so a saved trade, a setting or a streak isn't lost to a rename.
 *
 * Kept free of anything from the phone or the browser, so it can be tested
 * as it is.
 */

/** What every key began with before the app was called Cap Court. */
export const OLD_PREFIX = 'trademic.';
export const PREFIX = 'capcourt.';

/** The part of the device's storage the move needs. */
export interface KeyStore {
  getAllKeys(): Promise<readonly string[]>;
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<unknown>;
  removeItem(key: string): Promise<unknown>;
}

/**
 * Moves every value under an old name to its new name and removes the old
 * one. A new name that already holds something is left as it is: it is the
 * more recent. Returns how many values were moved.
 *
 * An old value is removed only once the new one is written, so a failure
 * part-way leaves it where it was, to be moved the next time the app opens.
 */
export async function migrateKeys(store: KeyStore): Promise<number> {
  let keys: readonly string[];
  try {
    keys = await store.getAllKeys();
  } catch {
    return 0;
  }
  let moved = 0;
  for (const old of keys) {
    if (!old.startsWith(OLD_PREFIX)) continue;
    const next = PREFIX + old.slice(OLD_PREFIX.length);
    try {
      const value = await store.getItem(old);
      if (value !== null && (await store.getItem(next)) === null) {
        await store.setItem(next, value);
        moved++;
      }
      await store.removeItem(old);
    } catch {
      // Left under its old name; the next start tries again.
    }
  }
  return moved;
}
