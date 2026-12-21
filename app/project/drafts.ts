// Unsaved edits kept in IndexedDB for crash protection (docs/0002-storage-byos.md decisions 3 and 4).
// A draft is deleted once the file save succeeds. Keyed by project key and file path (docs/0010-google-drive.md decision 1).

export type Draft = { project: string; path: string; text: string; base: string };

const STORE = "drafts";

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("initial-draft-drafts", 2);
    req.onupgradeneeded = () => {
      // Version 1 found drafts by file handle; version 2 keys them by project and path. Old drafts are dropped.
      if (req.result.objectStoreNames.contains(STORE)) req.result.deleteObjectStore(STORE);
      req.result.createObjectStore(STORE, { keyPath: ["project", "path"] });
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

export async function findDraft(project: string, path: string): Promise<Draft | null> {
  return (await run<Draft | undefined>("readonly", (s) => s.get([project, path]))) ?? null;
}

/** `base` is the file's version when the unsaved edits started. */
export async function putDraft(project: string, path: string, text: string, base: string): Promise<void> {
  await run("readwrite", (s) => s.put({ project, path, text, base }));
}

export async function deleteDraft(project: string, path: string): Promise<void> {
  await run("readwrite", (s) => s.delete([project, path]));
}

/** Deletes every draft of a project (docs/0011-delete-project.md decision 5). Keys run from [project] to [project, []], as arrays sort after strings. */
export async function deleteDrafts(project: string): Promise<void> {
  await run("readwrite", (s) => s.delete(IDBKeyRange.bound([project], [project, []])));
}
