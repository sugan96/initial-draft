# 0007: PDF export

- Status: accepted
- Date: 2026-12-06

## Context

A script has to leave the app as a PDF: that is the format agents, producers and competitions ask for. The app has no server (decision 0002-5), so the PDF is made in the browser. The pages must match what the editor shows (decision 0001-4).

## Decisions

### 1. A real PDF file, built in the browser with jsPDF

**Export PDF** builds the file and downloads it. The text in the PDF is real text: it can be selected, searched and read by a screen reader.

- Why not browser print: the browser adds its own headers and footers unless the writer turns them off, and the result differs between browsers.
- Library: [jsPDF](https://github.com/parallax/jsPDF) 4 (MIT). Candidates (npm, December 2026):

| Library | Latest release | Result |
|---|---|---|
| jsPDF 4.2 | March 2026 | Chosen. Runs in the browser as is, embeds TrueType fonts. |
| pdf-lib 1.17 | May 2022 | Dropped: no release in 4 years. |
| pdfkit 0.21 | November 2026 | Dropped: built for Node, needs stream and Buffer shims in the browser. |

- jsPDF is loaded only when the writer clicks **Export PDF**, so it does not slow down opening the app.

### 2. The same page breaks as the editor

`printPages()` in `app/editor/pages.ts` turns the script text into pages of rows. It uses `classify()`, `wrap()` and `paginate()` from `app/editor/screenplay.ts`, the same functions the editor uses, so a page ends at the same word in both. A test checks this.

- Rows are placed with the geometry of decision 0001-6: 12pt lines, 7.2pt characters, the project's paper size.
- Page numbers: top right, from page 2, as `2.`. Page 1 has no number.
- A title page, when the script has one, is printed first, without a number (decision 0008-4).
- `(MORE)` and `NAME (CONT'D)` are printed where dialogue continues on the next page.
- Scene headings are bold (decision 0001-8).
- Fountain markers that force a line type are not printed: `@` before a name, `!` before action, `.` before a scene heading, `>` before a transition. The editor shows them because they are part of the text.
- Safety: if a block is taller than a page and cannot be split, the rows continue on a new page. Nothing is printed past the bottom margin.

### 3. Font: Courier Prime, embedded

The PDF embeds Courier Prime regular and bold, so it looks the same on every computer and printer.

- jsPDF reads TrueType files, not the `.woff2` files the editor uses (decision 0001-7). The `.ttf` files are in `public/fonts/` with the licence, and are fetched only on export.
- Italic is not embedded: the parser does not read emphasis yet (decision 0001, "Not done yet").

### 4. What is exported

- The open script, with the text as it is in the editor at that moment, saved or not.
- The file is named after the script: `Heist.pdf`.
- The button is in the header next to the paper size, and only shows for a script.

## Not done yet

- Exporting every script of a project in one step.
- Scene numbers, revision marks, watermarks.
