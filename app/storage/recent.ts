// Recent projects in IndexedDB (docs/0002-storage-byos.md decision 4), keyed by project key.
// Holds what is needed to open a project again, never file contents.

import type { Project } from "./storage.ts";

/** `ref`: what the storage needs to open the project again. A local folder keeps its folder handle. */
export type Recent = { key: string; kind: Project["kind"]; name: string; openedAt: number; ref: unknown };

const STORE = "recent";

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("initial-draft", 2);
    req.onupgradeneeded = () => {
      // Version 1 kept records by a number; version 2 keys them by project key. Old records are dropped.
      if (req.result.objectStoreNames.contains(STORE)) req.result.deleteObjectStore(STORE);
      req.result.createObjectStore(STORE, { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listRecent(): Promise<Recent[]> {
  const all = await run<Recent[]>("readonly", (s) => s.getAll());
  return all.sort((a, b) => b.openedAt - a.openedAt);
}

/** Adds the project, or moves it to the top when it is already in the list. */
export async function touchRecent(r: Omit<Recent, "openedAt">): Promise<void> {
  await run("readwrite", (s) => s.put({ ...r, openedAt: Date.now() }));
}

export async function removeRecent(key: string): Promise<void> {
  await run("readwrite", (s) => s.delete(key));
}
