# 0008: Title page

- Status: accepted
- Date: 2026-12-06

## Context

A script sent to a reader starts with a title page: the title, who wrote it, and how to reach them. The script file is Fountain (decision 0001-1), and Fountain has a title page format. The PDF (decision 0007) needs to print it.

## Decisions

### 1. Stored in the script file as a Fountain title page

The title page is the block of `Key: value` lines at the very start of the script file, as [Fountain defines it](https://fountain.io/syntax/#title-page):

```
Title: Heist
Credit: Written by
Author: Maya Rao
Draft date: 6 December 2026
Contact:
    maya@example.com
    +44 20 7946 0000

INT. VAULT - NIGHT
```

- Why: other screenwriting apps read and write this block, so the title page moves with the file. No second file, no app-only format.
- A value with more than one line is written on the lines below its key, each indented by 4 spaces.
- The block is one blank line away from the script. The app always writes that blank line.
- Reading is stricter than Fountain on one point: only the known keys start or continue a block (`Title`, `Credit`, `Author`, `Authors`, `Source`, `Draft date`, `Date`, `Contact`, `Notes`, `Copyright`, `Revision`). Fountain allows any key, but then a script that starts with `FADE IN:` would be read as a title page.
- A title page line is not part of the script: it takes no room on page 1 and is never read as a character or a scene.

### 2. Filled in on the page, in the editor

The editor shows the title page as a page above page 1 of the script. Each line of it is a field the writer types in, placed where that line prints: Title, Credit, Author, Based on (the `Source` key), Draft date and Contact. Contact takes several lines.

- An empty field shows a placeholder in grey that says what goes there. A placeholder is never printed.
- The page is always there, so there is nothing to open or switch on. A separate form in a dialog was built first and dropped: it hid the page behind a button.
- Why fields and not raw text: the writer should not need to know the Fountain keys.
- Credit starts as "Written by" on a script that has no title page yet. It is written to the file once another field has text.
- Enter moves to the next field.
- Typing in a field rewrites the block in the file and leaves the script as it is. Keys the page does not show (`Notes`, `Copyright`, `Revision`) are kept.
- With every field empty, no block is written and the PDF has no title page.
- The change saves through the normal autosave and conflict check (decision 0002-3).

### 3. The script editor holds the script only

The `Key: value` lines are not part of the text the script editor edits. The editor splits the file into the title block and the script when it opens, and joins them again on every change.

- Why: the raw lines would sit at the top of page 1, and a stray Backspace or select-all could damage them.
- Cost: undo (Cmd+Z) in a title page field is the browser's own undo for that field. It is separate from undo in the script.
- A line typed at the very start of the script that is a title page key (`Title: ...`) is shown in grey. It moves into the title page the next time the script opens, because that is what it means in Fountain.

### 4. Printed as the first page of the PDF

Layout, on the 60-character line of decision 0001-6:

- Centered, starting one third down the page: the title in bold capitals, then the credit, the author and the source, each separated by a blank line.
- Bottom left: the draft date, a blank line, then the contact lines.
- The title page has no page number and is not counted. Page 1 is the first page of the script, and the page count in the header is unchanged.
- Fountain emphasis marks around a value (`_**HEIST**_`, written by other apps) are not printed.
- `Notes`, `Copyright` and `Revision` are kept in the file but not printed.

The layout is one pure function (`titleRows()` in `app/editor/pages.ts`), used by both the editor and the PDF, so they always agree.

## Not done yet

- A title page per project instead of per script.
- Printing `Notes`, `Copyright` and `Revision`.
- A logo or image on the title page.
