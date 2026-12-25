import { storageKey } from '../pwa/storage';

/** Where the watch keeps its two marks. */
export interface WatchStore {
  /** The last start of Ultra. */
  started(): Promise<string | null>;
  /** Resolves only once the mark is safely on the disk. */
  start(id: string): Promise<void>;
  /** The last start that also came to a proper end. */
  finished(): string | null;
  finish(id: string): void;
}

/** A browser that does not answer (private window, full disk) must not keep the visit waiting. */
const STORE_TIMEOUT_MS = 1500;

/**
 * Notices when Ultra did not come to a proper end the last time: the browser crashed or the whole PC froze.
 * What a page puts into localStorage reaches the disk seconds later, so a PC that is switched off hard forgets it.
 * Therefore the start is written to the disk before the heavy work begins; only the harmless end is noted the
 * quick way. A start without its end means trouble.
 */
export class UltraWatch {
  private id: string | null = null;
  private running: Promise<boolean> = Promise.resolve(true);

  constructor(private readonly store: WatchStore = browserStore) {}

  /** Call before Ultra does any work. False: the last time went wrong, better do without (asked only once). */
  begin(): Promise<boolean> {
    if (this.id) return this.running;
    const id = (this.id = `${Date.now()}-${Math.random()}`);
    this.running = this.running.catch(() => true).then(async () => {
      try {
        const last = await this.store.started();
        if (last && last !== this.store.finished()) {
          this.store.finish(last);
          if (this.id === id) this.id = null;
          return false;
        }
        await this.store.start(id);
        // Ended meanwhile, maybe with a later start waiting: its mark must not look like a crash
        if (this.id !== id) this.store.finish(id);
      } catch {
        // No storage: Ultra works without the watch
      }
      return true;
    });
    return this.running;
  }

  /** Ultra is no longer shown, or the page closes. */
  end(): void {
    if (this.id) this.store.finish(this.id);
    this.id = null;
  }
}

const FINISHED_KEY = 'hausplaner.ultraFinished';
const STORE = 'marks';

function inTime<T>(work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Storage timeout')), STORE_TIMEOUT_MS);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

let database: Promise<IDBDatabase> | null = null;
const open = (): Promise<IDBDatabase> =>
  (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(storageKey('hausplaner.ultraWatch'), 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));

const browserStore: WatchStore = {
  started: () =>
    inTime(open().then((db) => new Promise((resolve, reject) => {
      const request = db.transaction(STORE).objectStore(STORE).get('started');
      request.onsuccess = () => resolve((request.result as string | undefined) ?? null);
      request.onerror = () => reject(request.error);
    }))),
  start: (id) =>
    inTime(open().then((db) => new Promise((resolve, reject) => {
      // "strict": complete only after the disk has it
      const transaction = db.transaction(STORE, 'readwrite', { durability: 'strict' });
      transaction.objectStore(STORE).put(id, 'started');
      transaction.oncomplete = () => resolve();
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    }))),
  finished: () => localStorage.getItem(storageKey(FINISHED_KEY)),
  finish: (id) => {
    try {
      localStorage.setItem(storageKey(FINISHED_KEY), id);
    } catch {
      // Full or blocked: at worst Ultra has to be chosen once more
    }
  },
};
