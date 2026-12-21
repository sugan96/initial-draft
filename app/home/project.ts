// Create and open project folders (docs/0003-project-format.md decision 1).
import { AlreadyExistsError, NotFoundError, type Project } from "../storage/storage.ts";
import { removeRecent } from "../storage/recent.ts";
import { deleteDrafts } from "../project/drafts.ts";

/** After a project is deleted: it leaves the recent list and its drafts are deleted (docs/0011-delete-project.md decision 5). */
export async function forgetProject(key: string): Promise<void> {
  await Promise.all([removeRecent(key), deleteDrafts(key)]);
}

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
  await Promise.all([
    p.write("project.json", JSON.stringify({ version: FORMAT_VERSION, paper: "a4" }) + "\n", null),
    p.write(`scripts/${name}.fountain`, "", null),
  ]);
  return p;
}

async function readJson(p: Project): Promise<Record<string, unknown>> {
  return JSON.parse((await p.read("project.json")).text);
}

/** Changes the paper size, keeping every other key in project.json. */
export async function writePaper(p: Project, paper: "a4" | "letter"): Promise<void> {
  await p.write("project.json", JSON.stringify({ ...(await readJson(p)), paper }) + "\n", null);
}

/**
 * Checks that `p` is a project this app can open and returns its paper size (decision 0001-6; missing or unknown
 * reads as A4). project.json is read once for both. Throws an Error with a message for the writer.
 */
export async function openProject(p: Project): Promise<"a4" | "letter"> {
  let text: string;
  try {
    text = (await p.read("project.json")).text;
  } catch (e) {
    throw e instanceof NotFoundError ? new Error("Not a project folder.") : e;
  }
  // User-facing text names no file (docs/0010-google-drive.md decision 7).
  const damaged = new Error("The project settings are damaged and cannot be read.");
  let json: { version?: unknown; paper?: unknown };
  try {
    json = JSON.parse(text);
  } catch {
    throw damaged;
  }
  const version = json?.version;
  if (!Number.isInteger(version) || (version as number) < 1) throw damaged;
  if ((version as number) > FORMAT_VERSION) throw new Error("Made by a newer version of the app. Reload to update.");
  return json.paper === "letter" ? "letter" : "a4";
}
