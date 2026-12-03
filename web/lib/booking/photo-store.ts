/*
 * Problem photos picked in the booking wizard, kept in IndexedDB until the booking is created
 * (P2-T06 uploads them). Survives refresh and moving between steps. Browser only.
 */

export type StoredPhoto = { id: string; service: string; blob: Blob; createdAt: number };

const DB = "gharcare";
const STORE = "booking-photos";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function listPhotos(service: string): Promise<StoredPhoto[]> {
  const all = await run<StoredPhoto[]>("readonly", (s) => s.getAll());
  return all.filter((p) => p.service === service).sort((a, b) => a.createdAt - b.createdAt);
}

export async function addPhoto(service: string, blob: Blob): Promise<StoredPhoto> {
  const photo: StoredPhoto = { id: crypto.randomUUID(), service, blob, createdAt: Date.now() };
  await run("readwrite", (s) => s.put(photo));
  return photo;
}

export async function removePhoto(id: string): Promise<void> {
  await run("readwrite", (s) => s.delete(id));
}

export async function clearPhotos(service: string): Promise<void> {
  for (const p of await listPhotos(service)) await removePhoto(p.id);
}
