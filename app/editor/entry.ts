// Element entry shortcuts (docs/0001-screenplay-editor.md decision 3).
// Editor state only, no DOM, so node can test it. editor.tsx binds the keys.
import { MapMode, StateEffect, StateField, type EditorState, type TransactionSpec } from "@codemirror/state";
import { classify, type Kind, type Line } from "./screenplay.ts";

/** The line the writer is entering and how to show it. `pos` is the start of that line. */
export type Entry = { pos: number; kind: "character" | "dialogue" };

const setEntry = StateEffect.define<Entry | null>();

export const entryField = StateField.define<Entry | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setEntry)) return e.value;
    if (!v) return v;
    // Ends when the cursor leaves the line, or the line break above it is deleted.
    const pos = tr.changes.mapPos(v.pos, -1, MapMode.TrackBefore);
    if (pos === null || tr.state.doc.lineAt(tr.state.selection.main.head).from !== pos) return null;
    return pos === v.pos ? v : { ...v, pos };
  },
});

/**
 * The kind to show for line `i`. Fountain reads a cue with no dialogue under it as action,
 * so the entered line and the cue above an empty dialogue line are shown as what they will be.
 */
export function shownKind(lines: Line[], i: number, entry: Entry | null): Kind {
  const l = lines[i];
  if (!entry) return l.kind;
  if (l.from === entry.pos) return entry.kind === "character" || l.kind === "blank" ? entry.kind : l.kind;
  if (entry.kind === "dialogue" && l.kind === "action" && lines[i + 1]?.from === entry.pos) return "character";
  return l.kind;
}

/** Tab on an empty line starts a character line. Null when Tab does not apply. */
export function startCue(state: EditorState): TransactionSpec | null {
  const sel = state.selection.main;
  const line = state.doc.lineAt(sel.head);
  if (!sel.empty || line.text.trim()) return null;
  const above = line.number > 1 ? state.doc.line(line.number - 1).text : "";
  const insert = above.trim() ? "\n" : ""; // a cue needs a blank line above it
  const pos = line.from + insert.length;
  return { changes: { from: line.from, to: line.to, insert }, selection: { anchor: pos }, effects: setEntry.of({ pos, kind: "character" }), scrollIntoView: true, userEvent: "input" };
}

/** Enter at the end of a character, parenthetical or dialogue line goes to a dialogue line. Null when the default Enter applies. */
export function toDialogue(state: EditorState): TransactionSpec | null {
  const sel = state.selection.main;
  const line = state.doc.lineAt(sel.head);
  if (!sel.empty || sel.head !== line.to || !line.text.trim()) return null;
  // ponytail: parses the whole script on each Enter (1-2 ms for 80 pages), like the editor layout.
  const kind = shownKind(classify(state.doc.toString()), line.number - 1, state.field(entryField));
  if (kind !== "character" && kind !== "parenthetical" && kind !== "dialogue") return null;
  const pos = line.to + 1;
  return { changes: { from: line.to, insert: "\n" }, selection: { anchor: pos }, effects: setEntry.of({ pos, kind: "dialogue" }), scrollIntoView: true, userEvent: "input" };
}

/** Text typed on a line started with Tab goes in capitals. Null when the text is typed as it is. */
export function capsInput(state: EditorState, from: number, to: number, text: string): TransactionSpec | null {
  const entry = state.field(entryField);
  const upper = text.toUpperCase();
  if (entry?.kind !== "character" || state.doc.lineAt(from).from !== entry.pos || upper === text) return null;
  return { changes: { from, to, insert: upper }, selection: { anchor: from + upper.length }, scrollIntoView: true, userEvent: "input.type" };
}
