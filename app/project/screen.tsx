"use client";

// Project screen: script list, editor, autosave with conflict check (docs/0002-storage-byos.md decision 3,
// docs/0003-project-format.md decision 1). Design: docs/design/project/.
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, CloudOff, ChevronDown, ChevronLeft, Download, FileText, MoreHorizontal, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DriveLogo } from "@/components/drive-logo";
import { Bar, BusyButton, Hidden, SignInButton, Spinner, useShown } from "@/components/loading";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Editor from "../editor/editor";
import { PageSkeleton } from "../editor/page-skeleton";
import { renameCharacter, speakers, type Paper } from "../editor/screenplay";
import { writePaper } from "../home/project";
import { cast, parseCharacter, slug, withName, writeCharacter } from "./character";
import { CharacterSheet, initialMode, type Mode, ModeSwitch, type Rename } from "./character-sheet";
import { deleteDraft, findDraft, putDraft } from "./drafts";
import { exportPdf } from "./pdf";
import { saveCopy } from "./save";
import { byName, scriptNameError } from "./scripts";
import { SignedOutError } from "../storage/google";
import { AlreadyExistsError, ConflictError, type Entry, NotFoundError, type Project, split } from "../storage/storage";

// "signed-out": the Google sign-in ended, so a Drive project cannot save (docs/0010-google-drive.md decision 7).
type Status = "saved" | "unsaved" | "saving" | "conflict" | "error" | "signed-out";
// Files are named by path inside the project (docs/0010-google-drive.md decision 1).
type Doc = { path: string; name: string; text: string; key: number };
type CharacterFile = { path: string; name: string };

const SCRIPT_FONT = "font-[family-name:var(--font-script)]";
const SAVE_DELAY_MS = 1000;
const STATUS: Record<Status, { label: string; dot: string; pill: string }> = {
  saved: { label: "Saved", dot: "bg-green-600", pill: "bg-[#F4F4F2] text-zinc-700" },
  unsaved: { label: "Unsaved changes", dot: "bg-zinc-400", pill: "bg-[#F4F4F2] text-zinc-700" },
  saving: { label: "Saving…", dot: "bg-zinc-400", pill: "bg-[#F4F4F2] text-zinc-700" },
  conflict: { label: "Not saved", dot: "bg-red-600", pill: "bg-red-50 text-red-800" },
  error: { label: "Save failed", dot: "bg-red-600", pill: "bg-red-50 text-red-800" },
  "signed-out": { label: "Not saved", dot: "bg-red-600", pill: "bg-red-50 text-red-800" },
};
const PAPER_LABEL: Record<Paper, string> = { a4: "A4", letter: "US Letter" };

const scriptPath = (file: string) => `scripts/${file}`;

async function listScripts(project: Project): Promise<Entry[]> {
  const files = (await project.list("scripts")).filter((e) => e.name.endsWith(".fountain"));
  return files.sort((a, b) => byName(title(a.name), title(b.name)));
}

// Name field for a new script or a rename (docs/0006-script-management.md decisions 2 and 3).
// `character`: a character name, shown in the script font and in capitals, without the file icon (docs/0004-character-sheet.md decision 8).
// `busy`: the name was entered and the script is being created or renamed; it holds the text to show.
function NameField({ initial, label, hint, error, busy, character = false, onSubmit, onCancel }: { initial: string; label: string; hint: string; error: string | null; busy?: string; character?: boolean; onSubmit: (name: string) => void; onCancel: () => void }) {
  const shown = useShown(!!busy);
  return (
    <div className="flex flex-col gap-1.5 pb-1.5">
      <div className={`flex h-[34px] items-center gap-2 rounded-[7px] border bg-white px-2 ${error ? "border-red-600 shadow-[0_0_0_3px_rgba(220,38,38,0.12)]" : "border-zinc-400 shadow-[0_0_0_3px_rgba(24,24,27,0.08)]"}`}>
        {!character && <FileText aria-hidden className="size-[15px] flex-none text-zinc-500" />}
        <input
          autoFocus
          readOnly={!!busy}
          aria-busy={!!busy || undefined}
          aria-label={label}
          defaultValue={initial}
          aria-invalid={!!error}
          aria-describedby={error ? "script-name-error" : undefined}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === "Enter") onSubmit(e.currentTarget.value);
            else if (e.key === "Escape") onCancel();
          }}
          onBlur={(e) => onSubmit(e.currentTarget.value)}
          className={`min-w-0 flex-1 bg-transparent text-[13px] text-zinc-900 outline-none ${character ? `${SCRIPT_FONT} uppercase` : ""}`}
        />
        {shown && <Spinner className="size-3.5 flex-none text-zinc-500" />}
      </div>
      {error && <p id="script-name-error" className="px-2 text-xs text-red-700">{error}</p>}
      <p className="px-2 text-[11px] text-zinc-500">{shown && busy ? busy : hint}</p>
    </div>
  );
}

// A character sheet while it loads (docs/design/project/loading-states.html).
function SheetSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-3 px-4 pb-20 pt-10">
      <div className="mb-2 flex flex-col gap-3.5 rounded-xl border border-[#E4E4E2] bg-white p-7 shadow-[0_1px_2px_rgba(16,16,20,0.04)]">
        <Bar color="bg-[#E4E4E2]" className="h-6 w-40 rounded-[5px]" />
        <Bar className="h-2.5 w-full" />
        <Bar className="h-2.5 w-[70%]" />
      </div>
    </div>
  );
}

// Sidebar rows while a list loads, as tall as the rows they stand for.
function RowsSkeleton({ widths, icon }: { widths: number[]; icon: boolean }) {
  return widths.map((w) => (
    <div key={w} className={`flex items-center gap-2 px-2 ${icon ? "h-[34px]" : "h-8"}`}>
      {icon && <Bar className="size-[15px]" />}
      <Bar className="h-2" style={{ width: w }} />
    </div>
  ));
}

function mostRecent(files: Entry[]): string | undefined {
  const times = files.map((f) => f.modified);
  const file = files[times.indexOf(Math.max(...times))];
  return file && scriptPath(file.name);
}

const title = (path: string) => split(path)[1].replace(/\.(fountain|md)$/, "");
const isSheet = (path: string) => path.endsWith(".md");
// The name: field is the identity (docs/0003-project-format.md decision 3); the filename is a fallback.
const characterName = (path: string, text: string) => parseCharacter(text).front.name?.trim() || title(path);

const byCharacter = (a: CharacterFile, b: CharacterFile) => a.name.localeCompare(b.name);

// Reads the listed sheets at the same time (docs/0010-google-drive.md decision 9).
async function readCharacters(project: Project, entries: Entry[]): Promise<CharacterFile[]> {
  const paths = entries.filter((e) => e.name.endsWith(".md")).map((e) => `characters/${e.name}`);
  const files = await Promise.all(paths.map(async (path) => ({ path, name: characterName(path, (await project.read(path)).text) })));
  return files.sort(byCharacter);
}

async function exists(project: Project, path: string): Promise<boolean> {
  const [folder, name] = split(path);
  return (await project.list(folder)).some((e) => e.name === name);
}

// What the undo bar needs to put a rename back (decision 0004-6). Kept in memory only.
type Undo = {
  from: string;
  to: string;
  changes: number;
  /** Text before the rename, and the version after our write, per changed script. */
  scripts: { path: string; text: string; version: string }[];
  sheet: string;
};

// Names that speak in each script, keyed by script path (decision 0004-5).
type Used = Record<string, string[]>;
async function readSpeakers(project: Project, paths: string[]): Promise<Used> {
  const texts = await Promise.all(paths.map(async (path) => (await project.read(path)).text));
  return Object.fromEntries(paths.map((path, i) => [path, speakers(texts[i])]));
}
// Keeps the same object when nothing changed, so typing does not re-render the sidebar.
const withSpeakers = (u: Used, file: string, text: string): Used => {
  const names = speakers(text);
  return u[file]?.join("\n") === names.join("\n") ? u : { ...u, [file]: names };
};

// `paper`: from project.json, which the home screen read to check the project (openProject). Undefined while the
// home screen still checks it: the screen shows its skeleton and loads nothing yet.
export function ProjectScreen({ project, paper: initialPaper, onClose }: { project: Project; paper?: Paper; onClose: () => void }) {
  const [scripts, setScripts] = useState<Entry[]>([]);
  const [characters, setCharacters] = useState<CharacterFile[]>([]);
  const [used, setUsed] = useState<Used>({});
  const [undo, setUndo] = useState<Undo | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [mode, setMode] = useState<Mode>("view");
  const [status, setStatus] = useState<Status>("saved");
  const [error, setError] = useState<string | null>(null);
  const [chosen, setPaper] = useState<Paper | null>(null);
  const paper = chosen ?? initialPaper ?? "a4";
  const [pages, setPages] = useState(0);
  const [ready, setReady] = useState(false); // script list loaded
  const [castReady, setCastReady] = useState(false); // every sheet and every script's speakers read
  // The open name field: file is null for a new script, else the path of the script being renamed.
  const [naming, setNaming] = useState<{ file: string | null; error: string | null; busy?: string } | null>(null);
  const [pending, setPending] = useState<string | null>(null); // path of the file being read to show
  const [sheetBusy, setSheetBusy] = useState<string | null>(null); // name of the character sheet being created
  const [deleting, setDeleting] = useState<string | null>(null); // script path
  const [adding, setAdding] = useState(false); // the new character name field is open
  const busy = useRef(false); // a create or rename is running

  const current = useRef<string | null>(null); // path of the open file
  const text = useRef(""); // latest editor text
  const base = useRef(""); // file version at our last read or write
  const dirty = useRef(false); // text not yet on disk
  const blocked = useRef(false); // conflict: autosave stopped for this file
  const timer = useRef<number | undefined>(undefined);
  const signedOut = useRef(false); // autosave paused until the writer signs in again; edits go to the draft
  const drive = project.kind === "drive";

  // A sign-out shows the reconnect banner instead of an error. Returns true when it was one.
  const lost = useCallback((e: unknown): boolean => {
    if (!(e instanceof SignedOutError)) return false;
    window.clearTimeout(timer.current);
    signedOut.current = true;
    setStatus("signed-out");
    return true;
  }, []);

  const fail = useCallback((e: unknown) => {
    if (lost(e)) return;
    setStatus("error");
    setError((e as Error).message);
  }, [lost]);

  // For actions other than saving the open file: show the message, or the reconnect banner.
  const report = useCallback((e: unknown) => {
    if (!lost(e)) setError((e as Error).message);
  }, [lost]);

  // Load a script, restoring a draft of unsaved edits when one exists.
  // Returns true when a restored draft is waiting to be saved.
  const show = useCallback(async (path: string): Promise<boolean> => {
    window.clearTimeout(timer.current);
    setPending(path);
    let disk, draft;
    try {
      disk = await project.read(path);
      draft = await findDraft(project.key, path);
    } finally {
      setPending(null);
    }
    current.current = path;
    base.current = disk.version;
    dirty.current = false;
    blocked.current = false;
    let next: Status = "saved";
    text.current = disk.text;
    if (draft && draft.text !== disk.text) {
      text.current = draft.text;
      dirty.current = true;
      // Disk unchanged since the draft started: the draft is simply newer. Otherwise both changed.
      blocked.current = draft.base !== disk.version;
      next = blocked.current ? "conflict" : "unsaved";
    }
    const sheet = isSheet(path);
    if (sheet) setMode(initialMode(text.current));
    else setUsed((u) => withSpeakers(u, path, text.current));
    setDoc({ path, name: sheet ? characterName(path, text.current) : title(path), text: text.current, key: Date.now() });
    setStatus(signedOut.current ? "signed-out" : next);
    setError(null);
    return next === "unsaved" && !signedOut.current;
  }, [project]);

  const save = useCallback(async () => {
    window.clearTimeout(timer.current);
    const path = current.current;
    if (!path || !dirty.current || blocked.current || signedOut.current) return;
    const snapshot = text.current;
    setStatus("saving");
    try {
      base.current = await project.write(path, snapshot, base.current);
      if (text.current !== snapshot) {
        // Edited during the save: onChange already set a new timer for the rest.
        setStatus("unsaved");
        return;
      }
      dirty.current = false;
      await deleteDraft(project.key, path);
      setStatus("saved");
    } catch (e) {
      if (e instanceof ConflictError) {
        blocked.current = true;
        setStatus("conflict");
      } else fail(e);
    }
  }, [project, fail]);

  const onChange = (t: string) => {
    const path = current.current;
    if (!path) return;
    text.current = t;
    dirty.current = true;
    putDraft(project.key, path, t, base.current).catch(fail);
    // ponytail: re-parses the script on every keystroke, like the editor layout (1-2 ms for 80 pages).
    if (!isSheet(path)) setUsed((u) => withSpeakers(u, path, t));
    if (blocked.current || signedOut.current) return;
    setStatus("unsaved");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(save, SAVE_DELAY_MS);
  };

  // On focus: reload a file changed on disk, or flag a conflict when we have unsaved edits.
  const check = useCallback(async () => {
    const path = current.current;
    if (!path || blocked.current || signedOut.current) return;
    const [folder, name] = split(path);
    const entry = (await project.list(folder)).find((e) => e.name === name);
    if (!entry) throw new NotFoundError();
    if (entry.version === base.current) return;
    if (dirty.current) {
      blocked.current = true;
      setStatus("conflict");
    } else await show(path);
  }, [project, show]);

  // Lists the scripts and the sheets, then reads at the same time the file `pick` chooses, every other script
  // for its speakers and every sheet for its name. The opened file shows as soon as it is read
  // (docs/0010-google-drive.md decision 9). Returns true when a restored draft is waiting to be saved.
  const load = useCallback(async (pick: (files: Entry[]) => string | undefined): Promise<boolean> => {
    const [files, sheets] = await Promise.all([listScripts(project), project.list("characters")]);
    setScripts(files);
    setReady(true);
    const path = pick(files);
    const others = files.map((f) => scriptPath(f.name)).filter((p) => p !== path);
    const [restored, u, cs] = await Promise.all([path ? show(path) : false, readSpeakers(project, others), readCharacters(project, sheets)]);
    // show() already put the opened script's speakers in; scripts that are gone drop out.
    setUsed((prev) => (path && prev[path] ? { ...u, [path]: prev[path] } : u));
    setCharacters(cs);
    setCastReady(true);
    return restored;
  }, [project, show]);

  useEffect(() => {
    if (!initialPaper) return;
    load(mostRecent)
      .then((restored) => {
        if (restored) timer.current = window.setTimeout(save, SAVE_DELAY_MS);
      })
      .catch(fail);
  }, [initialPaper, load, save, fail]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        save();
      }
    };
    const onHide = () => document.visibilityState === "hidden" && save();
    const onFocus = () => check().catch(fail);
    window.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("focus", onFocus);
    };
  }, [save, check, fail]);

  const open = async (path: string) => {
    setUndo(null); // decision 0004-6: opening another document ends the undo
    await save();
    try {
      if (await show(path)) timer.current = window.setTimeout(save, SAVE_DELAY_MS);
    } catch (e) {
      fail(e);
    }
  };

  const back = async () => {
    await save();
    onClose();
  };

  const changePaper = async (value: string) => {
    const next = value as Paper;
    if (next === paper) return;
    try {
      await writePaper(project, next);
      setPaper(next);
      // The editor rebuilds for the new paper; hand it the latest text, not the text it opened with.
      setDoc((d) => d && { ...d, text: text.current, key: Date.now() });
    } catch (e) {
      fail(e);
    }
  };

  // The open script as it is in the editor, saved or not (docs/0007-pdf-export.md decision 4).
  const exportScript = async () => {
    try {
      await exportPdf(text.current, paper, doc!.name);
    } catch (e) {
      setError(`The PDF was not made: ${(e as Error).message}`);
    }
  };

  // Conflict choices (docs/0002-storage-byos.md decision 3).
  const loadDisk = async () => {
    const path = current.current!;
    try {
      await deleteDraft(project.key, path);
      await show(path);
    } catch (e) {
      fail(e);
    }
  };
  const keepMine = async () => {
    const path = current.current!;
    blocked.current = false;
    try {
      base.current = await project.write(path, text.current, null);
      dirty.current = false;
      await deleteDraft(project.key, path);
      setStatus("saved");
    } catch (e) {
      fail(e);
    }
  };
  const keepCopy = async () => {
    const path = current.current!;
    try {
      await saveCopy(project, path, text.current);
      await deleteDraft(project.key, path);
      await load(() => path);
    } catch (e) {
      fail(e);
    }
  };

  // Decision 0004-5: writes only `name:`; never overwrites a file with the same slug.
  const createSheet = async (name: string) => {
    if (sheetBusy) return;
    setSheetBusy(name);
    try {
      const path = `characters/${slug(name)}.md`;
      await project.create(path, writeCharacter({ front: { name }, description: "", sections: [] })).catch((e) => {
        throw e instanceof AlreadyExistsError ? new Error(`Cannot create a sheet for ${name}: another character sheet already uses that file name.`) : e;
      });
      setCharacters((cs) => [...cs, { path, name }].sort(byCharacter));
      await open(path);
    } catch (e) {
      // Not a save failure of the open document, so only show the message.
      report(e);
    } finally {
      setSheetBusy(null);
    }
  };

  const list = cast(characters, Object.values(used).flat());
  const names = list.map((c) => ({ name: c.name, sheet: !!c.file }));

  // New character from the sidebar (docs/0004-character-sheet.md decision 8).
  const newCharacter = async (raw: string) => {
    if (busy.current) return;
    setAdding(false);
    const name = raw.trim().toUpperCase();
    if (!name) return;
    busy.current = true;
    try {
      const match = list.find((c) => c.name.toUpperCase() === name);
      if (match?.file) await open(match.file.path);
      // A name already used in a script keeps the script's spelling, as Create sheet does.
      else await createSheet(match?.name ?? name);
    } finally {
      busy.current = false;
    }
  };

  // Reload the lists and show the sheet in Edit, where rename and undo start.
  const reopen = async (path: string) => {
    await load(() => path);
    setMode("edit");
  };

  // Project-wide rename from the sheet (docs/0004-character-sheet.md decision 6, docs/0001-screenplay-editor.md decision 2).
  const rename: Rename = async (to) => {
    const path = current.current!;
    const from = doc!.name;
    if (!to) return "A character needs a name.";
    const other = list.find((c) => c.name.toUpperCase() === to && c.file?.path !== path);
    if (other) return `Another character is already called ${to}. Pick a different name, or press Esc to keep ${from}.`;
    const file = `characters/${slug(to)}.md`;
    try {
      if (file !== path && (await exists(project, file))) return `Another file already uses the file name for ${to}. Pick a different name, or press Esc to keep ${from}.`;
    } catch (e) {
      report(e);
      return null;
    }
    await save();
    if (dirty.current) return "Save this sheet before renaming it.";

    setUndo(null);
    const done: Undo["scripts"] = [];
    let changes = 0;
    try {
      // Every script is read, then every changed one written, at the same time (docs/0010-google-drive.md decision 9).
      const paths = (await listScripts(project)).map((f) => scriptPath(f.name));
      const disks = await Promise.all(paths.map((p) => project.read(p)));
      const writes = await Promise.allSettled(
        disks.map(async (disk, i) => {
          const r = renameCharacter(disk.text, from, to);
          if (!r.changes) return;
          done.push({ path: paths[i], text: disk.text, version: await project.write(paths[i], r.text, disk.version) });
          changes += r.changes;
        }),
      );
      const failed = writes.find((w) => w.status === "rejected");
      if (failed) throw failed.reason;
      await project.write(file, withName((await project.read(path)).text, to), file === path ? base.current : null);
      if (file !== path) await project.remove(path);
      setUndo({ from, to, changes, scripts: done, sheet: file });
      await reopen(file);
    } catch (e) {
      // Decision 0004-6: stop, name what changed, and let the undo bar put it back.
      const changed = done.map((d) => title(d.path)).join(", ") || "none";
      setUndo({ from, to, changes, scripts: done, sheet: path });
      if (!lost(e)) setError(`Rename stopped: ${(e as Error).message} Scripts already changed: ${changed}. Use Undo to put them back.`);
    }
    return null;
  };

  // Writes the old texts back with the conflict check and renames the sheet back (decision 0004-6).
  const undoRename = async () => {
    const u = undo!;
    setUndo(null);
    await save();
    const skipped: string[] = [];
    try {
      const writes = await Promise.allSettled(u.scripts.map((s) => project.write(s.path, s.text, s.version)));
      writes.forEach((w, i) => {
        if (w.status === "fulfilled") return;
        if (!(w.reason instanceof ConflictError)) throw w.reason;
        skipped.push(title(u.scripts[i].path));
      });
      // The sheet keeps edits made since the rename; only its name goes back.
      const file = `characters/${slug(u.from)}.md`;
      const sheetText = withName((await project.read(u.sheet)).text, u.from);
      let back = u.sheet;
      if (file === u.sheet) await project.write(u.sheet, sheetText, null);
      else if (await exists(project, file)) skipped.push(`the sheet (another file is called ${u.from})`);
      else {
        back = file;
        await project.write(file, sheetText, null);
        await project.remove(u.sheet);
      }
      await reopen(back);
      if (skipped.length) setError(`Undo skipped files that changed since the rename: ${skipped.join(", ")}.`);
    } catch (e) {
      if (!lost(e)) setError(`Undo stopped: ${(e as Error).message}`);
    }
  };

  // New script or rename from the name field (docs/0006-script-management.md decisions 2 and 3).
  const submitName = async (raw: string) => {
    if (!naming || busy.current) return;
    const from = naming.file;
    const name = raw.trim();
    if (!name || (from && name === title(from))) return setNaming(null);
    busy.current = true;
    setNaming({ file: from, error: null, busy: from ? "Renaming…" : "Creating…" });
    try {
      // The list on screen catches most names in use; create and rename refuse the rest.
      const bad = scriptNameError(name, scripts.filter((f) => scriptPath(f.name) !== from).map((f) => title(f.name)));
      if (bad) return setNaming({ file: from, error: bad });
      const path = scriptPath(`${name}.fountain`);
      if (!from) {
        await project.create(path, "");
        setNaming(null);
        setScripts(await listScripts(project));
        setUsed((u) => ({ ...u, [path]: [] }));
        await open(path);
        return;
      }
      const wasOpen = current.current === from;
      if (wasOpen) await save();
      // A draft means edits not on disk yet (a conflict, or left from an earlier session).
      if (await findDraft(project.key, from)) return setNaming({ file: from, error: `${title(from)} has unsaved edits. Open it and save them before renaming.` });
      setUndo(null); // a character rename undo holds the old script paths
      await project.rename(from, path);
      setNaming(null);
      setScripts(await listScripts(project));
      // The text is the same, so its speakers are too.
      setUsed(({ [from]: names = [], ...rest }) => ({ ...rest, [path]: names }));
      if (wasOpen) await show(path);
    } catch (e) {
      if (e instanceof AlreadyExistsError) return setNaming({ file: from, error: `A script called ${name} already exists.` });
      setNaming(null);
      report(e);
    } finally {
      busy.current = false;
    }
  };

  // Delete after the confirm dialog (docs/0006-script-management.md decision 4).
  // The dialog stays open, with "Deleting…" on its button, until the file is gone.
  const deleteScript = async () => {
    const path = deleting!;
    setUndo(null);
    const wasOpen = current.current === path;
    if (wasOpen) {
      window.clearTimeout(timer.current);
      current.current = null;
      dirty.current = false;
      setDoc(null);
      setStatus("saved");
    }
    try {
      await deleteDraft(project.key, path);
      await project.remove(path);
      setDeleting(null);
      const files = await listScripts(project);
      setScripts(files);
      setUsed((u) => {
        const rest = { ...u };
        delete rest[path];
        return rest;
      });
      const next = mostRecent(files);
      if (wasOpen && next) await open(next);
    } catch (e) {
      setDeleting(null);
      report(e);
    }
  };

  // Loading indicators (docs/0010-google-drive.md decision 9). Before the scripts list is read, the paper is loading too.
  const checking = initialPaper === undefined;
  const pageShown = useShown(pending !== null || !ready, checking);
  const scriptsShown = useShown(!ready, checking);
  const castShown = useShown(!castReady, checking);
  const sheetShown = useShown(sheetBusy !== null);
  const loadingSheet = pending ? isSheet(pending) : !!doc && isSheet(doc.path);
  const s = STATUS[status];
  const unsavedPath = status === "conflict" || status === "error" || status === "signed-out" ? doc?.path : undefined;
  const sheet = doc ? isSheet(doc.path) : false;
  const navItem = (active: boolean) =>
    `flex cursor-pointer items-center gap-2 rounded-[7px] px-2 text-left text-[13px] ${active ? "bg-white font-medium text-zinc-900 shadow-[0_0_0_1px_#E4E4E2,0_1px_2px_rgba(16,16,20,0.04)]" : "text-zinc-700 hover:bg-white"}`;

  return (
    <div className="flex h-screen flex-col bg-[#EDEDEB]">
      <header className="flex h-13 flex-none items-center justify-between gap-4 border-b border-[#E4E4E2] bg-white px-4">
        <div className="flex min-w-0 items-center gap-1.5">
          <Button variant="ghost" size="sm" className="text-zinc-600" onClick={back}><ChevronLeft aria-hidden />Projects</Button>
          <span aria-hidden className="text-[#D4D4D1]">/</span>
          <span className={`${SCRIPT_FONT} truncate px-1.5 text-sm font-bold`}>{project.name}</span>
          {drive && (
            <span title="This project saves to Google Drive" className="mr-1 inline-flex h-[22px] flex-none items-center gap-[5px] rounded-full bg-[#F4F4F2] px-2 text-xs font-medium text-zinc-600">
              <DriveLogo size={13} />Google Drive
            </span>
          )}
          {doc && (
            <>
              <span aria-hidden className="text-[#D4D4D1]">/</span>
              <span className={`truncate px-1.5 text-[13px] ${sheet ? SCRIPT_FONT : ""}`}>{doc.name}</span>
            </>
          )}
        </div>
        <div className="flex flex-none items-center gap-2">
          {/* View mode changes nothing, so it hides the save status unless something needs attention. */}
          {doc && (!sheet || mode === "edit" || status !== "saved") && (
            <span role="status" className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium ${s.pill}`}>
              <span aria-hidden className={`size-[7px] rounded-full ${s.dot}`} />{s.label}
            </span>
          )}
          {doc && !sheet && <span className="px-1.5 text-xs text-zinc-600">{pages} {pages === 1 ? "page" : "pages"}</span>}
          {sheet && <ModeSwitch mode={mode} onMode={setMode} />}
          {doc && !sheet && (
            <Button variant="outline" size="sm" className="h-7 gap-1.5 px-2.5 text-xs" onClick={exportScript}>
              <Download aria-hidden className="size-3.5" />Export PDF
            </Button>
          )}
          {doc && !sheet && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-7 gap-1 px-2.5 text-xs" aria-label={`Paper size: ${PAPER_LABEL[paper]}`}>
                {PAPER_LABEL[paper]}<ChevronDown aria-hidden className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuLabel className="text-[11px] font-semibold uppercase tracking-wide text-zinc-600">Paper size</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={paper} onValueChange={changePaper}>
                <DropdownMenuRadioItem value="a4" className="min-h-11 flex-col items-start gap-0.5">
                  <span className="text-[13px] font-medium">A4</span>
                  <span className="text-xs text-zinc-600">210 × 297 mm · UK, Europe, Asia</span>
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="letter" className="min-h-11 flex-col items-start gap-0.5">
                  <span className="text-[13px] font-medium">US Letter</span>
                  <span className="text-xs text-zinc-600">8.5 × 11 in · US industry standard</span>
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <p className="px-2 py-1.5 text-xs leading-normal text-zinc-600">Applies to every script in this project. Page breaks and page count change.</p>
            </DropdownMenuContent>
          </DropdownMenu>
          )}
        </div>
      </header>

      {status === "signed-out" && (
        <div role="alert" className="flex flex-none flex-wrap items-center gap-x-4 gap-y-3 border-b border-amber-200 bg-amber-50 py-3 pl-5 pr-4">
          <div className="flex min-w-[320px] flex-1 items-start gap-2.5">
            <CloudOff aria-hidden className="mt-px size-[18px] flex-none text-amber-700" />
            <div className="flex flex-col gap-0.5 text-[13px]">
              <span className="font-semibold text-amber-950">Reconnect to Google Drive to keep saving.</span>
              <span className="text-amber-800">Your changes are kept on this device until then.</span>
            </div>
          </div>
          <SignInButton size="sm">Reconnect</SignInButton>
        </div>
      )}
      {status === "conflict" && doc && (
        <div role="alert" className="flex flex-none flex-wrap items-center gap-x-4 gap-y-3 border-b border-amber-200 bg-amber-50 py-3 pl-5 pr-4">
          <div className="flex min-w-[320px] flex-1 items-start gap-2.5">
            <AlertTriangle aria-hidden className="mt-px size-[18px] flex-none text-amber-700" />
            <div className="flex flex-col gap-0.5 text-[13px]">
              <span className="font-semibold text-amber-950">{doc.name} changed {drive ? "in Google Drive" : "on disk"}</span>
              <span className="text-amber-800">Another device or app saved this {sheet ? "character sheet" : "script"} while you had unsaved edits. Autosave is paused until you choose.</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={loadDisk}>{drive ? "Load Google Drive version" : "Load disk version"}</Button>
            {/* A copy of a sheet would repeat its name, and names are unique (docs/0003-project-format.md decision 3). */}
            {!sheet && <Button size="sm" variant="outline" onClick={keepCopy}>Save mine as a copy</Button>}
            <Button size="sm" onClick={keepMine}>Keep mine</Button>
          </div>
        </div>
      )}
      {undo && (
        <div role="status" className="flex flex-none items-center gap-4 border-b border-[#E4E4E2] bg-white py-2.5 pl-5 pr-3">
          <div className="flex flex-1 flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px]">
            <Check aria-hidden className="size-[18px] flex-none text-green-600" />
            <span className="font-semibold text-zinc-900">
              Renamed <span className={SCRIPT_FONT}>{undo.from}</span> to <span className={SCRIPT_FONT}>{undo.to}</span>
            </span>
            <span className="text-zinc-600">
              {undo.changes} {undo.changes === 1 ? "change" : "changes"} in {undo.scripts.length} {undo.scripts.length === 1 ? "script" : "scripts"}
            </span>
          </div>
          <Button size="sm" variant="outline" onClick={undoRename}>Undo</Button>
          <Button size="icon-sm" variant="ghost" aria-label="Close" className="text-zinc-600" onClick={() => setUndo(null)}><X aria-hidden /></Button>
        </div>
      )}
      {error && <p role="alert" className="flex-none border-b border-red-200 bg-red-50 px-5 py-3 text-[13px] text-red-900">{error}</p>}

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-[248px] flex-none flex-col gap-[22px] overflow-y-auto border-r border-[#E4E4E2] bg-[#FAFAF9] px-3 py-4 md:flex">
          <nav aria-label="Scripts" className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between px-2 pb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-600">Scripts</span>
              <button type="button" aria-label="New script" onClick={() => setNaming({ file: null, error: null })} className="flex size-6 cursor-pointer items-center justify-center rounded-md text-zinc-600 hover:bg-[#EDEDEB] hover:text-zinc-900">
                <Plus aria-hidden className="size-3.5" />
              </button>
            </div>
            {naming && !naming.file && (
              <NameField initial="" label="New script name" hint="Enter to create · Esc to cancel" error={naming.error} busy={naming.busy} onSubmit={submitName} onCancel={() => setNaming(null)} />
            )}
            {scriptsShown && (
              <div aria-busy="true">
                <Hidden>Loading scripts</Hidden>
                <RowsSkeleton icon widths={[92, 128, 70]} />
              </div>
            )}
            {scripts.map((f) => {
              const path = scriptPath(f.name);
              const name = title(path);
              if (naming?.file === path)
                return <NameField key={f.name} initial={name} label={`Rename ${name}`} hint={`Enter to rename · Esc to keep ${name}`} error={naming.error} busy={naming.busy} onSubmit={submitName} onCancel={() => setNaming(null)} />;
              const active = doc?.path === path;
              return (
                <div key={f.name} className={`group h-[34px] pr-1 ${navItem(active)}`}>
                  <button type="button" onClick={() => open(path)} aria-current={active ? "page" : undefined} className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 text-left">
                    <FileText aria-hidden className={`size-[15px] flex-none ${active ? "text-zinc-700" : "text-zinc-500"}`} />
                    <span className="truncate">{name}</span>
                    {unsavedPath === path && <span aria-label="Not saved" className="ml-auto size-[7px] flex-none rounded-full bg-red-600" />}
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={`Actions for ${name}`}
                        className="flex size-[26px] flex-none cursor-pointer items-center justify-center rounded-md text-zinc-600 opacity-0 hover:bg-[#EDEDEB] hover:text-zinc-900 focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:bg-[#EDEDEB] data-[state=open]:opacity-100"
                      >
                        <MoreHorizontal aria-hidden className="size-[15px]" />
                      </button>
                    </DropdownMenuTrigger>
                    {/* Focus goes to the name field or the dialog, not back to this button. */}
                    <DropdownMenuContent align="start" className="w-44" onCloseAutoFocus={(e) => e.preventDefault()}>
                      <DropdownMenuItem className="text-[13px]" onSelect={() => setNaming({ file: path, error: null })}><Pencil aria-hidden />Rename</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className="text-[13px]" variant="destructive" onSelect={() => setDeleting(path)}><Trash2 aria-hidden />Delete…</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              );
            })}
          </nav>
            <nav aria-label="Characters" className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between px-2 pb-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-600">Characters</span>
                <button type="button" aria-label="New character" onClick={() => setAdding(true)} className="flex size-6 cursor-pointer items-center justify-center rounded-md text-zinc-600 hover:bg-[#EDEDEB] hover:text-zinc-900">
                  <Plus aria-hidden className="size-3.5" />
                </button>
              </div>
              {castShown && (
                <div aria-busy="true">
                  <Hidden>Loading characters</Hidden>
                  <RowsSkeleton icon={false} widths={[64, 88, 52]} />
                </div>
              )}
              {sheetBusy && !list.some((c) => c.name.toUpperCase() === sheetBusy.toUpperCase()) && (
                <div aria-busy="true" className="flex h-8 items-center justify-between gap-1.5 pl-2 pr-1">
                  <span className={`${SCRIPT_FONT} truncate text-[13px] text-zinc-600`}>{sheetBusy}</span>
                  {sheetShown && <Spinner className="size-3.5 flex-none text-zinc-500" />}
                </div>
              )}
              {adding && <NameField character initial="" label="New character name" hint="Enter to create · Esc to cancel" error={null} onSubmit={newCharacter} onCancel={() => setAdding(false)} />}
              {castReady && list.length === 0 && !adding && <p className="px-2 text-xs leading-5 text-zinc-500">Names you write in a script show here. Use + to add a character before you write them in.</p>}
              {castReady && list.map(({ name, file }) => {
                if (!file)
                  return (
                    <div key={name} className="flex h-8 items-center justify-between gap-1.5 pl-2 pr-1">
                      <span className={`${SCRIPT_FONT} truncate text-[13px] text-zinc-600`}>{name}</span>
                      <button
                        type="button"
                        onClick={() => createSheet(name)}
                        disabled={!!sheetBusy}
                        aria-busy={sheetBusy === name || undefined}
                        aria-label={`Create sheet for ${name}`}
                        className="inline-flex h-6 flex-none cursor-pointer items-center gap-1 rounded-md border border-dashed border-[#D4D4D1] px-2 text-[11px] font-medium text-zinc-600 hover:bg-white disabled:cursor-default disabled:opacity-60"
                      >
                        {sheetShown && sheetBusy === name ? <><Spinner className="size-[11px]" />Creating…</> : "Create sheet"}
                      </button>
                    </div>
                  );
                const active = doc?.path === file.path;
                return (
                  <button key={file.path} type="button" onClick={() => open(file.path)} aria-current={active ? "page" : undefined} className={`h-8 ${SCRIPT_FONT} ${navItem(active)}`}>
                    <span className="truncate">{name}</span>
                    {unsavedPath === file.path && <span aria-label="Not saved" className="ml-auto size-[7px] flex-none rounded-full bg-red-600" />}
                  </button>
                );
              })}
            </nav>
        </aside>
        <main className="min-w-0 flex-1 overflow-auto">
          {pageShown && (
            <div aria-busy="true">
              <Hidden>{`Loading ${pending ? (characters.find((c) => c.path === pending)?.name ?? title(pending)) : project.name}`}</Hidden>
              {loadingSheet ? <SheetSkeleton /> : <PageSkeleton paper={paper} />}
            </div>
          )}
          {!pageShown && doc && sheet && <CharacterSheet key={doc.key} initial={doc.text} mode={mode} onMode={setMode} onChange={onChange} onRename={rename} />}
          {!pageShown && doc && !sheet && <Editor key={doc.key} initial={doc.text} paper={paper} names={names} onChange={onChange} onPages={setPages} />}
          {!pageShown && !doc && ready && scripts.length === 0 && (
            // Decision 0006-5.
            <div className="flex h-full items-center justify-center p-6">
              <div className="flex w-80 flex-col items-center gap-4 text-center">
                <div aria-hidden className="flex size-12 items-center justify-center rounded-xl bg-white shadow-[0_0_0_1px_#E4E4E2,0_1px_2px_rgba(16,16,20,0.04)]">
                  <FileText className="size-[22px] text-zinc-600" />
                </div>
                <div className="flex flex-col gap-1.5">
                  <h2 className="text-base font-semibold text-zinc-900">No scripts yet</h2>
                  <p className="text-[13px] leading-5 text-zinc-600">Start a script in this project. Your characters stay as they are.</p>
                </div>
                <Button onClick={() => setNaming({ file: null, error: null })}><Plus aria-hidden />New script</Button>
              </div>
            </div>
          )}
        </main>
      </div>

      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent showCloseButton={false} className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Delete {deleting ? title(deleting) : ""}?</DialogTitle>
            <DialogDescription>{drive ? "It moves to your Google Drive trash." : "The file is removed from your project folder. This cannot be undone."}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>Cancel</Button>
            <BusyButton variant="destructive" busyText="Deleting…" onClick={deleteScript}>Delete</BusyButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
