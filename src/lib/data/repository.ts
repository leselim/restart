// Persistence boundary. UI code never touches localStorage directly — it goes through a Repository.
// Swapping in a remote backend later means writing another Repository with the same shape.
import type { Database } from '../types';
import { emptyDatabase, parseDatabase, SCHEMA_VERSION } from './schema';

export interface StorageDriver {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LoadResult {
  db: Database;
  /** True when nothing was stored yet (first run). */
  fresh: boolean;
  /** Human-readable notes about anything that had to be repaired. */
  problems: string[];
  /** Set when older data was upgraded on load. */
  migratedFrom?: number;
}

export interface Repository {
  load(): LoadResult;
  save(db: Database): { ok: true } | { ok: false; error: string };
  exportJson(db: Database): string;
  importJson(json: string): { ok: true; db: Database; problems: string[] } | { ok: false; error: string };
  clear(): void;
}

export const STORAGE_KEY = 'restart.workspace';
const BACKUP_PREFIX = 'restart.recovered.';

export function memoryDriver(initial: Record<string, string> = {}): StorageDriver & { dump(): Record<string, string> } {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (k) => (store.has(k) ? store.get(k)! : null),
    setItem: (k, v) => void store.set(k, v),
    removeItem: (k) => void store.delete(k),
    dump: () => Object.fromEntries(store),
  };
}

export function browserDriver(): StorageDriver {
  try {
    const ls = window.localStorage;
    const probe = '__restart_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    // Private mode or blocked storage: fall back to memory so the app still works this session.
    return memoryDriver();
  }
}

export function createRepository(driver: StorageDriver, now: () => Date = () => new Date()): Repository {
  return {
    load() {
      const raw = driver.getItem(STORAGE_KEY);
      if (raw === null) return { db: emptyDatabase(now()), fresh: true, problems: [] };
      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        // Keep the unreadable copy so nothing is silently destroyed.
        driver.setItem(BACKUP_PREFIX + now().getTime(), raw);
        return {
          db: emptyDatabase(now()),
          fresh: true,
          problems: ['Saved data could not be read. A copy was kept in browser storage and a fresh workspace was started.'],
        };
      }
      const { db, problems } = parseDatabase(json, now());
      if (problems.length) driver.setItem(BACKUP_PREFIX + now().getTime(), raw);
      const storedVersion = (json as { version?: unknown } | null)?.version;
      const upgraded = typeof storedVersion === 'number' ? storedVersion < SCHEMA_VERSION : true;
      const migratedFrom = upgraded ? (typeof storedVersion === 'number' ? storedVersion : 0) : undefined;
      if (migratedFrom !== undefined) {
        // Keep the original, untouched, before the upgraded copy is ever written over it.
        const key = `restart.premigration.v${migratedFrom}`;
        if (driver.getItem(key) === null) driver.setItem(key, raw);
      }
      return { db, fresh: false, problems, migratedFrom };
    },

    save(db) {
      try {
        driver.setItem(STORAGE_KEY, JSON.stringify({ ...db, version: SCHEMA_VERSION }));
        return { ok: true };
      } catch (err) {
        const quota = err instanceof Error && /quota/i.test(err.name + err.message);
        return { ok: false, error: quota ? 'Browser storage is full. Export your data, then remove old sessions.' : 'Could not save to browser storage.' };
      }
    },

    exportJson(db) {
      return JSON.stringify({ app: 'restart', exportedAt: now().toISOString(), ...db, version: SCHEMA_VERSION }, null, 2);
    },

    importJson(text) {
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        return { ok: false, error: 'That file is not valid JSON.' };
      }
      if (!json || typeof json !== 'object' || !('preferences' in json) || !('workspaces' in json || 'courses' in json)) {
        return { ok: false, error: 'That file does not look like a RESTART export.' };
      }
      const { db, problems } = parseDatabase(json, now());
      return { ok: true, db, problems };
    },

    clear() {
      driver.removeItem(STORAGE_KEY);
    },
  };
}
