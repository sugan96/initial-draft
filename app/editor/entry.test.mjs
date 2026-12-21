import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { capsInput, entryField, shownKind, startCue, toDialogue } from "./entry.ts";
import { classify } from "./screenplay.ts";

const at = (doc, anchor = doc.length) => EditorState.create({ doc, selection: { anchor }, extensions: [entryField] });
const apply = (state, spec) => state.update(spec).state;
const type = (state, text) => {
  const head = state.selection.main.head;
  return apply(state, capsInput(state, head, head, text) ?? { changes: { from: head, insert: text }, selection: { anchor: head + text.length } });
};
const kinds = (state) => {
  const lines = classify(state.doc.toString());
  return lines.map((_, i) => shownKind(lines, i, state.field(entryField)));
};

test("Tab, a name, Enter, a line of dialogue, Enter twice", () => {
  let s = at("He waits.\n");
  s = apply(s, startCue(s));
  assert.equal(s.doc.toString(), "He waits.\n\n", "adds the blank line a cue needs");
  assert.deepEqual(kinds(s), ["action", "blank", "character"]);

  s = type(s, "john");
  assert.equal(s.doc.toString(), "He waits.\n\nJOHN");
  assert.deepEqual(kinds(s), ["action", "blank", "character"], "a cue with no dialogue yet still shows as a character");

  s = apply(s, toDialogue(s));
  assert.deepEqual(kinds(s), ["action", "blank", "character", "dialogue"]);

  s = type(s, "Hi there.");
  assert.equal(s.doc.toString(), "He waits.\n\nJOHN\nHi there.", "dialogue keeps its case");
  s = apply(s, toDialogue(s));
  assert.deepEqual(kinds(s), ["action", "blank", "character", "dialogue", "dialogue"]);
  assert.equal(toDialogue(s), null, "Enter on the empty line is the default: it ends the speech");
});

test("a parenthetical typed on the dialogue line shows as one", () => {
  let s = at("\nJOHN\nHi.");
  s = type(apply(s, toDialogue(s)), "(beat)");
  assert.deepEqual(kinds(s), ["blank", "character", "dialogue", "parenthetical"]);
});

test("Tab and Enter leave other lines to the defaults", () => {
  assert.equal(startCue(at("He waits.")), null, "Tab on a line with text");
  assert.equal(toDialogue(at("He waits.")), null, "Enter after action");
  assert.equal(toDialogue(at("\nJOHN\nHi there.", 3)), null, "Enter in the middle of a cue");
  assert.equal(startCue(at("")).changes.insert, "", "no blank line added at the start of the script");
});

test("the entry ends when the cursor leaves the line or the line joins the one above", () => {
  const empty = at("He waits.\n");
  const cue = type(apply(empty, startCue(empty)), "john");
  assert.equal(apply(cue, { selection: { anchor: 0 } }).field(entryField), null);
  const start = cue.field(entryField).pos;
  const joined = apply(cue, { changes: { from: start - 1, to: start }, selection: { anchor: start - 1 } });
  assert.equal(joined.field(entryField), null);
  assert.equal(capsInput(joined, joined.doc.length, joined.doc.length, "x"), null);
});
