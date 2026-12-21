// A project in a folder in the writer's Google Drive (docs/0010-google-drive.md decisions 1 and 2).
// Scope drive.file: the app sees only the folders and files it created. Plain fetch to the Drive API v3.
import { google, HttpError, SignedOutError, type Token } from "./google.ts";
import { type Recent, touchRecent } from "./recent.ts";
import { AlreadyExistsError, ConflictError, type Entry, type Loaded, NotFoundError, type Project, split } from "./storage.ts";

const API = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER = "application/vnd.google-apps.folder";
// The appProperties entry that marks a folder as one of the app's projects.
const MARK_KEY = "initialDraft";
const MARK_VALUE = "project";
const ITEM = "id,name,mimeType,md5Checksum,modifiedTime";
const RETRIES = 3;
const RATE_LIMITED = new Set(["userRateLimitExceeded", "rateLimitExceeded"]);
// At most this many requests to Drive in flight at once, per Drive (docs/0010-google-drive.md decision 9).
const IN_FLIGHT = 4;
// A read this soon after a listing of its folder uses the listing's metadata (decision 9).
const FRESH_MS = 3000;

/** How the Drive code reaches Google. `fetch`, `wait` and `now` are replaced in tests. */
export type Drive = { token: Token; fetch?: typeof fetch; wait?: (ms: number) => Promise<void>; now?: () => number };

/** The writer's Drive, reached with the app's token source. */
export const myDrive: Drive = { token: google.token };

/** A project in the writer's Drive. `modified` is in milliseconds since 1970. */
export type DriveProjectInfo = { id: string; name: string; modified: number };

type Item = { id: string; name: string; mimeType: string; md5Checksum?: string; modifiedTime: string };
type Meta = Item & { trashed: boolean; parents?: string[] };

/** A value in Drive's query language: backslash and single quote are escaped with a backslash. */
export const quote = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

/**
 * The file's md5Checksum, which changes only when the content changes (decision 1).
 * Every file the app makes is uploaded with content, so Drive should always give one. If it does not,
 * the modified time stands in: it also changes on a rename, which can show a conflict that is not one, but never hides one.
 */
const version = (f: Item) => f.md5Checksum ?? `t${f.modifiedTime}`;
const mime = (name: string) => (name.endsWith(".json") ? "application/json" : name.endsWith(".md") ? "text/markdown" : "text/plain");
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const JSON_BODY = { "Content-Type": "application/json; charset=UTF-8" };

/**
 * The item named `name`. Drive allows two items with one name and is case-sensitive: an exact match wins,
 * then a match without case; among equals the oldest, as listings are sorted by created time.
 */
function find(items: Item[], name: string, folder: boolean): Item | undefined {
  const kind = items.filter((i) => (i.mimeType === FOLDER) === folder);
  return kind.find((i) => i.name === name) ?? kind.find((i) => same(i.name, name));
}

function message(status: number, reason: string | undefined): string {
  if (status === 429 || status >= 500 || RATE_LIMITED.has(reason ?? "")) return "Google Drive is busy. Try again in a minute.";
  if (reason === "storageQuotaExceeded") return "Your Google Drive is full.";
  if (status === 403) return "Google Drive refused the request.";
  return "The request to Google Drive failed.";
}

const queues = new WeakMap<Drive, { active: number; waiting: (() => void)[] }>();

// Runs `run` when fewer than IN_FLIGHT requests to this Drive are out; the others wait in order.
async function slot<T>(d: Drive, run: () => Promise<T>): Promise<T> {
  let q = queues.get(d);
  if (!q) queues.set(d, (q = { active: 0, waiting: [] }));
  if (q.active < IN_FLIGHT) q.active++;
  else await new Promise<void>((r) => q.waiting.push(r));
  try {
    return await run();
  } finally {
    // Hand the place to the next waiting request, or give it up.
    const next = q.waiting.shift();
    if (next) next();
    else q.active--;
  }
}

/**
 * One request with the access token. A 401 gets a new token and is tried once more; a second 401 is SignedOutError.
 * 429, 5xx and 403 for a rate limit are tried again up to 3 times, waiting 1, 2, then 4 seconds plus up to 1 second at random.
 * 404 is NotFoundError. Anything else is HttpError.
 */
async function call(d: Drive, url: string, init: RequestInit = {}): Promise<Response> {
  const get = d.fetch ?? ((u, i) => fetch(u, i));
  const wait = d.wait ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  let token = await d.token();
  let renewed = false;
  let retries = 0;
  for (;;) {
    const res = await slot(d, () => get(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } }));
    if (res.ok) return res;
    const body = (await res.json().catch(() => null)) as { error?: { errors?: { reason?: string }[] } } | null;
    const reason = body?.error?.errors?.[0]?.reason;
    if (res.status === 401) {
      if (renewed) throw new SignedOutError();
      renewed = true;
      token = await d.token(token);
      continue;
    }
    if (retries < RETRIES && (res.status === 429 || res.status >= 500 || (res.status === 403 && RATE_LIMITED.has(reason ?? "")))) {
      await wait(1000 * 2 ** retries++ + Math.random() * 1000);
      continue;
    }
    if (res.status === 404) throw new NotFoundError();
    throw new HttpError(res.status, message(res.status, reason), reason);
  }
}

async function json<T>(d: Drive, url: string, init?: RequestInit): Promise<T> {
  return (await (await call(d, url, init)).json()) as T;
}

/** Every page of a files.list query, oldest first. */
async function listAll<T>(d: Drive, q: string, fields: string): Promise<T[]> {
  const out: T[] = [];
  let page: string | undefined;
  do {
    const params = new URLSearchParams({ q, fields: `nextPageToken,files(${fields})`, pageSize: "1000", orderBy: "createdTime" });
    if (page) params.set("pageToken", page);
    const r = await json<{ files: T[]; nextPageToken?: string }>(d, `${API}?${params}`);
    out.push(...r.files);
    page = r.nextPageToken;
  } while (page);
  return out;
}

function makeFolder(d: Drive, meta: { name: string; parents?: string[]; appProperties?: Record<string, string> }): Promise<Item> {
  return json<Item>(d, `${API}?fields=${ITEM}`, { method: "POST", headers: JSON_BODY, body: JSON.stringify({ ...meta, mimeType: FOLDER }) });
}

/** A new file with its content in one multipart upload, so it has a checksum from the start. */
function upload(d: Drive, name: string, parent: string, text: string): Promise<Item> {
  const b = `part-${crypto.randomUUID()}`;
  const meta = JSON.stringify({ name, mimeType: mime(name), parents: [parent] });
  const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: ${mime(name)}\r\n\r\n${text}\r\n--${b}--`;
  return json<Item>(d, `${UPLOAD}?uploadType=multipart&fields=${ITEM}`, { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${b}` }, body });
}

/** The folder's page in Google Drive. */
export const folderUrl = (id: string) => `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`;

/** Drive refused to trash a project folder because it holds a file the app did not create (scope drive.file). Nothing was trashed. */
export class ForeignFilesError extends Error {
  readonly url: string;
  constructor(id: string) {
    super("This folder holds files added outside Initial Draft, so Google Drive did not let the app delete it. Nothing was deleted.");
    this.name = "ForeignFilesError";
    this.url = folderUrl(id);
  }
}

export class DriveFolder implements Project {
  readonly kind = "drive";
  readonly key: string;
  readonly name: string;
  /** The Drive folder id. The recent list keeps it as `ref`. */
  readonly id: string;
  readonly #d: Drive;
  // Folder path ("" is the project folder) to its folder id, or null while it is not found.
  // ponytail: kept for the life of this object; a subfolder trashed by hand in Drive meanwhile is not noticed until the project is opened again.
  readonly #ids = new Map<string, Promise<string | null>>();
  // Folder path to the last listing of the files and folders in it, oldest first.
  readonly #items = new Map<string, Item[]>();
  // Folder path to when it was last listed, from `now`.
  readonly #listed = new Map<string, number>();

  constructor(d: Drive, id: string, name: string) {
    this.#d = d;
    this.id = id;
    this.key = `drive:${id}`;
    this.name = name;
    this.#ids.set("", Promise.resolve(id));
  }

  /** Makes the project folder with scripts/ and characters/ in it. */
  static async make(d: Drive, name: string): Promise<DriveFolder> {
    const f = await makeFolder(d, { name, appProperties: { [MARK_KEY]: MARK_VALUE } });
    const p = new DriveFolder(d, f.id, f.name);
    p.#items.set("", []);
    p.#listed.set("", p.#now());
    await Promise.all([p.#folder("scripts", true), p.#folder("characters", true)]);
    return p;
  }

  #now(): number {
    return (this.#d.now ?? Date.now)();
  }

  /** Adds the project to the recent list, or moves it to the top. */
  remember(): Promise<void> {
    return touchRecent({ key: this.key, kind: this.kind, name: this.name, ref: this.id });
  }

  // The folder's id, or null when it does not exist and `create` is false. Callers at the same time share one lookup.
  async #folder(path: string, create: boolean): Promise<string | null> {
    for (let known = this.#ids.get(path); known; known = this.#ids.get(path)) {
      const id = await known;
      if (id !== null || !create) return id;
      if (this.#ids.get(path) === known) break;
    }
    const p = this.#resolve(path, create);
    this.#ids.set(path, p);
    const forget = () => this.#ids.get(path) === p && this.#ids.delete(path);
    p.then((id) => id === null && forget(), forget);
    return p;
  }

  async #resolve(path: string, create: boolean): Promise<string | null> {
    const [parentPath, name] = split(path);
    const parent = await this.#folder(parentPath, create);
    if (parent === null) return null;
    const found = find(this.#items.get(parentPath) ?? (await this.#children(parentPath, parent)), name, true);
    if (found) return found.id;
    if (!create) return null;
    const made = await makeFolder(this.#d, { name, parents: [parent] });
    this.#items.get(parentPath)?.push(made);
    // A folder just made is known to be empty.
    this.#items.set(path, []);
    this.#listed.set(path, this.#now());
    return made.id;
  }

  // Lists the folder in Drive and keeps the listing.
  async #children(path: string, id: string): Promise<Item[]> {
    const items = await listAll<Item>(this.#d, `${quote(id)} in parents and trashed = false`, ITEM);
    this.#items.set(path, items);
    this.#listed.set(path, this.#now());
    return items;
  }

  /**
   * The file's current metadata. A file known from an earlier listing is checked with one files.get; one that was
   * trashed, renamed, moved or deleted since then, or is not known, is looked up in a new listing of its folder.
   * `recent`: a listing of the folder from the last FRESH_MS is taken as current, with no files.get and no new listing.
   * Reads and overwrites pass it: a write with a version always checks it first (decision 1).
   */
  async #current(path: string, recent = false): Promise<{ item: Item; folder: string; parent: string }> {
    const [folder, name] = split(path);
    const parent = await this.#folder(folder, false);
    if (parent === null) throw new NotFoundError();
    const known = find(this.#items.get(folder) ?? [], name, false);
    if (recent && this.#now() - (this.#listed.get(folder) ?? -Infinity) < FRESH_MS) {
      if (!known) throw new NotFoundError();
      return { item: known, folder, parent };
    }
    if (known) {
      try {
        const m = await json<Meta>(this.#d, `${API}/${known.id}?fields=${ITEM},trashed,parents`);
        if (!m.trashed && m.name === known.name && m.parents?.includes(parent)) {
          known.md5Checksum = m.md5Checksum;
          known.modifiedTime = m.modifiedTime;
          return { item: known, folder, parent };
        }
      } catch (e) {
        if (!(e instanceof NotFoundError)) throw e;
      }
    }
    const item = find(await this.#children(folder, parent), name, false);
    if (!item) throw new NotFoundError();
    return { item, folder, parent };
  }

  #drop(folder: string, id: string) {
    const items = this.#items.get(folder);
    if (items) this.#items.set(folder, items.filter((i) => i.id !== id));
  }

  // Uploads a new file, making missing folders on the way.
  async #add(path: string, text: string): Promise<string> {
    const [folder, name] = split(path);
    const parent = (await this.#folder(folder, true)) as string;
    const item = await upload(this.#d, name, parent, text);
    this.#items.get(folder)?.push(item);
    return version(item);
  }

  async list(folder: string): Promise<Entry[]> {
    const id = await this.#folder(folder, false);
    if (id === null) return [];
    const items = await this.#children(folder, id);
    return items.filter((i) => i.mimeType !== FOLDER).map((i) => ({ name: i.name, version: version(i), modified: Date.parse(i.modifiedTime) }));
  }

  /** The metadata is read before the content, so a change in between shows as a conflict on the next write, never as a lost edit. */
  async read(path: string): Promise<Loaded> {
    const { item } = await this.#current(path, true);
    const res = await call(this.#d, `${API}/${item.id}?alt=media`);
    return { text: await res.text(), version: version(item) };
  }

  /** ponytail: check-then-write is not atomic (Drive documents no If-Match); another writer between the two calls wins. */
  async write(path: string, text: string, expected: string | null): Promise<string> {
    let item: Item;
    try {
      item = (await this.#current(path, expected === null)).item;
    } catch (e) {
      if (e instanceof NotFoundError && expected === null) return this.#add(path, text);
      throw e;
    }
    if (expected !== null && version(item) !== expected) throw new ConflictError();
    const next = await json<Item>(this.#d, `${UPLOAD}/${item.id}?uploadType=media&fields=${ITEM}`, {
      method: "PATCH",
      headers: { "Content-Type": mime(item.name) },
      body: text,
    });
    Object.assign(item, next);
    return version(next);
  }

  async create(path: string, text: string): Promise<string> {
    const [folder, name] = split(path);
    const parent = (await this.#folder(folder, true)) as string;
    if ((await this.#children(folder, parent)).some((i) => same(i.name, name))) throw new AlreadyExistsError();
    return this.#add(path, text);
  }

  /** Moves the file to the Drive trash, where the writer can get it back for 30 days (decision 2). */
  async remove(path: string): Promise<void> {
    const { item, folder } = await this.#current(path);
    await call(this.#d, `${API}/${item.id}?fields=id`, { method: "PATCH", headers: JSON_BODY, body: JSON.stringify({ trashed: true }) });
    this.#drop(folder, item.id);
  }

  /**
   * Moves the project folder to the Drive trash; Drive trashes what is inside with it (docs/0011-delete-project.md decision 3).
   * Throws ForeignFilesError when the folder holds a file the app did not create, and NotFoundError when the folder is gone.
   */
  async delete(): Promise<void> {
    try {
      await call(this.#d, `${API}/${encodeURIComponent(this.id)}?fields=id`, { method: "PATCH", headers: JSON_BODY, body: JSON.stringify({ trashed: true }) });
    } catch (e) {
      // Google's error guide lists appNotAuthorizedToFile; the child-file case is not listed, so the prefix covers it too.
      if (e instanceof HttpError && e.status === 403 && e.reason?.startsWith("appNotAuthorizedTo")) throw new ForeignFilesError(this.id);
      throw e;
    }
  }

  /** One metadata update of the name (and the parent when the folder changes). The content and its version stay. */
  async rename(from: string, to: string): Promise<string> {
    const { item, folder, parent } = await this.#current(from);
    const [toFolder, name] = split(to);
    const toParent = (await this.#folder(toFolder, true)) as string;
    if ((await this.#children(toFolder, toParent)).some((i) => i.id !== item.id && same(i.name, name))) throw new AlreadyExistsError();
    const params = new URLSearchParams({ fields: ITEM });
    if (toParent !== parent) {
      params.set("addParents", toParent);
      params.set("removeParents", parent);
    }
    const next = await json<Item>(this.#d, `${API}/${item.id}?${params}`, { method: "PATCH", headers: JSON_BODY, body: JSON.stringify({ name }) });
    this.#drop(folder, item.id);
    this.#drop(toFolder, item.id);
    this.#items.get(toFolder)?.push(next);
    return version(next);
  }
}

/** The writer's Drive projects: folders the app made and marked, not in the trash. */
export async function listProjects(d: Drive): Promise<DriveProjectInfo[]> {
  const q = `mimeType = ${quote(FOLDER)} and trashed = false and appProperties has { key=${quote(MARK_KEY)} and value=${quote(MARK_VALUE)} }`;
  const files = await listAll<Item>(d, q, "id,name,modifiedTime");
  return files.map((f) => ({ id: f.id, name: f.name, modified: Date.parse(f.modifiedTime) }));
}

/** Makes a project folder in the root of the writer's Drive. Throws AlreadyExistsError when another project has the name, in any case. */
export async function newProject(d: Drive, name: string): Promise<DriveFolder> {
  if ((await listProjects(d)).some((p) => same(p.name, name))) throw new AlreadyExistsError();
  return DriveFolder.make(d, name);
}

/**
 * The Google account's email, for "Connected as" (decision 7). The drive.file scope allows this request.
 * Null when it fails, so the screen shows without the line.
 */
export async function accountEmail(d: Drive): Promise<string | null> {
  try {
    const r = await json<{ user?: { emailAddress?: string } }>(d, "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)");
    return r.user?.emailAddress ?? null;
  } catch {
    return null;
  }
}

/** A Drive project from the recent list. */
export const driveFromRecent = (d: Drive, r: Recent) => new DriveFolder(d, r.ref as string, r.name);
