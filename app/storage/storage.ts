// The storage interface the screens use (docs/0010-google-drive.md decision 1).
// Files are named by path inside the project: "project.json", "scripts/Heist.fountain", "characters/maya-rao.md".

/** A file in a folder listing. `modified` is in milliseconds since 1970. */
export type Entry = { name: string; version: string; modified: number };

/** A file's text and the version it was read at. */
export type Loaded = { text: string; version: string };

export interface Project {
  readonly kind: "local" | "drive";
  /** Stays the same between visits. Drafts and the recent list are keyed by it. */
  readonly key: string;
  readonly name: string;
  /** The files directly inside `folder` ("scripts"). A missing folder lists as empty. */
  list(folder: string): Promise<Entry[]>;
  /** Throws NotFoundError when the file does not exist. */
  read(path: string): Promise<Loaded>;
  /**
   * Writes `text` only if the file still has the `expected` version, else throws ConflictError.
   * Pass null to overwrite, which also creates the file. Returns the new version.
   */
  write(path: string, text: string, expected: string | null): Promise<string>;
  /** Writes a new file. Throws AlreadyExistsError when the path is taken. Returns the version. */
  create(path: string, text: string): Promise<string>;
  /** Throws NotFoundError when the file does not exist. */
  remove(path: string): Promise<void>;
  /** Moves the file to `to`. Throws AlreadyExistsError when `to` is another file. Returns the new version. */
  rename(from: string, to: string): Promise<string>;
}

/** The file changed since we last read or wrote it. */
export class ConflictError extends Error {
  constructor() {
    super("The file changed on disk.");
    this.name = "ConflictError";
  }
}

export class NotFoundError extends Error {
  constructor(message = "The file was not found.") {
    super(message);
    this.name = "NotFoundError";
  }
}

export class AlreadyExistsError extends Error {
  constructor(message = "A file with that name already exists.") {
    super(message);
    this.name = "AlreadyExistsError";
  }
}

/** "scripts/Heist.fountain" to ["scripts", "Heist.fountain"]. A path with no folder has "" as its folder. */
export function split(path: string): [string, string] {
  const i = path.lastIndexOf("/");
  return [path.slice(0, Math.max(i, 0)), path.slice(i + 1)];
}
