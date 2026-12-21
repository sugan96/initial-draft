"use client";

// The title page as a page of fields above the script (docs/0008-title-page.md decision 2).
// Each field sits where its line prints (titleRows() in pages.ts), so the page reads as it will print.
import { useState, type KeyboardEvent } from "react";
import { LINE_PT, type Geometry } from "./screenplay";
import type { TitleValues } from "./title";

// All values are computed here; CSS only gets the final numbers (no calc()).
const pt = (n: number) => `${+n.toFixed(2)}pt`;
const LINE = pt(LINE_PT);
// A field looks like text on the page. The grey placeholder and the tint on hover and focus show it can be typed in.
const FIELD = "block w-full rounded-[2px] bg-transparent p-0 outline-none [font-family:inherit] [font-size:inherit] placeholder:text-zinc-400 hover:bg-[#F4F4F2] focus:bg-[#F4F4F2]";

type Props = {
  initial: TitleValues;
  g: Geometry;
  /** Space under the page, before page 1 of the script, in px. */
  gap: number;
  onChange: (values: TitleValues) => void;
};

export function TitlePage({ initial, g, gap, onChange }: Props) {
  const [values, setValues] = useState(initial);
  const set = (key: keyof TitleValues, value: string) => {
    const next = { ...values, [key]: value };
    setValues(next);
    onChange(next);
  };

  // Enter moves to the next field. In Contact it starts a new line.
  const nextField = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    const fields = [...e.currentTarget.querySelectorAll<HTMLElement>("input, textarea")];
    fields[fields.indexOf(e.target) + 1]?.focus();
  };

  const field = (key: keyof TitleValues, label: string, placeholder: string, className = "") => (
    <input
      aria-label={label}
      value={values[key]}
      placeholder={placeholder}
      onChange={(e) => set(key, e.target.value)}
      className={`${FIELD} ${className}`}
      style={{ height: LINE, lineHeight: LINE }}
    />
  );

  return (
    <>
      <p className="mx-auto pb-2 text-xs text-zinc-600" style={{ width: pt(g.width) }}>
        Title page. Type on a line to fill it in. A line left empty is not printed.
      </p>
      <section
        aria-label="Title page"
        onKeyDown={nextField}
        className="mx-auto flex flex-col bg-white text-[#111] shadow-[0_0_0_1px_rgba(16,16,20,0.06),0_12px_32px_rgba(16,16,20,0.08)]"
        style={{
          width: pt(g.width),
          height: pt(g.height),
          padding: `${pt(g.top)} ${pt(g.right)} ${pt(g.bottom)} ${pt(g.left)}`,
          marginBottom: gap,
          boxSizing: "border-box",
          fontFamily: "var(--font-script), Courier, monospace",
          fontSize: "12pt",
          lineHeight: LINE,
        }}
      >
        {/* The centered block starts one third down the text area, one blank line between its lines. */}
        <div className="flex flex-col" style={{ gap: LINE, paddingTop: pt(Math.floor(g.lines / 3) * LINE_PT) }}>
          {field("Title", "Title", "TITLE", "text-center font-bold uppercase")}
          {field("Credit", "Credit", "Written by", "text-center")}
          {field("Author", "Author", "Author", "text-center")}
          {field("Source", "Based on", "Based on (if any)", "text-center")}
        </div>
        {/* Bottom left: the draft date, a blank line, the contact lines. */}
        <div className="mt-auto flex flex-col" style={{ gap: LINE }}>
          {field("Draft date", "Draft date", "Draft date")}
          <textarea
            aria-label="Contact"
            value={values.Contact}
            placeholder={"Contact: email, phone\nor your agent"}
            rows={Math.max(2, values.Contact.split("\n").length)}
            onChange={(e) => set("Contact", e.target.value)}
            className={`${FIELD} resize-none overflow-hidden`}
            style={{ lineHeight: LINE }}
          />
        </div>
      </section>
    </>
  );
}
