// PDF export (docs/0007-pdf-export.md).
import type { jsPDF } from "jspdf";
import { printPages, titleRows, type Row } from "../editor/pages.ts";
import { CHAR_PT, LINE_PT, PAPERS, type Paper } from "../editor/screenplay.ts";

const FONT = "CourierPrime";
// TrueType files in public/fonts/. jsPDF cannot read the .woff2 files the editor uses.
const FILES = { normal: "CourierPrime-Regular.ttf", bold: "CourierPrime-Bold.ttf" } as const;
type Fonts = Record<keyof typeof FILES, string>;
const TEXT_PT = 60 * CHAR_PT;
const BASELINE_PT = 9; // from the top of a 12pt line down to where the letters sit

/** Draws the script on pages of the project's paper. `fonts` holds the font files as base64. */
export function buildPdf(Pdf: typeof jsPDF, fonts: Fonts, text: string, paper: Paper, title: string): jsPDF {
  const g = PAPERS[paper];
  const size = [g.width, g.height];
  const pdf = new Pdf({ unit: "pt", format: size });
  for (const style of ["normal", "bold"] as const) {
    pdf.addFileToVFS(FILES[style], fonts[style]);
    pdf.addFont(FILES[style], FONT, style);
  }
  pdf.setProperties({ title });
  pdf.setFontSize(12);
  const draw = (rows: Row[]) =>
    rows.forEach((row, i) => {
      if (!row.text) return;
      pdf.setFont(FONT, row.bold ? "bold" : "normal");
      pdf.text(row.text, g.left + row.col * CHAR_PT, g.top + i * LINE_PT + BASELINE_PT);
    });
  // The title page comes first and has no number; page 1 is the first page of the script (decision 0008-4).
  const titlePage = titleRows(text, g.lines);
  if (titlePage) draw(titlePage);
  printPages(text, g.lines).forEach((rows, page) => {
    if (page > 0 || titlePage) pdf.addPage(size);
    if (page > 0) {
      // Page number in the top margin, from page 2, where the editor shows it.
      pdf.setFont(FONT, "normal");
      pdf.text(`${page + 1}.`, g.left + TEXT_PT, g.top / 2 + BASELINE_PT, { align: "right" });
    }
    draw(rows);
  });
  return pdf;
}

async function font(file: string): Promise<string> {
  const res = await fetch(`/fonts/${file}`);
  if (!res.ok) throw new Error(`the font file ${file} did not load (${res.status}).`);
  let binary = "";
  for (const byte of new Uint8Array(await res.arrayBuffer())) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Builds the PDF of a script and downloads it as `<name>.pdf`. */
export async function exportPdf(text: string, paper: Paper, name: string): Promise<void> {
  // Loaded on demand, so jsPDF and the fonts are not part of opening the app.
  const [{ jsPDF: Pdf }, normal, bold] = await Promise.all([import("jspdf"), font(FILES.normal), font(FILES.bold)]);
  buildPdf(Pdf, { normal, bold }, text, paper, name).save(`${name}.pdf`);
}
