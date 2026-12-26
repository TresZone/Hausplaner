import { storageKey } from '../pwa/storage';

/**
 * Keeps the aerial photo that was opened as a file on this device, so it is there again after a restart. Only the
 * last one is kept, and it is found by the map rectangle it shows. It is not part of the project file.
 */

const DATABASE = storageKey('hausplaner.aerial');
const STORE = 'photos';
const KEY = 'last';

interface StoredPhoto {
  /** Map rectangle (boxKey) of the photo. */
  readonly box: string;
  readonly data: ArrayBuffer;
  readonly type: string;
}

/** Runs one request on the store; null if the browser has no database or blocks it (private mode). */
function withStore<T>(mode: IDBTransactionMode, job: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const opening = indexedDB.open(DATABASE, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
      opening.onerror = () => resolve(null);
      opening.onsuccess = () => {
        const database = opening.result;
        const transaction = database.transaction(STORE, mode);
        const request = job(transaction.objectStore(STORE));
        transaction.oncomplete = () => {
          resolve(request.result);
          database.close();
        };
        transaction.onabort = () => {
          resolve(null);
          database.close();
        };
      };
    } catch {
      resolve(null);
    }
  });
}

/** The kept photo of this map rectangle, or null. */
export async function readStoredAerial(box: string): Promise<Blob | null> {
  const photo = await withStore<StoredPhoto | undefined>('readonly', (store) => store.get(KEY) as IDBRequest<StoredPhoto | undefined>);
  return photo && photo.box === box ? new Blob([photo.data], { type: photo.type }) : null;
}

/** Keeps the photo of this map rectangle in place of the last one. */
export async function storeAerial(box: string, photo: Blob): Promise<void> {
  const data = await photo.arrayBuffer();
  await withStore('readwrite', (store) => store.put({ box, data, type: photo.type } satisfies StoredPhoto, KEY));
}
