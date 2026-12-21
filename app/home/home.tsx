"use client";

// Home page: recent projects, Google Drive projects, new project, open folder
// (design: docs/design/home/, docs/0010-google-drive.md decision 7).
import { type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronRight, Cloud, CloudOff, FileText, Folder, FolderX, Lock, MoreHorizontal, Monitor, Plus, RotateCw, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AppMark } from "@/components/app-mark";
import { DriveLogo } from "@/components/drive-logo";
import { GitHubMark } from "@/components/github-mark";
import { Bar, BusyButton, Hidden, SignInButton, useShown } from "@/components/loading";
import { createProject, forgetProject, nameError, openProject } from "./project";
import { accountEmail, DriveFolder, type DriveProjectInfo, ForeignFilesError, listProjects, myDrive, newProject } from "../storage/drive";
import { google, isConnected, SignedOutError, signIn } from "../storage/google";
import { fromRecent, type LocalFolder, localSupported, pickFolder } from "../storage/local";
import { listRecent, removeRecent, type Recent } from "../storage/recent";
import { AlreadyExistsError, NotFoundError } from "../storage/storage";
import { ProjectScreen } from "../project/screen";

// "signed-out": a Drive project while Google Drive is not connected.
type Status = "ready" | "needs-access" | "missing" | "signed-out";
type Row = Recent & { status: Status; opened: string };
type Opened = LocalFolder | DriveFolder;
type Paper = "a4" | "letter";

const SCRIPT_FONT = "font-[family-name:var(--font-script)]";
// How long to wait for the browser's answer to a permission request before offering the folder picker.
const ASK_HINT_MS = 2000;
const LOCAL_BROWSERS = "Folders on your computer work in Chrome, Edge, Opera, Vivaldi and Arc on desktop.";

// null on the server (static build), then the real answer in the browser.
const noop = () => () => {};
function useSupported(): boolean | null {
  return useSyncExternalStore(noop, localSupported, () => null);
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
function ago(t: number): string {
  const s = (t - Date.now()) / 1000;
  for (const [unit, n] of UNITS) if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), unit);
  return "just now";
}

// A Drive project's status depends on the connection and the Drive list, so it is worked out when shown.
async function loadRows(): Promise<Row[]> {
  const recent = await listRecent();
  return Promise.all(recent.map(async (r) => ({ ...r, status: r.kind === "local" ? await fromRecent(r).status() : "ready", opened: ago(r.openedAt) })));
}

export function Home() {
  const supported = useSupported();
  if (supported === null) return null;
  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAF9] text-zinc-900">
      <Projects local={supported} />
    </div>
  );
}

function Header() {
  return (
    <header className="border-b border-[#EBEBE9] bg-white">
      <div className="mx-auto flex h-14 max-w-[1120px] items-center justify-between gap-4 px-4 sm:h-15 sm:px-8">
        <div className="flex items-center gap-2.5">
          <div className="flex size-7 items-center justify-center rounded-[7px] bg-zinc-900">
            <AppMark />
          </div>
          <span className="text-[15px] font-semibold tracking-tight">Initial Draft</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-2 text-[13px] text-zinc-600 sm:flex">
            <Lock aria-hidden className="size-[15px]" />
            Files stay in your own storage
          </div>
          <a
            href="https://github.com/sugan96/initial-draft"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Source code on GitHub"
            title="Source code on GitHub"
            className="flex size-9 items-center justify-center rounded-md text-zinc-600 hover:bg-accent hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <GitHubMark size={18} />
          </a>
        </div>
      </div>
    </header>
  );
}

// The query a failed Google sign-in comes back with (docs/0010-google-drive.md decision 7).
const signInFailedNow = () => new URLSearchParams(window.location.search).get("drive") === "error";

function Projects({ local }: { local: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [opened, setOpened] = useState<{ project: Opened; paper: Paper } | null>(null);
  const [opening, setOpening] = useState<Opened | null>(null); // checked before it opens; slow on Drive
  const openingShown = useShown(opening !== null);
  const [repick, setRepick] = useState(false); // the banner offers the folder picker
  const attempt = useRef(0); // counts open() calls, so an answer to an older request is ignored
  const [connected, setConnected] = useState<boolean | null>(null); // null until the token endpoint answers
  const [drive, setDrive] = useState<DriveProjectInfo[] | null>(null); // null while loading
  const [driveError, setDriveError] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null); // for "Connected as"; null when Drive did not give it
  const [signInFailed, setSignInFailed] = useState(signInFailedNow);
  const [deleting, setDeleting] = useState<Opened | null>(null); // the project in the delete dialog

  const load = async () => setRows(await loadRows());

  const loadDrive = useCallback(async () => {
    // An error stays on screen while Retry runs, so its button shows "Retrying…".
    setDrive(null);
    try {
      setDrive(await listProjects(myDrive));
      setDriveError(null);
    } catch (e) {
      if (e instanceof SignedOutError) setConnected(false);
      else setDriveError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    // Shown once: a reload must not show the sign-in error again.
    const url = new URL(window.location.href);
    if (url.searchParams.has("drive")) {
      url.searchParams.delete("drive");
      window.history.replaceState(null, "", url);
    }
    loadRows().then(setRows, (e) => setError(`Could not read recent projects: ${(e as Error).message}`));
    isConnected().then((c) => {
      setConnected(c);
      if (!c) return;
      void loadDrive();
      void accountEmail(myDrive).then(setEmail);
    });
  }, [loadDrive]);

  // Access to a recent folder (docs/0002-storage-byos.md decision 4). The browser's permission dialog is not
  // reliable: Arc does not show it, and Chrome skips it when file editing is blocked for the site or the dialog
  // was dismissed several times. The request then answers "not granted" or never answers. The folder picker
  // gives access in every supported browser, so the banner offers it in both cases.
  const open = async (folder: LocalFolder) => {
    const mine = ++attempt.current;
    const offerPicker = (message: string) => {
      setError(message);
      setRepick(true);
    };
    setError(null);
    setRepick(false);
    const slow = window.setTimeout(() => {
      if (mine === attempt.current) offerPicker(`Waiting for the browser to ask for access to ${folder.name}. If no dialog shows, pick the folder again.`);
    }, ASK_HINT_MS);
    try {
      const granted = await folder.access();
      window.clearTimeout(slow);
      if (mine !== attempt.current) return; // the writer picked a folder while this request was waiting
      if (!granted) return offerPicker(`The browser did not give access to ${folder.name}. Pick the folder again to give access.`);
      setError(null);
      setRepick(false);
      setOpening(folder);
      const paper = await openProject(folder);
      if (mine !== attempt.current) return;
      await folder.remember();
      setOpened({ project: folder, paper });
      setOpening(null);
    } catch (e) {
      window.clearTimeout(slow);
      if (mine !== attempt.current) return;
      setOpening(null);
      setError(`${folder.name}: ${(e as Error).message}`);
      await load();
    }
  };

  const openDrive = async (folder: DriveFolder) => {
    const mine = ++attempt.current;
    setError(null);
    setRepick(false);
    setOpening(folder);
    try {
      const paper = await openProject(folder);
      if (mine !== attempt.current) return;
      await folder.remember();
      setOpened({ project: folder, paper });
      setOpening(null);
    } catch (e) {
      if (mine !== attempt.current) return;
      setOpening(null);
      if (e instanceof SignedOutError) setConnected(false);
      setError(`${folder.name}: ${(e as Error).message}`);
    }
  };

  const openFolder = async () => {
    try {
      const folder = await pickFolder("open-project");
      if (folder) await open(folder);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const remove = async (key: string) => {
    await removeRecent(key);
    await load();
  };

  const disconnect = async () => {
    setError(null);
    try {
      await google.signOut();
      setConnected(false);
      setDrive(null);
      setEmail(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const statusOf = (r: Row): Status => {
    if (r.kind === "local") return r.status;
    if (connected === false) return "signed-out";
    // Only a loaded list can say a project is gone; while it loads or after it failed, the card stays ready.
    return drive && !drive.some((p) => p.id === r.ref) ? "missing" : "ready";
  };
  const openRow = (r: Row) => {
    if (r.kind === "local") return open(fromRecent(r));
    if (statusOf(r) === "signed-out") return signIn();
    return openDrive(new DriveFolder(myDrive, r.ref as string, r.name));
  };
  const openListed = (p: DriveProjectInfo) => openDrive(new DriveFolder(myDrive, p.id, p.name));
  // Not offered for a Drive project while Google Drive is not connected (docs/0011-delete-project.md decision 1).
  const deleteRow = (r: Row) => (r.kind === "local" ? () => setDeleting(fromRecent(r)) : statusOf(r) === "ready" ? () => setDeleting(new DriveFolder(myDrive, r.ref as string, r.name)) : undefined);
  const deleteListed = (p: DriveProjectInfo) => setDeleting(new DriveFolder(myDrive, p.id, p.name));

  // The same key while it is checked and once it opens, so the skeleton stays and the screen is not made again.
  if (opened) return <ProjectScreen key={opened.project.key} project={opened.project} paper={opened.paper} onClose={() => { setOpened(null); void load(); if (connected) void loadDrive(); }} />;
  if (opening && openingShown) return <ProjectScreen key={opening.key} project={opening} onClose={() => { ++attempt.current; setOpening(null); }} />;

  // Until the first connection check answers, the layout of these screens is not known (decision 9).
  if (rows === null || (connected === null && (!local || rows.length === 0))) {
    return (
      <>
        <Header />
        <HomeSkeleton />
      </>
    );
  }

  const banners = (
    <>
      {signInFailed && (
        <ErrorBanner message="Google sign-in did not finish. Try again." onClose={() => setSignInFailed(false)}>
          <SignInButton variant="outline" size="sm" className="flex-none"><DriveLogo size={14} />Connect Google Drive</SignInButton>
        </ErrorBanner>
      )}
      {error && (
        <ErrorBanner message={error} onClose={() => setError(null)}>
          {repick && <Button variant="outline" size="sm" className="flex-none" onClick={openFolder}><Folder aria-hidden />Pick folder</Button>}
        </ErrorBanner>
      )}
    </>
  );
  const dialog = (
    <>
      <NewProjectDialog
        open={creating}
        onOpenChange={setCreating}
        local={local}
        connected={!!connected}
        onCreated={async (folder) => {
          setCreating(false);
          await folder.remember();
          setOpened({ project: folder, paper: "a4" });
        }}
      />
      {deleting && (
        <DeleteProjectDialog
          key={deleting.key}
          project={deleting}
          onClose={() => setDeleting(null)}
          onChanged={() => {
            void load();
            if (connected) void loadDrive();
          }}
        />
      )}
    </>
  );
  const driveList = { projects: drive, error: driveError, onOpen: openListed, onRetry: loadDrive, onDelete: deleteListed };

  if (!local) {
    return (
      <>
        <Header />
        {connected ? (
          <DriveOnly {...driveList} email={email} banners={banners} onNew={() => setCreating(true)} onDisconnect={disconnect} />
        ) : (
          <NoFolders banners={banners} />
        )}
        {dialog}
      </>
    );
  }

  // Once Drive is in use, each card says where its project lives.
  const showWhere = connected || rows.some((r) => r.kind === "drive");

  return (
    <>
      <Header />
      {rows.length === 0 && !connected ? (
        <>
          <Empty onNew={() => setCreating(true)} onOpen={openFolder} />
          {(error || signInFailed) && <div className="mx-auto flex max-w-[560px] flex-col gap-3 px-6">{banners}</div>}
        </>
      ) : (
        <main className="mx-auto flex max-w-[1120px] flex-col gap-8 px-8 pb-16 pt-14">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div className="flex flex-col gap-1.5">
              <h1 className="text-[30px] font-semibold tracking-tight">Projects</h1>
              <p className="text-[15px] text-zinc-600">{showWhere ? "Recent projects in this browser." : "Recent projects on this computer."}</p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Button variant="outline" className="h-10" onClick={openFolder}><Folder aria-hidden />Open folder</Button>
              <Button className="h-10" onClick={() => setCreating(true)}><Plus aria-hidden />New project</Button>
            </div>
          </div>
          {banners}
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-5">
            <li className="flex">
              <NewCard onClick={() => setCreating(true)} text={connected ? "On this computer or in Google Drive" : "Create a folder for a new script"} />
            </li>
            {rows.map((r) => (
              <ProjectCard key={r.key} row={r} status={statusOf(r)} showWhere={showWhere} onOpen={() => openRow(r)} onRemove={() => remove(r.key)} onDelete={deleteRow(r)} />
            ))}
          </ul>
          {connected !== false ? (
            <section aria-labelledby="gd-title" className="flex flex-col gap-3">
              <div className="flex min-h-8 items-end justify-between gap-4">
                <div className="flex flex-col gap-1">
                  <h2 id="gd-title" className="flex items-center gap-2 text-lg font-semibold tracking-tight"><DriveLogo size={18} />Google Drive</h2>
                  {connected && email && <p className="text-sm text-zinc-600">Connected as {email}</p>}
                </div>
                {connected && <BusyButton variant="ghost" size="sm" className="text-[13px] text-zinc-600" busyText="Disconnecting…" onClick={disconnect}>Disconnect</BusyButton>}
              </div>
              {/* While the first check runs, the list area waits as if it loads. */}
              <DriveList {...driveList} projects={connected ? drive : null} rows />
            </section>
          ) : (
            <section aria-labelledby="gd-title" className="flex items-center gap-4 rounded-xl border border-[#E8E8E6] bg-white px-6 py-5">
              <div className="flex size-10 flex-none items-center justify-center rounded-[10px] border border-[#E4E4E2] bg-[#F4F4F2]"><DriveLogo size={20} /></div>
              <div className="flex flex-1 flex-col gap-1">
                <h2 id="gd-title" className="text-[15px] font-semibold">Google Drive</h2>
                <p className="text-sm text-zinc-600">Keep projects in your Google Drive and open them on any device.</p>
              </div>
              <SignInButton variant="outline" className="h-10">Connect Google Drive</SignInButton>
            </section>
          )}
          <p className="border-t border-[#EBEBE9] pt-2 text-[13px] text-zinc-600">
            {connected
              ? "The recent list is kept only in this browser. Your Google Drive projects show on every device where you connect."
              : "Each project is a folder on your computer or in your Google Drive. This list is kept only in this browser."}
          </p>
        </main>
      )}
      {dialog}
    </>
  );
}

function ErrorBanner({ message, onClose, children }: { message: string; onClose: () => void; children?: ReactNode }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
      <span className="flex-1">{message}</span>
      {children}
      <button type="button" aria-label="Dismiss" onClick={onClose} className="cursor-pointer rounded p-0.5 text-red-800 hover:bg-red-100"><X aria-hidden className="size-4" /></button>
    </div>
  );
}

// `short`: next to cards with the name only, so the row is as tall as those cards.
function NewCard({ onClick, text, short = false }: { onClick: () => void; text: string; short?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`flex ${short ? "" : "min-h-[268px]"} flex-1 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-[1.5px] border-dashed border-[#D4D4D1] p-6 text-zinc-700 hover:border-zinc-400 hover:bg-white`}>
      <span className="flex size-10 items-center justify-center rounded-full border border-[#E4E4E2] bg-white shadow-xs"><Plus aria-hidden className="size-[18px]" /></span>
      <span className="text-sm font-semibold text-zinc-900">New project</span>
      <span className="text-[13px] text-zinc-600">{text}</span>
    </button>
  );
}

function PagePreview() {
  const bar = "h-[3px] rounded-sm bg-[#D4D4D1]";
  return (
    <div className="flex h-[168px] items-end justify-center border-b border-[#EDEDEB] bg-[#F4F4F2]">
      <div aria-hidden className="flex h-[150px] w-[132px] flex-col gap-1.5 rounded-t-[3px] bg-white pl-[18px] pr-3.5 pt-4 shadow-[0_0_0_1px_rgba(16,16,20,0.06),0_6px_16px_rgba(16,16,20,0.08)]">
        <div className="h-1 w-[62px] rounded-sm bg-zinc-700" />
        <div className={`${bar} w-[92px]`} />
        <div className={`${bar} w-20`} />
        <div className="ml-[34px] mt-1.5 h-[3px] w-7 rounded-sm bg-zinc-500" />
        <div className={`${bar} ml-[18px] w-14`} />
        <div className={`${bar} ml-[18px] w-12`} />
        <div className={`${bar} mt-1.5 w-[88px]`} />
      </div>
    </div>
  );
}

const CARD = "relative flex flex-col overflow-hidden rounded-xl border border-[#E8E8E6] bg-white shadow-[0_1px_2px_rgba(16,16,20,0.04),0_4px_12px_rgba(16,16,20,0.04)] hover:border-zinc-300";
const PILL = "inline-flex items-center gap-1.5 self-start rounded-full border border-amber-200 bg-yellow-50 px-2.5 py-0.5 text-xs font-medium text-yellow-800";

function ProjectCard({ row, status, showWhere, onOpen, onRemove, onDelete }: { row: Row; status: Status; showWhere: boolean; onOpen: () => void; onRemove: () => void; onDelete?: () => void }) {
  const drive = row.kind === "drive";
  if (status === "missing") {
    const Gone = drive ? CloudOff : FolderX;
    return (
      <li className="flex flex-col overflow-hidden rounded-xl border border-[#E8E8E6] bg-white">
        <div className="flex h-[168px] items-center justify-center border-b border-[#EDEDEB] bg-[#FAFAF9] text-zinc-400"><Gone aria-hidden className="size-10" strokeWidth={1.5} /></div>
        <div className="flex flex-col gap-2 px-4 pb-4 pt-3.5">
          <div className="flex flex-col gap-1">
            <span className={`${SCRIPT_FONT} text-base font-bold text-zinc-500`}>{row.name}</span>
            <span className="text-[13px] text-zinc-600">Opened {row.opened}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-800">{drive ? "Not in Google Drive" : "Folder not found"}</span>
            <Button variant="outline" size="sm" onClick={onRemove}>Remove</Button>
          </div>
        </div>
      </li>
    );
  }
  return (
    <li className={CARD}>
      <button type="button" onClick={onOpen} className="flex cursor-pointer flex-col text-left">
        <PagePreview />
        <div className="flex flex-col gap-2 px-4 pb-4 pt-3.5">
          <div className="flex flex-col gap-1">
            <span className={`${SCRIPT_FONT} text-base font-bold`}>{row.name}</span>
            <span className="text-[13px] text-zinc-600">Opened {row.opened}</span>
            {showWhere && status === "ready" && (
              <span className="mt-1 flex items-center gap-1.5 text-xs font-medium text-zinc-600">
                {drive ? <><DriveLogo size={14} />Google Drive</> : <><Monitor aria-hidden className="size-3.5" />On this computer</>}
              </span>
            )}
          </div>
          {status === "needs-access" && <span className={PILL}><Lock aria-hidden className="size-3" />Click to allow access</span>}
          {status === "signed-out" && <span className={PILL}><DriveLogo size={12} />Click to connect Google Drive</span>}
        </div>
      </button>
      <ProjectMenu name={row.name} onRemove={onRemove} onDelete={onDelete} className="absolute right-2 top-2 size-8 bg-white/90" />
    </li>
  );
}

// The ⋯ menu of a project card or row (docs/0011-delete-project.md decision 1).
function ProjectMenu({ name, onRemove, onDelete, className }: { name: string; onRemove?: () => void; onDelete?: () => void; className: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`More actions for ${name}`} className={`text-zinc-600 ${className}`}>
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onRemove && <DropdownMenuItem onSelect={onRemove}>Remove from list</DropdownMenuItem>}
        {onDelete && <DropdownMenuItem variant="destructive" onSelect={onDelete}><Trash2 aria-hidden />Delete project…</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Skeleton rows for the Drive project list (docs/design/home/drive-list-states.html).
function ListSkeleton({ label = "Loading your Google Drive projects" }: { label?: string }) {
  if (!useShown(true)) return null;
  return (
    <div aria-busy="true" className={`overflow-hidden ${BOX}`}>
      <Hidden>{label}</Hidden>
      {[[120, 84], [150, 72], [96, 90]].map(([a, b]) => (
        <div key={a} className="flex h-14 items-center gap-3 border-b border-[#EDEDEB] px-4 last:border-b-0">
          <Bar className="size-4 rounded" />
          <Bar className="h-2.5 rounded-[5px]" style={{ width: a }} />
          <Bar className="ml-auto h-2.5 rounded-[5px]" style={{ width: b }} />
        </div>
      ))}
    </div>
  );
}

// Before the first connection check answers: the title, the main button and the list, as skeletons (docs/design/home/loading-states.html).
function HomeSkeleton() {
  if (!useShown(true)) return null;
  return (
    <main aria-busy="true" className="mx-auto flex w-full max-w-[1120px] flex-col gap-5 px-4 pb-10 pt-7 sm:gap-8 sm:px-8 sm:pb-16 sm:pt-14">
      <Hidden>Loading</Hidden>
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2.5">
          <Bar className="h-[26px] w-[130px] rounded-md sm:h-[30px]" />
          <Bar className="h-3 w-[200px] rounded-[5px]" />
        </div>
        <Bar className="h-11 w-full rounded-lg sm:h-10 sm:w-[140px]" />
      </div>
      <ListSkeleton label="Loading" />
    </main>
  );
}

type DriveListProps = { projects: DriveProjectInfo[] | null; error: string | null; onOpen: (p: DriveProjectInfo) => void; onRetry: () => void; onDelete: (p: DriveProjectInfo) => void };
const BOX = "rounded-xl border border-[#E8E8E6] bg-white shadow-[0_1px_2px_rgba(16,16,20,0.04)]";

// The writer's Drive projects as rows, with loading, empty and error states (docs/design/home/drive-list-states.html).
// `rows`: show the projects as rows at every width; else only on a phone (the caller shows cards above that).
function DriveList({ projects, error, onOpen, onRetry, onDelete, rows = false }: DriveListProps & { rows?: boolean }) {
  if (error) {
    return (
      <div role="alert" className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 py-3 pl-4 pr-3 text-sm text-red-900">
        <span className="flex-1">{error}</span>
        <BusyButton variant="outline" size="sm" className="flex-none" busyText="Retrying…" onClick={onRetry}><RotateCw aria-hidden />Retry</BusyButton>
      </div>
    );
  }
  if (!projects) return <ListSkeleton />;
  if (projects.length === 0) {
    return (
      <div className={`flex flex-col items-center gap-1.5 px-6 py-8 text-center ${BOX}`}>
        <p className="text-sm font-semibold">No projects in Google Drive yet</p>
        <p className="text-[13px] leading-normal text-zinc-600">Choose Google Drive when you create a new project.</p>
      </div>
    );
  }
  return (
    <ul className={`overflow-hidden ${BOX} ${rows ? "" : "sm:hidden"}`}>
      {projects.map((p) => (
        <li key={p.id} className="flex items-center border-b border-[#EDEDEB] pr-2 last:border-b-0 hover:bg-[#FAFAF9]">
          <button type="button" onClick={() => onOpen(p)} className="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2.5 pl-4 pr-1 text-left">
            {rows && <FileText aria-hidden className="size-4 flex-none text-zinc-500" />}
            <span className={`${SCRIPT_FONT} flex-1 truncate font-bold ${rows ? "text-[15px]" : "text-base"}`}>{p.name}</span>
            <ChevronRight aria-hidden className={`flex-none text-zinc-400 ${rows ? "size-4" : "size-[18px]"}`} />
          </button>
          <ProjectMenu name={p.name} onDelete={() => onDelete(p)} className={`flex-none ${rows ? "size-8" : "size-10"}`} />
        </li>
      ))}
    </ul>
  );
}

// Browser without local folders, connected: Google Drive projects only (docs/design/home/drive-only.html).
function DriveOnly({ banners, email, onNew, onDisconnect, ...list }: DriveListProps & { banners: ReactNode; email: string | null; onNew: () => void; onDisconnect: () => void }) {
  return (
    <main className="mx-auto flex w-full max-w-[1120px] flex-col gap-5 px-4 pb-10 pt-7 sm:gap-8 sm:px-8 sm:pb-16 sm:pt-14">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1 sm:gap-1.5">
          <h1 className="text-[26px] font-semibold tracking-tight sm:text-[30px]">Projects</h1>
          <p className="text-[15px] text-zinc-600">Your projects in Google Drive.</p>
        </div>
        <Button className="h-11 text-[15px] sm:h-10 sm:text-sm" onClick={onNew}><Plus aria-hidden />New project</Button>
      </div>
      {banners}
      {list.projects && list.projects.length > 0 && !list.error && (
        <ul className="hidden grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-5 sm:grid">
          <li className="flex"><NewCard short onClick={onNew} text="Create a project in Google Drive" /></li>
          {list.projects.map((p) => (
            <li key={p.id} className={CARD}>
              <button type="button" onClick={() => list.onOpen(p)} className="flex cursor-pointer flex-col text-left">
                <PagePreview />
                <span className={`${SCRIPT_FONT} px-4 pb-4 pt-3.5 text-base font-bold`}>{p.name}</span>
              </button>
              <ProjectMenu name={p.name} onDelete={() => list.onDelete(p)} className="absolute right-2 top-2 size-8 bg-white/90" />
            </li>
          ))}
        </ul>
      )}
      <DriveList {...list} />
      <div className="flex flex-col items-start gap-1.5 border-t border-[#EBEBE9] pt-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:pt-2">
        <p className="text-[13px] leading-normal text-zinc-600">{LOCAL_BROWSERS}</p>
        <div className="flex flex-none flex-col items-start sm:flex-row sm:items-center sm:gap-1">
          {email && <p className="text-[13px] text-zinc-600">Connected as {email}</p>}
          <BusyButton variant="ghost" className="-ml-4 h-11 flex-none text-[13px] text-zinc-600 sm:ml-0 sm:h-8" busyText="Disconnecting…" onClick={onDisconnect}>Disconnect</BusyButton>
        </div>
      </div>
    </main>
  );
}

// Browser without local folders, not connected (docs/design/home/no-local-folders.html).
function NoFolders({ banners }: { banners: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-[520px] flex-col gap-4 px-4 py-8 sm:px-6 sm:py-18">
      {banners}
      <div className="overflow-hidden rounded-[14px] border border-[#E8E8E6] bg-white shadow-[0_1px_2px_rgba(16,16,20,0.04),0_8px_24px_rgba(16,16,20,0.05)]">
        <div className="flex flex-col gap-5 px-5 py-6 sm:p-7">
          <div className="flex size-10 items-center justify-center rounded-[10px] border border-[#E4E4E2] bg-[#F4F4F2]"><DriveLogo size={20} /></div>
          <div className="flex flex-col gap-2">
            <h1 className="text-[21px] font-semibold leading-snug tracking-tight sm:text-[22px]">Write in this browser with Google Drive</h1>
            <p className="text-[15px] leading-relaxed text-zinc-600">Keep projects in your Google Drive and open them on any device.</p>
          </div>
          <div className="flex flex-col gap-2.5">
            <SignInButton className="h-11 text-[15px]">Connect Google Drive</SignInButton>
            <p className="text-[13px] leading-normal text-zinc-600">Initial Draft can open only the files it creates in your Google Drive.</p>
          </div>
        </div>
        <p className="border-t border-[#EDEDEB] bg-[#FAFAF9] px-5 py-3.5 text-[13px] leading-normal text-zinc-600 sm:px-7 sm:py-4">{LOCAL_BROWSERS}</p>
      </div>
    </main>
  );
}

function Empty({ onNew, onOpen }: { onNew: () => void; onOpen: () => void }) {
  const points = [
    { icon: FileText, title: "Plain Fountain files", text: "Open them in any screenwriting app." },
    { icon: Cloud, title: "Sync with your cloud", text: "Use a Dropbox, iCloud or Drive folder." },
    { icon: Lock, title: "No account needed", text: "Nothing is stored on our servers." },
  ];
  return (
    <main className="mx-auto flex max-w-[560px] flex-col items-center gap-7 px-6 py-18 text-center">
      <div aria-hidden className="relative h-[120px] w-[150px]">
        <div className="absolute left-[22px] top-2.5 h-[110px] w-[92px] -rotate-6 rounded bg-[#F4F4F2] shadow-[0_0_0_1px_rgba(16,16,20,0.06)]" />
        <div className="absolute left-9 top-1 flex h-28 w-[92px] flex-col gap-1.5 rounded bg-white px-3 py-3.5 shadow-[0_0_0_1px_rgba(16,16,20,0.07),0_10px_24px_rgba(16,16,20,0.10)]">
          <div className="h-1 w-11 rounded-sm bg-zinc-700" />
          <div className="h-[3px] w-16 rounded-sm bg-[#D4D4D1]" />
          <div className="ml-6 mt-1 h-[3px] w-[22px] rounded-sm bg-zinc-500" />
          <div className="ml-3 h-[3px] w-10 rounded-sm bg-[#D4D4D1]" />
          <div className="mt-1 h-[3px] w-[58px] rounded-sm bg-[#D4D4D1]" />
        </div>
      </div>
      <div className="flex flex-col gap-2.5">
        <h1 className="text-[30px] font-semibold tracking-tight">Write your first screenplay</h1>
        <p className="text-base leading-relaxed text-zinc-600">A project is a folder on your computer or in your Google Drive. Your scripts and character sheets live there as plain files you own.</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2.5">
        <Button className="h-11 px-[18px] text-[15px]" onClick={onNew}><Plus aria-hidden />New project</Button>
        <Button variant="outline" className="h-11 px-4 text-[15px]" onClick={onOpen}><Folder aria-hidden />Open existing folder</Button>
        <SignInButton variant="outline" className="h-11 px-4 text-[15px]"><DriveLogo size={16} />Connect Google Drive</SignInButton>
      </div>
      <ul className="mt-2 grid w-full grid-cols-1 gap-4 border-t border-[#EBEBE9] pt-5 text-left sm:grid-cols-3">
        {points.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex flex-col gap-1.5">
            <Icon aria-hidden className="size-[18px] text-zinc-700" />
            <span className="text-[13px] font-semibold">{title}</span>
            <span className="text-[13px] leading-normal text-zinc-600">{text}</span>
          </li>
        ))}
      </ul>
    </main>
  );
}

const OPTION = "flex cursor-pointer items-start gap-2.5 rounded-[10px] border-[1.5px] bg-white px-3.5 py-3";

// `local`: this browser has local folders, so the writer chooses where to save. Without them the project goes to Google Drive.
function NewProjectDialog({ open, onOpenChange, onCreated, local, connected }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (folder: Opened) => void; local: boolean; connected: boolean }) {
  const [name, setName] = useState("");
  const [place, setPlace] = useState<"local" | "drive">(local ? "local" : "drive");
  const [parent, setParent] = useState<LocalFolder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [taken, setTaken] = useState<string | null>(null); // the name is already a project in Google Drive
  const [busy, setBusy] = useState(false);
  const trimmed = name.trim();
  const invalid = name ? nameError(name) : null;
  const nameProblem = invalid ?? taken;
  const toDrive = place === "drive";

  const choose = async () => {
    try {
      const folder = await pickFolder("new-project");
      if (!folder) return;
      setParent(folder);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (nameError(name) || (toDrive ? !connected : !parent)) return;
    setBusy(true);
    setError(null);
    let driveTaken = false;
    try {
      const folder: Opened = toDrive
        ? await createProject(name, (n) => newProject(myDrive, n).catch((err) => {
            driveTaken = err instanceof AlreadyExistsError;
            throw err;
          }))
        : await createProject(name, (n) => parent!.newFolder(n));
      setName("");
      setParent(null);
      onCreated(folder);
    } catch (err) {
      if (driveTaken) setTaken(`A project named ${trimmed} is already in your Google Drive.`);
      else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const top = toDrive ? "My Drive" : (parent?.name ?? "…");
  const tree = trimmed && !nameProblem && (!toDrive || connected) ? [`${top}/${trimmed}/`, `scripts/${trimmed}`, "characters/"] : null;
  const option = (value: "local" | "drive", icon: ReactNode, title: string, text: string) => (
    <label className={`${OPTION} ${place === value ? "border-zinc-900 shadow-[0_0_0_3px_rgba(24,24,27,0.08)]" : "border-[#E4E4E2]"}`}>
      <input type="radio" name="np-place" value={value} checked={place === value} onChange={() => { setPlace(value); setError(null); }} className="mt-0.5 size-4 flex-none accent-zinc-900" />
      <span className="flex flex-col gap-0.5">
        <span className="flex items-center gap-1.5 text-sm font-semibold">{icon}{title}</span>
        <span className="text-[13px] text-zinc-600">{text}</span>
      </span>
    </label>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-[500px]">
        <form onSubmit={create}>
          <DialogHeader className="px-6 pt-6 text-left">
            <DialogTitle className="text-lg">New project</DialogTitle>
            <DialogDescription>A folder for your scripts and character sheets.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-[18px] px-6 pb-6 pt-5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="np-name">Project name</Label>
              <Input id="np-name" className="h-10" value={name} onChange={(e) => { setName(e.target.value); setTaken(null); }} placeholder="Heist" autoFocus aria-invalid={!!nameProblem} aria-describedby={nameProblem ? "np-name-error" : undefined} />
              {nameProblem && <p id="np-name-error" className="text-[13px] text-red-700">{nameProblem}</p>}
            </div>
            {local && (
              <fieldset className="flex flex-col gap-1.5">
                <legend className="pb-1.5 text-[13px] font-medium">Save in</legend>
                <div className="grid grid-cols-2 gap-2.5">
                  {option("local", <Monitor aria-hidden className="size-[15px]" />, "This computer", "A folder you choose")}
                  {option("drive", <DriveLogo size={15} />, "Google Drive", connected ? "Open it on any device" : "Not connected")}
                </div>
              </fieldset>
            )}
            {toDrive && !connected ? (
              <div className="flex items-center gap-3.5 rounded-[10px] border border-[#E4E4E2] bg-[#FAFAF9] p-3.5">
                <p className="flex-1 text-[13px] leading-normal text-zinc-700">Connect Google Drive to create the project there. Google asks you to sign in, then brings you back here.</p>
                <SignInButton type="button" className="h-9 flex-none text-[13px]">Connect Google Drive</SignInButton>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <span id="np-loc" className="text-sm font-medium">Location</span>
                {toDrive ? (
                  <div className="flex h-10 items-center gap-2.5 rounded-md border border-[#E4E4E2] bg-[#FAFAF9] px-3">
                    <DriveLogo size={16} />
                    <span className="flex-1 truncate text-[15px]">My Drive</span>
                  </div>
                ) : (
                  <div className="flex h-10 items-center gap-2.5 rounded-md border border-[#E4E4E2] pl-3 pr-1">
                    <Folder aria-hidden className="size-4 text-zinc-600" />
                    <span className={`flex-1 truncate text-[15px] ${parent ? "" : "text-zinc-500"}`}>{parent ? parent.name : "No folder chosen"}</span>
                    <Button type="button" variant="outline" size="sm" className="h-[30px]" aria-describedby="np-loc" onClick={choose}>{parent ? "Change" : "Choose"}</Button>
                  </div>
                )}
              </div>
            )}
            {tree && (
              <div className="flex flex-col gap-2 rounded-[10px] border border-[#EDEDEB] bg-[#FAFAF9] px-3.5 py-3">
                <span className="text-xs font-semibold text-zinc-600">Will be created</span>
                <ul className={`${SCRIPT_FONT} flex flex-col gap-1 text-[13px] text-zinc-800`}>
                  {tree.map((line, i) => {
                    const Icon = line.endsWith("/") ? Folder : FileText;
                    return (
                      <li key={line} className={`flex items-center gap-2 ${i ? "pl-[22px]" : ""}`}><Icon aria-hidden className="size-3.5 text-zinc-500" />{line}</li>
                    );
                  })}
                </ul>
              </div>
            )}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          </div>
          <DialogFooter className="border-t border-[#EDEDEB] bg-[#FAFAF9] px-6 py-3.5">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <BusyButton type="submit" busy={busy} busyText="Creating…" disabled={!trimmed || !!nameProblem || (toDrive ? !connected : !parent)}>Create project</BusyButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// Delete a project after the writer types its name (docs/0011-delete-project.md, design: docs/design/home/delete-project.html).
// The dialog stays open until the work is done, then shows the result. `onChanged`: the recent list or the Drive list changed.
function DeleteProjectDialog({ project, onClose, onChanged }: { project: Opened; onClose: () => void; onChanged: () => void }) {
  const [typed, setTyped] = useState("");
  const [phase, setPhase] = useState<"asking" | "deleting" | null>(null); // asking: waiting for the browser's access answer
  const [waiting, setWaiting] = useState(false); // the access request has not answered after ASK_HINT_MS
  const [error, setError] = useState<{ text: string; url?: string } | null>(null);
  const [done, setDone] = useState<{ title: string; text: string } | null>(null);
  const attempt = useRef(0); // a late answer after Cancel is ignored
  const { name } = project;
  const drive = project.kind === "drive";

  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    if (typed !== name || phase) return;
    const mine = ++attempt.current;
    setError(null);
    if (!drive) {
      setPhase("asking");
      const hint = window.setTimeout(() => mine === attempt.current && setWaiting(true), ASK_HINT_MS);
      const granted = await project.access().catch(() => false);
      window.clearTimeout(hint);
      if (mine !== attempt.current) return;
      setWaiting(false);
      if (!granted) {
        setPhase(null);
        return setError({ text: `The browser did not give access to ${name}. Nothing was deleted.` });
      }
    }
    setPhase("deleting");
    try {
      let text = "You can restore it from there for 30 days.";
      if (project.kind === "local") {
        const r = await project.delete();
        text = r === "removed" ? "The project folder was removed." : r === "others" ? "Other files in the folder were kept." : "The empty folder was kept.";
      } else {
        await project.delete();
      }
      await forgetProject(project.key);
      setDone({ title: drive ? `${name} is in your Google Drive trash.` : `${name} was deleted.`, text });
      onChanged();
    } catch (err) {
      const gone = drive && err instanceof NotFoundError;
      setError({ text: gone ? "This project is not in your Google Drive." : (err as Error).message, url: err instanceof ForeignFilesError ? err.url : undefined });
      if (gone || err instanceof SignedOutError) onChanged();
    } finally {
      setPhase(null);
    }
  };

  // Escape, a click outside and Cancel close the dialog, except while files are being deleted.
  const close = () => {
    if (phase === "deleting") return;
    ++attempt.current;
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent
        showCloseButton={false}
        className="sm:max-w-[440px]"
        // The menu item that opened the dialog is gone, so focus goes back to the project's ⋯ button, when it is still there.
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          document.querySelector<HTMLElement>(`[aria-label="${CSS.escape(`More actions for ${name}`)}"]`)?.focus();
        }}
      >
        {done ? (
          <>
            <DialogHeader>
              <DialogTitle>{done.title}</DialogTitle>
              <DialogDescription>{done.text}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" autoFocus onClick={onClose}>Close</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={run} className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>Delete {name}?</DialogTitle>
              <DialogDescription>
                {drive
                  ? "The project folder moves to your Google Drive trash. You can restore it from there for 30 days."
                  : "The scripts and character sheets in this project are deleted for good. There is no trash and no undo. Other files in the folder are kept."}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="dp-name">Type <span className={`${SCRIPT_FONT} font-bold`}>{name}</span> to confirm</Label>
              <Input id="dp-name" className={`h-9 ${SCRIPT_FONT}`} value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoComplete="off" spellCheck={false} readOnly={phase === "deleting"} />
            </div>
            {waiting && <p role="status" className="text-[13px] leading-5 text-zinc-600">Waiting for the browser to ask for access. If no dialog shows, open the project once to give access, then try again.</p>}
            {error && (
              <div role="alert" className="flex flex-col items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] leading-5 text-red-900">
                {error.text}
                {error.url && (
                  <a href={error.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-medium text-zinc-900 underline underline-offset-2">
                    <DriveLogo size={14} />Open in Google Drive
                  </a>
                )}
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={phase === "deleting"} onClick={close}>Cancel</Button>
              <BusyButton type="submit" variant="destructive" busy={phase !== null} busyText="Deleting…" disabled={typed !== name}>Delete</BusyButton>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
