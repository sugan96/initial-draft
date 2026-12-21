import test from "node:test";
import assert from "node:assert/strict";
import { printPages } from "./pages.ts";
import { PAPERS, classify, paginate } from "./screenplay.ts";

const speech = (n) => `JOHN\n${Array.from({ length: n }, (_, i) => `This is sentence number ${i} of a long speech.`).join(" ")}`;
// Scenes, action and speeches long enough to split across pages.
const SCRIPT = Array.from({ length: 30 }, (_, i) => [`INT. ROOM ${i} - DAY`, `He walks in and waits for a while. Nothing happens in room ${i}.`, speech(8 + (i % 7) * 6), "CUT TO:"].join("\n\n")).join("\n\n");

test("pages match the editor's page breaks", () => {
  for (const paper of ["a4", "letter"]) {
    const perPage = PAPERS[paper].lines;
    const lines = classify(SCRIPT);
    const { breaks } = paginate(lines, perPage);
    const pages = printPages(SCRIPT, perPage);
    assert.ok(breaks.length > 5 && breaks.some((b) => b.mid && b.more), "the script has page breaks and split speeches");
    assert.equal(pages.length, breaks.length + 1, paper);
    for (const page of pages) assert.ok(page.length <= perPage && page.length > 0);
    breaks.forEach((b, i) => {
      const [top, second] = pages[i + 1];
      if (b.more) {
        assert.deepEqual(pages[i].at(-1), { col: 22, text: "(MORE)", bold: false });
        assert.deepEqual(top, { col: 22, text: "JOHN (CONT'D)", bold: false });
        assert.ok(SCRIPT.slice(b.pos + 1).startsWith(second.text), "the page continues right after the split");
      } else if (!b.mid) assert.ok(SCRIPT.slice(b.pos).startsWith(top.text), "the page starts at the break");
    });
  }
});

test("rows have the screenplay columns", () => {
  const [page] = printPages("INT. VAULT - NIGHT\n\nHe waits.\n\nJOHN (V.O.)\n(beat)\nHi there.\n\nCUT TO:\n", 55);
  assert.deepEqual(page.filter((r) => r.text), [
    { col: 0, text: "INT. VAULT - NIGHT", bold: true },
    { col: 0, text: "He waits.", bold: false },
    { col: 22, text: "JOHN (V.O.)", bold: false },
    { col: 16, text: "(beat)", bold: false },
    { col: 10, text: "Hi there.", bold: false },
    { col: 53, text: "CUT TO:", bold: false },
  ]);
  assert.equal(page[1].text, "", "blank lines keep their row");
});

test("markers that force a line type are not printed", () => {
  const [page] = printPages(".THE VAULT\n\n!BANG\n\n@McCLANE\nYippee.\n\n> FADE OUT.\n", 55);
  assert.deepEqual(page.filter((r) => r.text).map((r) => [r.col, r.text]), [[0, "THE VAULT"], [0, "BANG"], [22, "McCLANE"], [10, "Yippee."], [51, "FADE OUT."]]);
});

test("a block taller than a page that cannot split continues on a new page", () => {
  const pages = printPages("word ".repeat(1000).trim(), 55);
  assert.ok(pages.length > 1 && pages.every((p) => p.length <= 55));
});

test("the title page is one page: centered block one third down, date and contact at the bottom left", async () => {
  const { titleRows } = await import("./pages.ts");
  const doc = "Title: _**The Heist**_\nCredit: Written by\nAuthor: A Writer\nDraft date: 6 December 2026\nContact:\n    a@example.com\n    +44 20 7946 0000\n\nINT. VAULT - NIGHT\n";
  const page = titleRows(doc, 55);
  assert.equal(page.length, 55);
  assert.deepEqual(page.map((r, i) => [i, r.col, r.text, r.bold]).filter((r) => r[2]), [
    [18, 25, "THE HEIST", true],
    [20, 25, "Written by", false],
    [22, 26, "A Writer", false],
    [51, 0, "6 December 2026", false],
    [53, 0, "a@example.com", false],
    [54, 0, "+44 20 7946 0000", false],
  ]);
  assert.equal(titleRows("INT. VAULT - NIGHT\n", 55), null, "no title page");
  assert.equal(titleRows("Notes: private\n\nINT. VAULT - NIGHT\n", 55), null, "nothing to print");
  assert.deepEqual(printPages(doc, 55)[0].filter((r) => r.text).map((r) => r.text), ["INT. VAULT - NIGHT"], "the script pages do not repeat it");
});
