// "Save mine as a copy" for the conflict check (docs/0002-storage-byos.md decision 3).
import { AlreadyExistsError, type Project } from "../storage/storage.ts";

/** Writes `text` to "<path> (copy).fountain", or "(copy 2)" and so on if taken. Returns the new file's path. */
export async function saveCopy(p: Project, path: string, text: string): Promise<string> {
  const base = path.replace(/\.fountain$/, "");
  for (let n = 1; ; n++) {
    const copy = `${base} (copy${n > 1 ? ` ${n}` : ""}).fountain`;
    try {
      await p.create(copy, text);
      return copy;
    } catch (e) {
      if (!(e instanceof AlreadyExistsError)) throw e;
    }
  }
}
