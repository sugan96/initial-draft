// Standard screenplay terms to suggest (docs/0001-screenplay-editor.md decision 8).
// Pure functions, no DOM. editor.tsx turns the result into the suggestion list.
import { cuePrefix, type Line } from "./screenplay.ts";

/** `apply` is the text to insert when it differs from the label. */
export type Term = { label: string; detail: string; apply?: string };

const list = (detail: string, labels: string[], apply?: (label: string) => string): Term[] =>
  labels.map((label) => ({ label, detail, ...(apply && { apply: apply(label) }) }));

export const SCENE_PREFIXES = list("scene heading", ["INT.", "EXT.", "INT./EXT.", "EST.", "I/E."], (l) => `${l} `);

export const TIMES = list("time of day", [
  "DAY", "NIGHT", "MORNING", "AFTERNOON", "EVENING", "DAWN", "DUSK", "SUNRISE", "SUNSET",
  "CONTINUOUS", "LATER", "MOMENTS LATER", "SAME TIME",
]);

// Fountain reads a line in capitals that ends in "TO:" as a transition. The others need the ">" marker
// to go to the right margin. FADE IN: stays at the left margin, as in a printed script.
export const TRANSITIONS = [
  ...list("transition", ["CUT TO:", "DISSOLVE TO:", "SMASH CUT TO:", "MATCH CUT TO:", "JUMP CUT TO:", "FADE TO:", "WIPE TO:", "FADE IN:"]),
  ...list("transition", ["FADE OUT.", "FADE TO BLACK.", "CUT TO BLACK."], (l) => `> ${l}`),
];

export const SHOTS = list("shot", [
  "CLOSE ON", "CLOSE UP", "EXTREME CLOSE UP", "ANGLE ON", "WIDE SHOT", "ESTABLISHING SHOT", "AERIAL SHOT", "TRACKING SHOT",
  "POV", "INSERT", "BACK TO SCENE", "INTERCUT", "SPLIT SCREEN", "FREEZE FRAME", "SLOW MOTION", "TIME CUT", "OVER BLACK",
  "MONTAGE", "END MONTAGE", "SERIES OF SHOTS", "FLASHBACK", "END FLASHBACK", "DREAM SEQUENCE", "END DREAM SEQUENCE",
  "SUPER:", "TITLE CARD:", "BEGIN TITLES", "END TITLES", "STOCK FOOTAGE", "THE END",
]);

export const EXTENSIONS = list(
  "extension",
  ["V.O.", "O.S.", "O.C.", "CONT'D", "PRE-LAP", "INTO PHONE", "ON PHONE", "ON TV", "ON RADIO", "FILTERED", "SUBTITLE"],
  (l) => `${l})`,
);

export const PARENTHETICALS = list(
  "parenthetical",
  [
    "beat", "pause", "then", "continuing", "quietly", "whispering", "shouting", "calling out", "laughing", "sighs", "sarcastic",
    "sotto voce", "under his breath", "under her breath", "to himself", "to herself", "into phone", "reading", "overlapping", "re: ",
  ],
  (l) => (l.endsWith(" ") ? l : `${l})`),
);

const LINE_START = [...SCENE_PREFIXES, ...TRANSITIONS, ...SHOTS];
const SCENE = /^(\s*(?:INT\.?\/EXT|INT|EXT|EST|I\/E)[. ]\s*)(.*)$/i;

/** Locations used in the script's scene headings, in capitals, without duplicates. */
export function locations(lines: Line[]): string[] {
  const found = lines.filter((l) => l.kind === "scene").map((l) => SCENE.exec(l.text)?.[2].split(" - ")[0].trim().toUpperCase());
  return [...new Set(found.filter((l): l is string => !!l))].sort();
}

export type Found = {
  /** Where the text to complete starts in the line. */
  start: number;
  terms: Term[];
  /** Character names belong in the list too (decision 0004-4). */
  names: boolean;
  /** Show the list before anything is typed. False at the start of a line, where it would open on every new line. */
  open: boolean;
};

/**
 * What to suggest for the cursor position. `before` is the line up to the cursor,
 * `inSpeech` says the line above is a character, parenthetical or dialogue line.
 */
export function suggestTerms(before: string, prevLine: string, inSpeech: boolean, places: string[]): Found | null {
  if (inSpeech) {
    const m = /^(\s*\()([^)]*)$/.exec(before);
    return m && { start: m[1].length, terms: PARENTHETICALS, names: false, open: true };
  }
  if (prevLine.trim() !== "") return null;

  if (SCENE.test(before)) {
    const dash = before.lastIndexOf(" - ");
    if (dash >= 0) return { start: dash + 3, terms: TIMES, names: false, open: true };
    return { start: SCENE.exec(before)![1].length, terms: places.map((label) => ({ label, detail: "location" })), names: false, open: true };
  }

  const ext = /^(\s*@?[^(]+)\([^)]*$/.exec(before);
  if (ext) return cuePrefix(ext[1], prevLine) && { start: ext[1].length + 1, terms: EXTENSIONS, names: false, open: true };

  const typed = before.trimStart();
  const start = before.length - typed.length;
  if (!typed) return { start, terms: LINE_START, names: true, open: false };
  const cue = cuePrefix(before, prevLine);
  // "@" forces a character line, so only names fit there.
  if (cue) return { start: cue.start, terms: typed.startsWith("@") ? [] : LINE_START, names: true, open: false };
  // Lower case: only a scene heading prefix, and only after 3 letters, or the list opens on "In the corner".
  if (typed.length >= 3 && SCENE_PREFIXES.some((t) => t.label.toLowerCase().startsWith(typed.toLowerCase())))
    return { start, terms: SCENE_PREFIXES, names: false, open: false };
  return null;
}
