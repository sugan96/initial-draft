// Fountain title page: the "Key: value" block at the start of a script (docs/0008-title-page.md decision 1).
// Pure functions, no DOM.

/** One key of the block. A value can have several lines. */
export type TitleField = { key: string; lines: string[] };
/** `end` is where the script starts: after the block and the blank line under it. */
export type TitleBlock = { fields: TitleField[]; end: number };

// Only these keys start or continue a block. Fountain allows any key, but then a script
// that starts with "FADE IN:" would be read as a title page.
const KEYS = ["title", "credit", "author", "authors", "source", "draft date", "date", "contact", "notes", "copyright", "revision"];
const KEY = /^([A-Za-z][A-Za-z ]*):(.*)$/;
const CONTINUES = /^(\t| {3,})\S/;

export function parseTitle(doc: string): TitleBlock | null {
  const lines = doc.split("\n");
  const fields: TitleField[] = [];
  let i = 0;
  let end = 0;
  for (; i < lines.length; i++) {
    const m = KEY.exec(lines[i]);
    if (m && KEYS.includes(m[1].trim().toLowerCase())) fields.push({ key: m[1].trim(), lines: m[2].trim() ? [m[2].trim()] : [] });
    else if (fields.length && CONTINUES.test(lines[i])) fields[fields.length - 1].lines.push(lines[i].trim());
    else break;
    end += lines[i].length + 1;
  }
  // A block needs a line after it, or the writer has nowhere to type the script.
  if (!fields.length || i >= lines.length) return null;
  // The blank line under the block belongs to it when the script goes on after it.
  if (lines[i].trim() === "" && i + 1 < lines.length) end += lines[i].length + 1;
  return { fields, end };
}

/** The fields the title page form shows, by their Fountain key (decision 0008-2). */
export const FORM = ["Title", "Credit", "Author", "Source", "Draft date", "Contact"] as const;
/** Form values. A value with several lines has them separated by "\n". */
export type TitleValues = Record<(typeof FORM)[number], string>;

// Other apps write "Authors" and "Date" for the same things.
const ALIAS: Record<string, string> = { authors: "author", date: "draft date" };
const norm = (key: string) => ALIAS[key.toLowerCase()] ?? key.toLowerCase();
const inForm = (key: string) => FORM.some((k) => norm(k) === norm(key));

export function titleValues(block: TitleBlock | null): TitleValues {
  const value = (key: string) => block?.fields.find((f) => norm(f.key) === norm(key))?.lines.join("\n") ?? "";
  return Object.fromEntries(FORM.map((key) => [key, value(key)])) as TitleValues;
}

/**
 * The script with its title page set to `values`. The script text is kept, and so are keys the form
 * does not show. With nothing left to write, the block is removed.
 */
export function writeTitle(doc: string, values: TitleValues): string {
  const old = parseTitle(doc);
  return titleText(values, keptFields(old)) + (old ? doc.slice(old.end) : doc);
}

/** The fields of a block that the title page does not show. They are written back as they were. */
export const keptFields = (block: TitleBlock | null): TitleField[] => (block?.fields ?? []).filter((f) => !inForm(f.key));

/** The block as file text, with the blank line under it, or "" when there is nothing to write. */
export function titleText(values: TitleValues, kept: TitleField[] = []): string {
  const set = FORM.map((key) => ({ key: key as string, lines: values[key].split("\n").map((l) => l.trim()).filter(Boolean) })).filter((f) => f.lines.length);
  // "Written by" with no title and no author is not a title page.
  const fields = set.some((f) => f.key !== "Credit") ? [...set, ...kept] : kept;
  if (!fields.length) return "";
  const text = fields.map((f) => (f.lines.length === 1 ? `${f.key}: ${f.lines[0]}` : [`${f.key}:`, ...f.lines.map((l) => `    ${l}`)].join("\n")));
  return `${text.join("\n")}\n\n`;
}
