# 0001: Screenplay editor

- Status: accepted
- Date: 2026-11-22

## Context

The app is a screenplay writer. It needs a text editor that runs fully in the browser, is open source, is widely used, and can be customised heavily. The app also has character sheets, and the same characters drive name suggestions in the editor.

Candidates (npm, November 2026, all MIT):

| Library | Version | Weekly downloads |
|---|---|---|
| ProseMirror | 1.25 | 44M |
| Tiptap | 3.35 | 39M |
| CodeMirror 6 | 6.43 | 26M |
| Lexical | 0.53 | 9.5M |
| Slate | 0.147 | 4.9M |

Lexical and Slate were dropped early: both are still pre-1.0 with changing APIs. The real choice was CodeMirror 6 (plain text) or Tiptap (structured rich text).

## Decisions

### 1. Storage format: Fountain plain text

The saved script is a [Fountain](https://fountain.io) text file. The editor only adds visual formatting on top of the text.

- Why: the file is readable without the app, diffs cleanly in git, and opens in other screenwriting tools (Highland, Slugline, Beat, Fade In) without conversion. No custom schema to version and migrate.
- Cost: element types come from parsing, not from stored data. When the parser guesses wrong, the writer uses Fountain markers (`@NAME` forces a character, `!` forces action, `.` forces a scene heading).

### 2. Character identity: the name

In the script, a character is its name as text (`JOHN`). The character sheet links to the script by name.

- Why: this matches how screenplays work and how Final Draft, Fade In and Highland build their character lists. Storing IDs in the script would create two sources of truth and need rules for names typed outside the sheet, deleted sheet entries, and pasted text.
- Rename: a bulk replace across every script in the project (character lines and caps mentions in action), plus a rename of the character file (decision 0003-3). Shown to the writer as "N changes in M scripts" and applied as one undoable step: an undo bar right after the rename puts every file back (details in decision 0004-6). Editor undo (Cmd+Z) does not undo a rename across files.
- Limit: two different characters cannot share a name. Writers use `GUARD #1` / `GUARD #2`.

### 3. Element entry: Fountain rules plus shortcuts

Fountain rules decide each line's type. On top of that, a few keys rewrite the text for the writer:

- Tab on an empty line starts a character line (caps) and opens name suggestions.
- Enter after a character line goes to dialogue.
- Enter twice after dialogue goes back to action.

The shortcuts only insert or change text, so the saved file stays plain Fountain.

How they work:

- Tab acts only on an empty line. On any other line it moves focus out of the editor, as in every web page. If the line above is not blank, Tab adds a blank line first, because Fountain reads a cue only after a blank line.
- Letters typed on a line started with Tab are put in capitals until the cursor leaves the line.
- Fountain cannot tell an unfinished cue from action: a cue is a line in capitals with dialogue under it. So the editor remembers the line the writer is entering and shows it at the character or dialogue position before the dialogue exists. This is display only. It is not saved, it does not change page breaks, and it ends when the cursor leaves the line.
- Enter at the end of a character, parenthetical or dialogue line adds one line and shows it at the dialogue position. Enter on that empty line leaves it as the blank line that ends the speech, and the next line is action.
- A cue typed in capitals without Tab is plain Fountain: it shows as a character line once the dialogue under it has text.
- When name suggestions are open, Enter picks the name. The next Enter goes to dialogue.

### 4. Live page breaks in the editor

The editor shows real page breaks while the writer types, following screenplay rules:

- Dialogue splits only at a sentence end, with `(MORE)` at the bottom and `NAME (CONT'D)` at the top of the next page.
- A scene heading is never the last thing on a page; it stays with the first 2 lines after it.
- Blank lines that fall past the end of a full page are dropped (hidden in the editor).

Page breaks come from a pure function over the parsed lines (`app/editor/screenplay.ts`). The same function drives PDF export (decision 0007-2), so the editor and the PDF always agree.

### 5. Editor library: CodeMirror 6

Decisions 1 to 4 point to CodeMirror 6. It edits plain text, its decorations draw the screenplay formatting and the page-break widgets, and `@codemirror/autocomplete` covers name suggestions. Tiptap would fit only if the script were stored as structured JSON with typed elements or character IDs, which decisions 1 and 2 rule out.

A prototype confirmed live page breaks work in CodeMirror 6, including a dialogue split in the middle of a line, cursor movement across the break, and undo. A full recalculation takes 1 to 2 ms per keystroke for an 80-page script.

### 6. Print geometry and units

The script page uses physical units so it prints at true size: `pt` for margins, the font and line height, `ch` for text widths and indents. `rem` is not used for the page, because it follows the user's browser font-size setting. App UI outside the page (sidebar, character sheet) can use `rem`.

All page geometry is computed in TypeScript (`PAGE` in `app/editor/screenplay.ts`, in points) and CSS only receives final values. CSS `calc()` is not used. Text widths stay in `ch` so the browser wraps on the real glyph width of the loaded font.

- Paper is set per project (`paper` in `project.json`, decision 0003-1): `"a4"` (default for new projects) or `"letter"`. A4 is the norm in the UK, Europe, India and Australia; US Letter is the US industry standard.
- 12pt Courier at 10 characters and 6 lines per inch. Line height 12pt. The text block is the same on both papers (60 characters), so a script reflows only vertically when the paper changes.
- US Letter (612 x 792pt): margins 1.5in left, 1in right, 1in top. 55 lines; the bottom margin is what remains (792 - 72 - 55 x 12 = 60pt).
- A4 (595.28 x 841.89pt): 1.5in left, 1in top, right margin 55.28pt (595.28 - 108 - 432) to keep the 60-character line. 58 lines; bottom margin 841.89 - 72 - 58 x 12 = 73.89pt.
- The editor shows every page at full paper size, including the last page.
- Text widths: action and scene headings 60 characters, character names start at 22ch, dialogue 35 characters from 10ch, parentheticals 25 characters from 16ch.

### 7. Font: Courier Prime, bundled

Courier Prime (SIL Open Font License) is bundled in `app/fonts/` with its `OFL.txt` and loaded with `next/font/local`, so every writer sees and prints the same font. Latin subset only.

### 8. Suggestions for standard screenplay terms

The editor suggests the standard terms of a screenplay, so the writer does not have to look them up. The lists live in one file (`app/editor/terms.ts`). A suggestion only inserts text, so the file stays plain Fountain.

| Where the cursor is | What is suggested |
|---|---|
| Start of a line after a blank line, typed in capitals | Scene heading prefixes (`INT.`, `EXT.`, `INT./EXT.`, `EST.`), transitions (`CUT TO:`, `DISSOLVE TO:`, `FADE IN:` ...), shots and labels (`CLOSE ON`, `MONTAGE`, `FLASHBACK`, `SUPER:` ...), together with character names (decision 0004-4). Names are listed first. |
| The same place, in lower case | Scene heading prefixes only, and only after 3 letters (`int`, `ext`, `est`). Fewer letters would open the list on ordinary action lines such as "In the corner". |
| After a scene heading prefix | Locations already used in this script. |
| After ` - ` in a scene heading | Times of day (`DAY`, `NIGHT`, `CONTINUOUS`, `LATER` ...). |
| After `(` on a character line | Extensions (`V.O.`, `O.S.`, `CONT'D` ...). |
| After `(` at the start of a line inside a speech | Common parentheticals (`beat`, `whispering`, `into phone` ...). |

- Each suggestion shows what it is (scene heading, transition, shot) next to it.
- A line started with Tab (decision 3) suggests character names only.
- Ctrl+Space opens the list on an empty line.
- A transition that Fountain does not read as one (`FADE OUT.`, `FADE TO BLACK.`) is inserted with the `>` marker, so it goes to the right margin.
- The terms are a fixed list in code. A list the writer can edit is not built.

Scene headings are shown in bold. Bold is not required by the format and many produced scripts do not use it, but it is common and makes scenes easy to find. It comes from the line type, so nothing is added to the file. One setting for the whole app; a per-project switch is not built.

## Things to know when changing the editor

- CodeMirror wraps lines with `white-space: break-spaces`: a trailing space takes up width. The wrap function in `screenplay.ts` must match this, or page breaks drift by a line.
- CodeMirror puts invisible buffer images around inline widgets. They need `vertical-align: top`, or each adds 2px.

## Not done yet

- Dialogue only splits at a sentence end inside a line, not between two dialogue lines.
- The Fountain parser skips dual dialogue, notes, boneyard and centered text. Title pages are read (decision 0008).
- The whole script is re-parsed on every keystroke. Make it incremental if typing lags on long scripts.
