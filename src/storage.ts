/**
 * The device's storage, as the rest of the app uses it. Nothing is read or
 * written until what an older install kept under the app's first name has
 * been moved to the new names: see storageKeys.ts.
 */
import Native from '@react-native-async-storage/async-storage';
import { migrateKeys } from './storageKeys';

const migrated = migrateKeys(Native).catch(() => 0);

export const AsyncStorage = {
  async getItem(key: string): Promise<string | null> {
    await migrated;
    return Native.getItem(key);
  },
  async setItem(key: string, value: string): Promise<void> {
    await migrated;
    return Native.setItem(key, value);
  },
};
