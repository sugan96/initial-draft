// Create and open project folders (docs/0003-project-format.md decision 1).
import { AlreadyExistsError, NotFoundError, type Project } from "../storage/storage.ts";

export const FORMAT_VERSION = 1;

const INVALID_CHARS = /[\\/:*?"<>|\u0000-\u001f]/;

/** Error message for an invalid project name, or null when the name is fine. */
export function nameError(raw: string): string | null {
  const name = raw.trim();
  if (!name) return "Enter a project name.";
  if (INVALID_CHARS.test(name) || name === "." || name === "..") return 'A name can\'t contain \\ / : * ? " < > |';
  return null;
}

/**
 * Makes a project with the layout of decision 1: project.json, scripts/<name>.fountain and characters/.
 * `make` creates the empty project folder, with scripts/ and characters/, and throws AlreadyExistsError when the name is taken.
 */
export async function createProject<P extends Project>(raw: string, make: (name: string) => Promise<P>): Promise<P> {
  const error = nameError(raw);
  if (error) throw new Error(error);
  const name = raw.trim();
  const p = await make(name).catch((e) => {
    throw e instanceof AlreadyExistsError ? new Error(`"${name}" already exists in this folder. Choose another name.`) : e;
  });
  await p.write("project.json", JSON.stringify({ version: FORMAT_VERSION, paper: "a4" }) + "\n", null);
  await p.write(`scripts/${name}.fountain`, "", null);
  return p;
}

async function readJson(p: Project): Promise<Record<string, unknown>> {
  return JSON.parse((await p.read("project.json")).text);
}

/** The project's paper size (decision 0001-6). Missing or unknown reads as A4. */
export async function readPaper(p: Project): Promise<"a4" | "letter"> {
  return (await readJson(p)).paper === "letter" ? "letter" : "a4";
}

/** Changes the paper size, keeping every other key in project.json. */
export async function writePaper(p: Project, paper: "a4" | "letter"): Promise<void> {
  await p.write("project.json", JSON.stringify({ ...(await readJson(p)), paper }) + "\n", null);
}

/** Error message when `p` is not a project this app can open, or null when it is. */
export async function projectError(p: Project): Promise<string | null> {
  let text: string;
  try {
    text = (await p.read("project.json")).text;
  } catch (e) {
    if (e instanceof NotFoundError) return "Not a project folder.";
    throw e;
  }
  // User-facing text names no file (docs/0010-google-drive.md decision 7).
  const damaged = "The project settings are damaged and cannot be read.";
  let version: unknown;
  try {
    version = (JSON.parse(text) as { version?: unknown }).version;
  } catch {
    return damaged;
  }
  if (!Number.isInteger(version) || (version as number) < 1) return damaged;
  if ((version as number) > FORMAT_VERSION) return "Made by a newer version of the app. Reload to update.";
  return null;
}
