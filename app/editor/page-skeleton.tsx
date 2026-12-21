// The paper while a script loads (docs/0010-google-drive.md decision 9, docs/design/project/loading-states.html):
// the title page and page 1 with a bar where each kind of line sits. The boxes have the sizes of TitlePage and
// Editor, so nothing moves when the text arrives.
import { Bar } from "@/components/loading";
import { DESK, DESK_PADDING, GAP_PX } from "./editor";
import { CHAR_PT, LINE_PT, PAPERS, type Kind, type Paper } from "./screenplay";

// All values are computed here; CSS only gets the final numbers (no calc()).
const pt = (n: number) => `${+n.toFixed(2)}pt`;
const LINE = pt(LINE_PT);
const PAPER = "mx-auto bg-white shadow-[0_0_0_1px_rgba(16,16,20,0.06),0_12px_32px_rgba(16,16,20,0.08)]";
const LIGHT = "bg-[#E4E4E2]";
const DARK = "bg-[#D4D4D1]"; // scene headings and cues, like the page previews on the home screen

// Where each kind of line starts and how wide it may be, in characters (the editor's theme).
const COLUMN: Partial<Record<Kind, [number, number]>> = {
  scene: [0, 60],
  action: [0, 60],
  character: [22, 38],
  parenthetical: [16, 25],
  dialogue: [10, 35],
};

// A short scene: [kind, characters filled]. null is a blank line.
const SCENE: ([Kind, number] | null)[] = [
  ["scene", 24], null,
  ["action", 58], ["action", 52], ["action", 30], null,
  ["character", 5], ["parenthetical", 10], ["dialogue", 33], ["dialogue", 23], null,
  ["character", 6], ["dialogue", 31], null,
  ["action", 56], ["action", 40], null,
  ["transition", 8], null,
];

function Line({ kind, chars }: { kind: Kind; chars: number }) {
  const [left] = COLUMN[kind] ?? [0, 60];
  const dark = kind === "scene" || kind === "character" || kind === "transition";
  return (
    <div className={`flex items-center ${kind === "transition" ? "justify-end" : ""}`} style={{ height: LINE }}>
      <Bar color={dark ? DARK : LIGHT} style={{ height: pt(LINE_PT / 2), width: pt(chars * CHAR_PT), marginLeft: pt(left * CHAR_PT) }} />
    </div>
  );
}

export function PageSkeleton({ paper }: { paper: Paper }) {
  const g = PAPERS[paper];
  const box = { width: pt(g.width), height: pt(g.height), padding: `${pt(g.top)} ${pt(g.right)} ${pt(g.bottom)} ${pt(g.left)}`, boxSizing: "border-box" as const };
  const center = (chars: number, dark = false) => (
    <div className="flex items-center justify-center" style={{ height: LINE }}>
      <Bar color={dark ? DARK : LIGHT} style={{ height: pt(LINE_PT / 2), width: pt(chars * CHAR_PT) }} />
    </div>
  );
  return (
    <div style={{ background: DESK, padding: DESK_PADDING }}>
      {/* The line above the title page: text-xs, 16px high, then 8px. */}
      <div className="mx-auto flex h-4 items-center" style={{ width: pt(g.width), marginBottom: 8 }}>
        <Bar color="bg-[#D4D4D1]" className="h-2 w-[300px]" />
      </div>
      <div className={`${PAPER} flex flex-col`} style={{ ...box, marginBottom: GAP_PX }}>
        <div className="flex flex-col" style={{ gap: LINE, paddingTop: pt(Math.floor(g.lines / 3) * LINE_PT) }}>
          {center(12, true)}
          {center(10)}
          {center(14)}
          <div style={{ height: LINE }} />
        </div>
        <div className="mt-auto flex flex-col" style={{ gap: LINE }}>
          <Line kind="action" chars={10} />
          <div>
            <Line kind="action" chars={22} />
            <Line kind="action" chars={14} />
          </div>
        </div>
      </div>
      <div className={PAPER} style={box}>
        {SCENE.map((l, i) => (l ? <Line key={i} kind={l[0]} chars={l[1]} /> : <div key={i} style={{ height: LINE }} />))}
      </div>
    </div>
  );
}
