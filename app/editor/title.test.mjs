import test from "node:test";
import assert from "node:assert/strict";
import { PAPERS, classify, paginate, speakers } from "./screenplay.ts";
import { parseTitle, titleValues, writeTitle } from "./title.ts";

const SCRIPT = "INT. VAULT - NIGHT\n\nJOHN\nHi there.\n";
const BLOCK = "Title: Heist\nCredit: Written by\nAuthor: A Writer\nContact:\n    a@example.com\n    +44 20 7946 0000\n\n";
const EMPTY = { Title: "", Credit: "", Author: "", Source: "", "Draft date": "", Contact: "" };

test("reads the block at the start of a script", () => {
  const t = parseTitle(BLOCK + SCRIPT);
  assert.deepEqual(t.fields, [
    { key: "Title", lines: ["Heist"] },
    { key: "Credit", lines: ["Written by"] },
    { key: "Author", lines: ["A Writer"] },
    { key: "Contact", lines: ["a@example.com", "+44 20 7946 0000"] },
  ]);
  assert.equal((BLOCK + SCRIPT).slice(t.end), SCRIPT, "the script starts after the blank line");
  assert.equal(titleValues(t).Contact, "a@example.com\n+44 20 7946 0000");
  assert.equal(titleValues(parseTitle("Authors: A & B\nDate: May\n\n")).Author, "A & B", "keys other apps use");
});

test("a script without a title page is left alone", () => {
  assert.equal(parseTitle(SCRIPT), null);
  assert.equal(parseTitle("FADE IN:\n\n" + SCRIPT), null, "FADE IN: is not a title page key");
  assert.equal(parseTitle("\nTitle: Heist\n\n"), null, "only at the very start");
  assert.equal(parseTitle("Title: Heist"), null, "needs a line after it to type the script on");
  assert.equal(parseTitle("Title: Heist\nFADE IN:\n\nHe waits.").end, 13, "the block ends at a line that is not a known key");
});

test("the form writes the block and keeps the script and other keys", () => {
  const made = writeTitle(SCRIPT, { ...EMPTY, Title: "Heist", Credit: "Written by", Contact: "a@example.com\n  \n+44 20 7946 0000" });
  assert.equal(made, "Title: Heist\nCredit: Written by\nContact:\n    a@example.com\n    +44 20 7946 0000\n\n" + SCRIPT);
  const again = writeTitle(made, { ...titleValues(parseTitle(made)), Author: "A Writer" });
  assert.equal(writeTitle(again, titleValues(parseTitle(again))), again, "saving without a change changes nothing");
  assert.equal(writeTitle("Title: Old\nNotes: keep me\n\n" + SCRIPT, { ...EMPTY, Title: "New" }), "Title: New\nNotes: keep me\n\n" + SCRIPT);
  assert.equal(writeTitle(made, EMPTY), SCRIPT, "all fields empty removes the block");
  assert.equal(writeTitle(SCRIPT, { ...EMPTY, Credit: "Written by" }), SCRIPT, "a credit alone is not a title page");
});

test("title lines are not part of the script", () => {
  const lines = classify(BLOCK + SCRIPT);
  assert.deepEqual(lines.map((l) => l.kind), ["title", "title", "title", "title", "title", "title", "title", "scene", "blank", "character", "dialogue", "blank"]);
  assert.deepEqual(speakers(BLOCK + SCRIPT), ["JOHN"]);
  const long = Array.from({ length: 120 }, (_, i) => `Action line ${i}.`).join("\n\n");
  const perPage = PAPERS.a4.lines;
  const shift = BLOCK.length;
  assert.deepEqual(
    paginate(classify(BLOCK + long), perPage).breaks.map((b) => b.pos - shift),
    paginate(classify(long), perPage).breaks.map((b) => b.pos),
    "page breaks are where they are without the title page",
  );
});
