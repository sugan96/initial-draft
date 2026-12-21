"use client";

import { useEffect, useMemo, useRef } from "react";
import { EditorState, StateField, type Range, type TransactionSpec } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { autocompletion, startCompletion, type CompletionContext } from "@codemirror/autocomplete";
import { capsInput, entryField, shownKind, startCue, toDialogue, type Entry } from "./entry";
import { CHAR_PT, LINE_PT, PAPERS, classify, paginate, type Break, type Geometry, type Paper } from "./screenplay";
import { locations, suggestTerms } from "./terms";
import { keptFields, parseTitle, titleText, titleValues, type TitleValues } from "./title";
import { TitlePage } from "./title-page";

// All values are computed here; CSS only gets the final numbers (no calc()).
const pt = (n: number) => `${+n.toFixed(2)}pt`;
const LINE = pt(LINE_PT);
const DIALOGUE_LEFT = 10; // chars
const DIALOGUE_RIGHT = 15; // chars
export const DESK = "#EDEDEB"; // background between pages (docs/design/project/project.html)
export const GAP_PX = 32;
export const DESK_PADDING = "40px 24px 64px";

// Bottom of one page, gap, top of the next. Drawn between lines, or inside a
// line (replacing the space at a sentence end) when dialogue or action splits.
class PageBreak extends WidgetType {
  constructor(
    readonly b: Break,
    readonly g: Geometry,
  ) {
    super();
  }
  eq(o: PageBreak) {
    return o.g === this.g && o.b.filler === this.b.filler && o.b.page === this.b.page && o.b.more === this.b.more && o.b.mid === this.b.mid;
  }
  toDOM() {
    const el = document.createElement("div");
    el.className = "pb";
    const add = (cls: string, text = "") => {
      const d = el.appendChild(document.createElement("div"));
      d.className = cls;
      d.textContent = text;
      return d;
    };
    if (this.b.more) add("pb-more", "(MORE)");
    add("pb-fill").style.height = pt(this.b.filler * LINE_PT + this.g.bottom);
    add("pb-gap");
    add("pb-top", `${this.b.page}.`);
    if (this.b.more) add("pb-contd", `${this.b.more} (CONT'D)`);
    return el;
  }
}

// Empty lines after the text so the last page is drawn at full paper size.
class LastPageFill extends WidgetType {
  constructor(readonly lines: number) {
    super();
  }
  eq(o: LastPageFill) {
    return o.lines === this.lines;
  }
  toDOM() {
    const el = document.createElement("div");
    el.style.height = pt(this.lines * LINE_PT);
    return el;
  }
}

type Layout = { deco: DecorationSet; pages: number };

// `entry` only changes how a line is shown; page breaks come from the text alone (decision 0001-3).
function layout(doc: string, g: Geometry, entry: Entry | null): Layout {
  const lines = classify(doc);
  const { breaks, hidden, used } = paginate(lines, g.lines);
  const hide = new Set(hidden);
  const ranges: Range<Decoration>[] = lines.map((l, i) =>
    Decoration.line({ class: hide.has(l.from) ? "fx-hidden" : `fx-${shownKind(lines, i, entry)}` }).range(l.from),
  );
  for (const b of breaks) {
    const widget = new PageBreak(b, g);
    ranges.push(
      b.mid
        ? Decoration.replace({ widget }).range(b.pos, b.pos + 1)
        : Decoration.widget({ widget, block: true, side: -1 }).range(b.pos),
    );
  }
  if (used < g.lines) ranges.push(Decoration.widget({ widget: new LastPageFill(g.lines - used), block: true, side: 1 }).range(doc.length));
  return { deco: Decoration.set(ranges, true), pages: breaks.length + 1 };
}

// ponytail: re-parses the whole script on every keystroke. Fine while it stays
// under a few ms (measured 1-2 ms for 80 pages); go incremental if typing lags.
function layoutField(g: Geometry) {
  return StateField.define<Layout>({
    create: (s) => layout(s.doc.toString(), g, null),
    update: (v, tr) =>
      tr.docChanged || tr.startState.field(entryField) !== tr.state.field(entryField) ? layout(tr.state.doc.toString(), g, tr.state.field(entryField)) : v,
    provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
  });
}

function theme(g: Geometry) {
  return EditorView.theme({
    "&": { background: "#fff", color: "#111", boxShadow: "0 0 0 1px rgba(16,16,20,0.06), 0 12px 32px rgba(16,16,20,0.08)" },
    "&.cm-focused": { outline: "none" },
    ".cm-scroller": { fontFamily: "var(--font-script), Courier, monospace", fontSize: "12pt" },
    ".cm-content": {
      width: "60ch",
      padding: `${pt(g.top)} ${pt(g.right)} ${pt(g.bottom)} ${pt(g.left)}`,
      boxSizing: "content-box",
    },
    ".cm-line": { padding: "0", lineHeight: LINE },
    ".fx-scene": { fontWeight: "700" }, // decision 0001-8
    ".fx-title": { color: "#71717A" }, // a title page key typed in the script (decision 0008-3)
    ".fx-character": { paddingLeft: "22ch" },
    ".fx-parenthetical": { paddingLeft: "16ch", paddingRight: "19ch" },
    ".fx-dialogue": { paddingLeft: `${DIALOGUE_LEFT}ch`, paddingRight: `${DIALOGUE_RIGHT}ch` },
    ".fx-transition": { textAlign: "right" },
    ".fx-hidden": { height: "0", overflow: "hidden" },
    // CodeMirror's invisible buffers around inline widgets add 2px per side at baseline
    ".cm-line .cm-widgetBuffer": { verticalAlign: "top" },
    ".pb": { display: "block", lineHeight: LINE },
    ".pb-gap": { height: `${GAP_PX}px`, background: DESK, margin: `0 ${pt(-g.right)} 0 ${pt(-g.left)}` },
    ".pb-top": { height: pt(g.top), textAlign: "right", paddingTop: pt(g.top / 2), boxSizing: "border-box" },
    ".pb-contd": { paddingLeft: "22ch" },
    // inside a dialogue line, the widget starts at the dialogue column
    ".fx-dialogue .pb-gap": {
      margin: `0 ${pt(-(g.right + DIALOGUE_RIGHT * CHAR_PT))} 0 ${pt(-(g.left + DIALOGUE_LEFT * CHAR_PT))}`,
    },
    ".fx-dialogue .pb-top": { marginRight: `-${DIALOGUE_RIGHT}ch` },
    ".fx-dialogue .pb-contd": { paddingLeft: `${22 - DIALOGUE_LEFT}ch` },
    // Name suggestions, styled like the app's menus (docs/design/project/).
    ".cm-tooltip.cm-tooltip-autocomplete": { background: "#fff", border: "1px solid #E4E4E2", borderRadius: "8px", padding: "4px", boxShadow: "0 8px 24px rgba(16,16,20,0.08)" },
    ".cm-tooltip.cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-script), Courier, monospace", fontSize: "13px", minWidth: "160px" },
    ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { padding: "4px 8px", borderRadius: "5px", color: "#27272A" },
    ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": { background: "#F4F4F2", color: "#18181B" },
    ".cm-completionMatchedText": { textDecoration: "none", fontWeight: "700" },
    ".cm-completionDetail": { fontFamily: "var(--font-ui), sans-serif", fontStyle: "normal", fontSize: "11px", color: "#71717A", marginLeft: "12px" },
  });
}

// A key that runs a shortcut from entry.ts, or leaves the key to the next binding when it returns null.
const key = (shortcut: (s: EditorState) => TransactionSpec | null, then?: (v: EditorView) => void) => (view: EditorView) => {
  const spec = shortcut(view.state);
  if (!spec) return false;
  view.dispatch(spec);
  then?.(view);
  return true;
};

/** A name to suggest on cue lines; names with a sheet rank first (decision 0004-4). */
export type Suggestion = { name: string; sheet: boolean };

type Props = {
  initial: string;
  paper?: Paper;
  names?: Suggestion[];
  onChange?: (text: string) => void;
  onPages?: (pages: number) => void;
};

export default function Editor({ initial, paper = "a4", names = [], onChange, onPages }: Props) {
  const host = useRef<HTMLDivElement>(null);
  // Read through a ref so new names do not rebuild the editor.
  const callbacks = useRef({ onChange, onPages, names });
  useEffect(() => {
    callbacks.current = { onChange, onPages, names };
  });

  // The file is the title block, then the script (docs/0008-title-page.md decision 3). The title page
  // above edits the block, CodeMirror edits the script, and every change reports the two joined.
  const split = useMemo(() => {
    const block = parseTitle(initial);
    const end = block?.end ?? 0;
    // A script with no title page yet starts with the usual credit.
    const values = block ? titleValues(block) : { ...titleValues(null), Credit: "Written by" };
    return { head: initial.slice(0, end), body: initial.slice(end), kept: keptFields(block), values };
  }, [initial]);
  const parts = useRef({ head: split.head, body: split.body });
  const onTitle = (values: TitleValues) => {
    parts.current.head = titleText(values, split.kept);
    callbacks.current.onChange?.(parts.current.head + parts.current.body);
  };

  useEffect(() => {
    const g = PAPERS[paper];
    const field = layoutField(g);
    const report = (s: EditorState, edited = false) => {
      callbacks.current.onPages?.(s.field(field).pages);
      if (!edited) return;
      parts.current.body = s.doc.toString();
      callbacks.current.onChange?.(parts.current.head + parts.current.body);
    };
    // What fits at `pos` (decision 0001-8).
    const termsAt = (state: EditorState, pos: number) => {
      const line = state.doc.lineAt(pos);
      const prev = line.number > 1 ? state.doc.line(line.number - 1).text : "";
      const before = line.text.slice(0, pos - line.from);
      const entry = state.field(entryField);
      // ponytail: parses the whole script on each key while the list is open (1-2 ms for 80 pages), like the layout.
      const lines = classify(state.doc.toString());
      const i = line.number - 1;
      const above = i > 0 ? shownKind(lines, i - 1, entry) : "blank";
      const inSpeech = above === "character" || above === "parenthetical" || above === "dialogue";
      return { line, before, entry, found: suggestTerms(before, prev, inSpeech, locations(lines.filter((_, j) => j !== i))) };
    };
    const suggest = (ctx: CompletionContext) => {
      const { line, before, entry, found } = termsAt(ctx.state, ctx.pos);
      if (!found || (!found.open && !before.slice(found.start).trim() && !ctx.explicit)) return null;
      const from = line.from + found.start;
      // The open list is kept and filtered while the cursor stays in the same kind of place.
      // Without this the list is rebuilt on every key, and Enter is ignored while it rebuilds.
      const validFor = (_text: string, _from: number, to: number, state: EditorState) => {
        const now = termsAt(state, to);
        return !!now.found && now.found.terms === found.terms && now.line.from + now.found.start === from;
      };
      // Names with a sheet rank first, then other names, then terms (decisions 0004-4 and 0001-8).
      const names = found.names ? callbacks.current.names.map((n) => ({ label: n.name, boost: n.sheet ? 2 : 1 })) : [];
      // A line started with Tab is a cue, so it suggests names only (decision 0001-3).
      const cueLine = found.names && entry?.kind === "character" && entry.pos === line.from;
      // A falling boost keeps the order of the lists in terms.ts (most common first) instead of A to Z.
      const options = [...names, ...(cueLine ? [] : found.terms.map((t, k) => ({ ...t, boost: -k })))];
      return options.length ? { from, options, validFor } : null;
    };
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: split.body,
        extensions: [
          history(),
          // Tab and Enter shortcuts first; each falls through to the default when it does not apply.
          keymap.of([{ key: "Tab", run: key(startCue, startCompletion) }, { key: "Enter", run: key(toDialogue) }, ...defaultKeymap, ...historyKeymap]),
          EditorView.inputHandler.of((view, from, to, text) => {
            const spec = view.composing ? null : capsInput(view.state, from, to, text);
            if (spec) view.dispatch(spec);
            return !!spec;
          }),
          EditorView.lineWrapping,
          entryField,
          field,
          // filterStrict: only suggestions that start with the typed text, so Enter never picks a loose match.
          // After a scene heading prefix is picked, the list opens again with locations.
          autocompletion({ override: [suggest], icons: false, filterStrict: true, activateOnCompletion: (c) => c.detail === "scene heading" }),
          theme(g),
          EditorView.updateListener.of((u) => u.docChanged && report(u.state, true)),
        ],
      }),
    });
    report(view.state);
    return () => view.destroy();
  }, [split, paper]);

  return (
    <div style={{ background: DESK, padding: DESK_PADDING }}>
      <TitlePage initial={split.values} g={PAPERS[paper]} gap={GAP_PX} onChange={onTitle} />
      <div ref={host} style={{ width: "fit-content", margin: "0 auto" }} />
    </div>
  );
}
