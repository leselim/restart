import { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import type { Database } from './types';
import { browserDriver, createRepository, STORAGE_KEY, type Repository } from './data/repository';

type Listener = () => void;

export class Store {
  private db: Database;
  private listeners = new Set<Listener>();
  readonly repo: Repository;
  readonly fresh: boolean;
  readonly loadProblems: string[];
  /** Schema version the stored data was upgraded from on this load, if it was upgraded. */
  readonly migratedFrom?: number;
  lastSaveError: string | null = null;
  onSaveError?: (msg: string) => void;

  constructor(repo: Repository) {
    this.repo = repo;
    const { db, fresh, problems, migratedFrom } = repo.load();
    this.db = db;
    this.fresh = fresh;
    this.loadProblems = problems;
    this.migratedFrom = migratedFrom;
    // Write the upgraded copy straight away. The original was already kept by the repository.
    if (migratedFrom !== undefined) repo.save(db);
  }

  get = () => this.db;

  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  /** Apply a change, persist it, and notify subscribers. */
  update = (fn: (db: Database) => Database): Database => {
    const next = fn(this.db);
    if (next === this.db) return next;
    this.db = next;
    const res = this.repo.save(next);
    if (!res.ok) {
      this.lastSaveError = res.error;
      this.onSaveError?.(res.error);
    } else {
      this.lastSaveError = null;
    }
    this.listeners.forEach((l) => l());
    return next;
  };

  /** Replace everything (import, reset). */
  replace = (db: Database) => this.update(() => db);

  /** Pick up changes saved by another tab. */
  reload = () => {
    const { db } = this.repo.load();
    this.db = db;
    this.listeners.forEach((l) => l());
  };
}

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ store, children }: { store?: Store; children: ReactNode }) {
  const ref = useRef<Store | null>(store ?? null);
  if (!ref.current) ref.current = new Store(createRepository(browserDriver()));
  const s = ref.current;

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) s.reload();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [s]);

  return <StoreContext.Provider value={s}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore must be used inside StoreProvider');
  return s;
}

export function useDb(): Database {
  const s = useStore();
  return useSyncExternalStore(s.subscribe, s.get, s.get);
}

/** Select part of the database. Re-renders only when the selected value changes by reference. */
export function useSelect<T>(selector: (db: Database) => T): T {
  const db = useDb();
  return useMemo(() => selector(db), [db]); // eslint-disable-line react-hooks/exhaustive-deps
}
