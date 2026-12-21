import test from "node:test";
import assert from "node:assert/strict";
import { classify } from "./screenplay.ts";
import { EXTENSIONS, PARENTHETICALS, SCENE_PREFIXES, TIMES, TRANSITIONS, locations, suggestTerms } from "./terms.ts";

const labels = (found) => found.terms.map((t) => t.label);
const at = (before, { prev = "", inSpeech = false, places = [] } = {}) => suggestTerms(before, prev, inSpeech, places);

test("start of a line after a blank line", () => {
  const caps = at("I");
  assert.ok(labels(caps).includes("INT.") && labels(caps).includes("CUT TO:") && labels(caps).includes("MONTAGE"));
  assert.equal(caps.names, true, "character names share this place");
  assert.equal(caps.open, false, "nothing opens on an empty line without Ctrl+Space");
  assert.deepEqual(at("int").terms, SCENE_PREFIXES, "lower case: scene prefixes after 3 letters");
  assert.equal(at("int").names, false);
  assert.equal(at("In"), null, "ordinary action does not open the list");
  assert.equal(at("In the corner"), null);
  assert.equal(at("I", { prev: "He waits." }), null, "not after a line with text");
  assert.deepEqual(at("@jo").terms, [], "a forced character line suggests names only");
});

test("inside a scene heading", () => {
  const place = at("INT. ", { places: ["KITCHEN", "VAULT"] });
  assert.deepEqual([labels(place), place.start, place.open], [["KITCHEN", "VAULT"], 5, true]);
  const time = at("ext. VAULT - NI");
  assert.deepEqual([time.terms, time.start], [TIMES, 13]);
});

test("extensions on a character line and parentheticals in a speech", () => {
  const ext = at("JOHN (V");
  assert.deepEqual([ext.terms, ext.start], [EXTENSIONS, 6]);
  assert.equal(at("He waits (a"), null, "not on an action line");
  const paren = at("(be", { prev: "JOHN", inSpeech: true });
  assert.deepEqual([paren.terms, paren.start], [PARENTHETICALS, 1]);
  assert.equal(at("Hello (be", { prev: "JOHN", inSpeech: true }), null, "only at the start of the line");
});

test("inserted text is valid Fountain", () => {
  const kind = (text) => classify(`\n${text}\n\nNext.`)[1].kind;
  for (const t of SCENE_PREFIXES) assert.equal(kind(`${t.apply}VAULT - NIGHT`), "scene", t.label);
  for (const t of TRANSITIONS.filter((t) => t.label !== "FADE IN:")) assert.equal(kind(t.apply ?? t.label), "transition", t.label);
  assert.equal(PARENTHETICALS.find((t) => t.label === "beat").apply, "beat)");
});

test("locations come from the script's scene headings", () => {
  const lines = classify("INT. VAULT - NIGHT\n\nHe waits.\n\next. Roof - DAY\n\nINT. VAULT - LATER\n\nINT. \n");
  assert.deepEqual(locations(lines), ["ROOF", "VAULT"]);
});
