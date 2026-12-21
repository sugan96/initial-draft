// Prototype: Fountain line classification and screenplay pagination.
// Pure functions, no DOM. The editor and (later) PDF export share these.

import { parseTitle } from "./title.ts";

// "title": a line of the title page block at the start of the file (docs/0008-title-page.md).
// It is not part of the script: it takes no room on a page.
export type Kind =
  | "title"
  | "blank"
  | "scene"
  | "action"
  | "character"
  | "parenthetical"
  | "dialogue"
  | "transition";

export type Line = { from: number; text: string; kind: Kind };

// Text width in characters per element (Courier 12pt = 10 chars per inch).
// US Letter 8.5in minus 1.5in left and 1in right margins = 6in = 60 chars.
export const WIDTH: Record<Kind, number> = {
  title: 60,
  blank: 60,
  scene: 60,
  action: 60,
  character: 38,
  parenthetical: 25,
  dialogue: 35,
  transition: 60,
};

// Print geometry in points (72pt = 1in): 12pt Courier at 10 chars and 6 lines
// per inch. CSS receives these as final values; no calc(). Decision 0001-6.
const INCH = 72;
export const LINE_PT = 12;
export const CHAR_PT = 7.2;
const TEXT_PT = 60 * CHAR_PT; // the 60-character line, the same on every paper

export type Paper = "a4" | "letter";
export type Geometry = { width: number; height: number; top: number; left: number; right: number; bottom: number; lines: number };

function geometry(width: number, height: number, lines: number): Geometry {
  const top = 1 * INCH;
  const left = 1.5 * INCH;
  // right and bottom margins are what is left after the text block
  return { width, height, top, left, right: width - left - TEXT_PT, bottom: height - top - lines * LINE_PT, lines };
}

export const PAPERS: Record<Paper, Geometry> = {
  a4: geometry(595.28, 841.89, 58), // right 55.28pt, bottom 73.89pt
  letter: geometry(612, 792, 55), // right 72pt, bottom 60pt
};

// US Letter values, kept for existing callers and tests.
export const PAGE = PAPERS.letter;
export const LINES_PER_PAGE = PAPERS.letter.lines;

const SCENE = /^(INT|EXT|EST|INT\.?\/EXT|I\/E)[. ]/i;
const isUpper = (s: string) => /[A-Z]/.test(s) && s === s.toUpperCase();

export function classify(doc: string): Line[] {
  const texts = doc.split("\n");
  const out: Line[] = [];
  const script = parseTitle(doc)?.end ?? 0; // where the script starts, after a title page
  let from = 0;
  for (let i = 0; i < texts.length; i++) {
    const t = texts[i].trim();
    const before = out[i - 1]?.kind;
    // The first line of the script follows the title page as it would follow a blank line.
    const prev = !before || before === "title" ? "blank" : before;
    const nextBlank = (texts[i + 1] ?? "").trim() === "";
    let kind: Kind;
    if (from < script) kind = "title";
    else if (t === "") kind = "blank";
    else if (t.startsWith("!")) kind = "action";
    else if (prev === "character" || prev === "parenthetical" || prev === "dialogue")
      kind = t.startsWith("(") ? "parenthetical" : "dialogue";
    else if (prev !== "blank") kind = "action";
    else if (SCENE.test(t) || /^\.[^.]/.test(t)) kind = "scene";
    else if (t.startsWith(">") && !t.endsWith("<")) kind = "transition";
    else if (isUpper(t) && t.endsWith("TO:") && nextBlank) kind = "transition";
    else if (t.startsWith("@") || (isUpper(t) && !nextBlank)) kind = "character";
    else kind = "action";
    out.push({ from, text: texts[i], kind });
    from += texts[i].length + 1;
  }
  return out;
}

// Character name from a cue line: "@McCLANE (V.O.) ^" -> "McCLANE" (decision 0004-4).
export const cueName = (text: string) =>
  text.trim().replace(/^@/, "").replace(/\s*\^$/, "").replace(/\s*\([^)]*\)$/, "").trim();

// Every name that speaks in a script, in first-use order, without duplicates.
export function speakers(doc: string): string[] {
  const names = classify(doc).filter((l) => l.kind === "character").map((l) => cueName(l.text));
  return [...new Set(names.filter(Boolean))];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Rename a character in one script (decision 0004-6): cue lines (keeping @, extensions and ^)
// and the name in capitals in action lines, whole words only. Returns the new text and the number of changes.
export function renameCharacter(doc: string, from: string, to: string): { text: string; changes: number } {
  const key = from.trim().toUpperCase();
  const caps = new RegExp(`(?<![\\p{L}\\p{N}])${escape(key)}(?![\\p{L}\\p{N}])`, "gu");
  let changes = 0;
  const lines = classify(doc).map((l) => {
    if (l.kind === "character") {
      const m = /^(\s*@?)(.*?)(\s*\([^)]*\))?(\s*\^)?(\s*)$/.exec(l.text)!;
      if (m[2].trim().toUpperCase() !== key) return l.text;
      changes++;
      return m[1] + to + (m[3] ?? "") + (m[4] ?? "") + m[5];
    }
    if (l.kind !== "action") return l.text;
    return l.text.replace(caps, () => (changes++, to));
  });
  return { text: lines.join("\n"), changes };
}

// While typing a cue the line is not yet a "character" line (no dialogue below it),
// so suggest on any line after a blank that is in capitals or starts with "@".
// `before` is the line up to the cursor. Returns where the name starts and the name typed so far.
export function cuePrefix(before: string, prevLine: string): { start: number; typed: string } | null {
  if (prevLine.trim() !== "") return null;
  const m = /^(\s*@?)([^(]*)$/.exec(before);
  if (!m) return null;
  const [, lead, typed] = m;
  if (!lead.includes("@") && !isUpper(typed)) return null;
  return { start: lead.length, typed };
}

// Greedy word wrap at a fixed width. Matches how the browser wraps monospace
// text with `white-space: break-spaces` (what CodeMirror uses): a trailing
// space takes up width. Returns the start offset of each visual line.
export function wrap(text: string, width: number): number[] {
  const starts = [0];
  let start = 0;
  while (text.length - start > width) {
    const space = text.slice(start, start + width).lastIndexOf(" ");
    start = space > 0 ? start + space + 1 : start + width;
    starts.push(start);
  }
  return starts;
}

const height = (l: Line) => wrap(l.text, WIDTH[l.kind]).length;
const blockHeight = (b: Line[]) => b.reduce((n, l) => n + height(l), 0);

export type Break = {
  pos: number; // doc offset where the new page starts
  mid: boolean; // true: split inside a line at a sentence end; pos is the space to hide
  filler: number; // empty lines left at the bottom of the page that ends here
  page: number; // number of the page that starts here
  more?: string; // character name, when dialogue continues on the next page
};

// A speech (character + parentheticals + dialogue) is one block; every other line is its own block.
function group(lines: Line[]): Line[][] {
  const blocks: Line[][] = [];
  for (const l of lines) {
    const last = blocks[blocks.length - 1];
    if (last && (l.kind === "parenthetical" || l.kind === "dialogue")) last.push(l);
    else blocks.push([l]);
  }
  return blocks;
}

type Split = { pos: number; before: number; after: number; more?: string };

// Split a block at the last sentence end that fits in `remaining` lines.
// ponytail: only splits at sentence ends inside a line; splitting between two
// dialogue lines that end with a period is not handled yet.
function trySplit(block: Line[], remaining: number): Split | null {
  const speech = block[0].kind === "character";
  if (!speech && block[0].kind !== "action") return null;
  const more = speech ? block[0].text.trim().replace(/^@/, "").replace(/\s*\(CONT'D\)$/i, "") : undefined;
  const reserve = speech ? 1 : 0; // the (MORE) line
  for (let i = block.length - 1; i >= (speech ? 1 : 0); i--) {
    const line = block[i];
    if (line.kind === "parenthetical") continue;
    const ends = [...line.text.matchAll(/[.!?]["')]?( )/g)].map((m) => m.index! + m[0].length - 1);
    for (let e = ends.length - 1; e >= 0; e--) {
      const idx = ends[e];
      const head = line.text.slice(0, idx);
      const tail = line.text.slice(idx + 1);
      if (tail.trim() === "") continue;
      const before = blockHeight(block.slice(0, i)) + wrap(head, WIDTH[line.kind]).length;
      const after = wrap(tail, WIDTH[line.kind]).length + blockHeight(block.slice(i + 1));
      if (before + reserve <= remaining && before >= 2) return { pos: line.from + idx, before, after, more };
    }
  }
  return null;
}

// `hidden`: blank lines that fall past the end of a full page. A printed
// screenplay drops them, so the editor hides them too.
// `used`: lines filled on the last page, so the editor can draw it at full height.
export function paginate(lines: Line[], perPage = LINES_PER_PAGE): { breaks: Break[]; hidden: number[]; used: number } {
  const blocks = group(lines);
  const breaks: Break[] = [];
  const hidden: number[] = [];
  let used = 0;
  for (let b = 0; b < blocks.length; b++) {
    const block = blocks[b];
    const first = block[0];
    if (first.kind === "title") continue;
    if (first.kind === "blank") {
      if (used < perPage) used++;
      else hidden.push(first.from);
      continue;
    }
    const h = blockHeight(block);
    // Keep a scene heading on the same page as the first 2 lines of what follows it.
    let need = h;
    if (first.kind === "scene" && blocks[b + 1]?.[0].kind === "blank" && blocks[b + 2])
      need += 1 + Math.min(2, blockHeight(blocks[b + 2]));
    if (used + need <= perPage) {
      used += h;
      continue;
    }
    const remaining = perPage - used;
    const split = trySplit(block, remaining);
    if (split) {
      const extra = split.more ? 1 : 0;
      breaks.push({ pos: split.pos, mid: true, filler: remaining - split.before - extra, page: breaks.length + 2, more: split.more });
      used = split.after + extra;
      continue;
    }
    if (used === 0) {
      used = h; // taller than a page and cannot split: let it overflow
      continue;
    }
    breaks.push({ pos: first.from, mid: false, filler: remaining, page: breaks.length + 2 });
    used = h;
  }
  return { breaks, hidden, used };
}
