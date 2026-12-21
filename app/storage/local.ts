// A project in a folder on the writer's computer, through the File System Access API
// (docs/0002-storage-byos.md decisions 1 and 3, docs/0010-google-drive.md decision 1).
import { listRecent, type Recent, touchRecent } from "./recent.ts";
import { AlreadyExistsError, ConflictError, type Entry, type Loaded, NotFoundError, type Project, split } from "./storage.ts";

const RW = { mode: "readwrite" } as const;
const version = (f: File) => String(f.lastModified);
const named = (e: unknown, name: string) => (e as DOMException)?.name === name;

// The browser's "not found" becomes the interface's NotFoundError, with the browser's message.
async function guard<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (named(e, "NotFoundError") && !(e instanceof NotFoundError)) throw new NotFoundError((e as Error).message);
    throw e;
  }
}

async function has(dir: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch (e) {
    if (named(e, "NotFoundError")) return false;
    if (named(e, "TypeMismatchError")) return true; // a folder with that name
    throw e;
  }
}

export class LocalFolder implements Project {
  readonly kind = "local";
  readonly key: string;
  readonly name: string;
  readonly #dir: FileSystemDirectoryHandle;

  constructor(dir: FileSystemDirectoryHandle, key: string) {
    this.#dir = dir;
    this.key = key;
    this.name = dir.name;
  }

  /** "needs-access" when the browser must ask the writer again, "missing" when the folder has no project.json. */
  async status(): Promise<"ready" | "needs-access" | "missing"> {
    if ((await this.#dir.queryPermission(RW)) !== "granted") return "needs-access";
    try {
      await this.#dir.getFileHandle("project.json");
      return "ready";
    } catch {
      return "missing";
    }
  }

  /** Asks the browser for read-write access when it is not given yet. Some browsers never answer (see home.tsx). */
  async access(): Promise<boolean> {
    return (await this.#dir.queryPermission(RW)) === "granted" || (await this.#dir.requestPermission(RW)) === "granted";
  }

  /** Makes `<name>/` with scripts/ and characters/ inside this folder. Throws AlreadyExistsError when the name is taken. */
  async newFolder(name: string): Promise<LocalFolder> {
    if (await has(this.#dir, name)) throw new AlreadyExistsError();
    const dir = await this.#dir.getDirectoryHandle(name, { create: true });
    await dir.getDirectoryHandle("scripts", { create: true });
    await dir.getDirectoryHandle("characters", { create: true });
    return new LocalFolder(dir, crypto.randomUUID());
  }

  /** Adds the folder to the recent list, or moves it to the top. */
  remember(): Promise<void> {
    return touchRecent({ key: this.key, kind: this.kind, name: this.name, ref: this.#dir });
  }

  async #folder(path: string, create: boolean): Promise<FileSystemDirectoryHandle> {
    let dir = this.#dir;
    for (const part of path ? path.split("/") : []) dir = await dir.getDirectoryHandle(part, { create });
    return dir;
  }

  async #file(path: string, create: boolean): Promise<FileSystemFileHandle> {
    const [folder, name] = split(path);
    return (await this.#folder(folder, create)).getFileHandle(name, { create });
  }

  async list(folder: string): Promise<Entry[]> {
    let dir: FileSystemDirectoryHandle;
    try {
      dir = await this.#folder(folder, false);
    } catch (e) {
      if (named(e, "NotFoundError")) return [];
      throw e;
    }
    const entries: Entry[] = [];
    for await (const h of dir.values()) {
      if (h.kind !== "file") continue;
      const f = await (h as FileSystemFileHandle).getFile();
      entries.push({ name: h.name, version: version(f), modified: f.lastModified });
    }
    return entries;
  }

  read(path: string): Promise<Loaded> {
    return guard(async () => {
      const f = await (await this.#file(path, false)).getFile();
      return { text: await f.text(), version: version(f) };
    });
  }

  /**
   * createWritable() swaps the file in on close(), so a crash keeps the old file.
   * ponytail: check-then-write is not atomic; another writer in the same few milliseconds wins. Fine for one writer per file.
   */
  write(path: string, text: string, expected: string | null): Promise<string> {
    return guard(async () => {
      const handle = await this.#file(path, expected === null);
      if (expected !== null && version(await handle.getFile()) !== expected) throw new ConflictError();
      const w = await handle.createWritable();
      await w.write(text);
      await w.close();
      return version(await handle.getFile());
    });
  }

  create(path: string, text: string): Promise<string> {
    return guard(async () => {
      const [folder, name] = split(path);
      if (await has(await this.#folder(folder, true), name)) throw new AlreadyExistsError();
      return this.write(path, text, null);
    });
  }

  remove(path: string): Promise<void> {
    return guard(async () => {
      const [folder, name] = split(path);
      await (await this.#folder(folder, false)).removeEntry(name);
    });
  }

  // Writes the text under `to` and removes `from` (docs/0006-script-management.md decision 3).
  // A change of case only is the same file on macOS and Windows, so it goes through a temporary name.
  async rename(from: string, to: string): Promise<string> {
    const { text } = await this.read(from);
    if (from.toLowerCase() === to.toLowerCase()) {
      const tmp = `${to}.renaming`;
      await this.write(tmp, text, null);
      await this.remove(from);
      from = tmp;
    } else {
      const [folder, name] = split(to);
      if (await guard(async () => has(await this.#folder(folder, true), name))) throw new AlreadyExistsError();
    }
    const next = await this.write(to, text, null);
    await this.remove(from);
    return next;
  }
}

/**
 * A folder the writer picked. A folder handle has no id, so a folder already in the recent list keeps
 * the key it has there, and a new folder gets a new key.
 */
async function folderFrom(handle: FileSystemDirectoryHandle): Promise<LocalFolder> {
  for (const r of await listRecent()) {
    if (r.kind === "local" && (await (r.ref as FileSystemDirectoryHandle).isSameEntry(handle))) return new LocalFolder(handle, r.key);
  }
  return new LocalFolder(handle, crypto.randomUUID());
}

/** A local project from the recent list. */
export const fromRecent = (r: Recent) => new LocalFolder(r.ref as FileSystemDirectoryHandle, r.key);

/** Local folders need the File System Access API (docs/0002-storage-byos.md decision 2). */
export const localSupported = () => "showDirectoryPicker" in window;

/** Shows the browser's folder picker. Null when the writer closes it. */
export async function pickFolder(id: "open-project" | "new-project"): Promise<LocalFolder | null> {
  try {
    return await folderFrom(await window.showDirectoryPicker({ ...RW, id }));
  } catch (e) {
    if (named(e, "AbortError")) return null;
    throw e;
  }
}
