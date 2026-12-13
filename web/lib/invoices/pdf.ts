import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { scriptRuns } from "./scripts";
import type { InvoiceView } from "./view";

/*
 * Draws the invoice (P7-T07, ADR-034): A4, pdfkit, Noto Sans + Noto Sans Devanagari embedded as
 * subsets (a page is ~20–30 KB). Each piece of text is split into script runs so Hindi is shaped
 * by its own font. All words and numbers come from buildInvoiceView.
 */

const FONT_DIR = path.join(process.cwd(), "assets", "fonts");
const FONT_FILES = {
  latin: "NotoSans-Regular.ttf",
  latinBold: "NotoSans-Bold.ttf",
  deva: "NotoSansDevanagari-Regular.ttf",
  devaBold: "NotoSansDevanagari-Bold.ttf",
} as const;
type FontName = keyof typeof FONT_FILES;

let fonts: Record<FontName, Buffer> | null = null;
function fontBytes(): Record<FontName, Buffer> {
  fonts ??= Object.fromEntries(Object.entries(FONT_FILES).map(([name, file]) => [name, readFileSync(path.join(FONT_DIR, file))])) as Record<FontName, Buffer>;
  return fonts;
}

// The app's colour tokens (app/globals.css).
const NAVY = "#123b69";
const INK = "#17283d";
const MUTED = "#475569";
const BORDER = "#e2e8f0";
const GREEN = "#0f7a55";
const TINT = "#f1f5f9";

const PAGE = { width: 595.28, height: 841.89, margin: 48 };
// Room kept free at the bottom of every page for the footer.
const FOOTER_ROOM = 96;
const RIGHT = PAGE.width - PAGE.margin;
const CONTENT = RIGHT - PAGE.margin;

type Doc = PDFKit.PDFDocument;
type Style = { size: number; bold?: boolean; color?: string };

function fontFor(script: "deva" | "latin", bold = false): FontName {
  return `${script}${bold ? "Bold" : ""}` as FontName;
}

// pdfkit puts a run's baseline one font ascender below y; Noto Sans Devanagari's (0.896 em) is
// shorter than Noto Sans's (1.069 em), so Hindi runs get Noto Sans's distance to share its baseline.
const LATIN_ASCENDER = 1.069;
function baselineOf(script: "deva" | "latin", size: number): number | "top" {
  return script === "deva" ? -LATIN_ASCENDER * size : "top";
}

/** Wrapping text at (x, y) within `width`; returns the y below it. */
function block(doc: Doc, text: string, x: number, y: number, width: number, style: Style): number {
  const runs = scriptRuns(text);
  doc.fontSize(style.size).fillColor(style.color ?? INK);
  runs.forEach((run, i) => {
    doc.font(fontFor(run.script, style.bold));
    const continued = i < runs.length - 1;
    const baseline = baselineOf(run.script, style.size);
    if (i === 0) doc.text(run.text, x, y, { width, continued, lineGap: 1, baseline });
    else doc.text(run.text, { continued, baseline });
  });
  return doc.y;
}

function widthOf(doc: Doc, text: string, style: Style): number {
  doc.fontSize(style.size);
  return scriptRuns(text).reduce((w, run) => w + doc.font(fontFor(run.script, style.bold)).widthOfString(run.text), 0);
}

/** One line ending at `right` (amounts, the meta column). */
function rightAligned(doc: Doc, text: string, right: number, y: number, style: Style): void {
  let x = right - widthOf(doc, text, style);
  doc.fontSize(style.size).fillColor(style.color ?? INK);
  for (const run of scriptRuns(text)) {
    doc.font(fontFor(run.script, style.bold));
    doc.text(run.text, x, y, { lineBreak: false, baseline: baselineOf(run.script, style.size) });
    x += doc.widthOfString(run.text);
  }
}

/** `y`, or the top of a new page (headed with the invoice's title and number) when `needed` points don't fit above the footer. */
function room(doc: Doc, y: number, needed: number, heading: string): number {
  if (y + needed <= PAGE.height - FOOTER_ROOM) return y;
  doc.addPage();
  return block(doc, heading, PAGE.margin, PAGE.margin, CONTENT, { size: 9.5, color: MUTED }) + 10;
}

function rule(doc: Doc, y: number, color = BORDER): void {
  doc.moveTo(PAGE.margin, y).lineTo(RIGHT, y).lineWidth(0.75).strokeColor(color).stroke();
}

export function renderInvoicePdf(view: InvoiceView, number: string): Promise<Buffer> {
  const bytes = fontBytes();
  const doc = new PDFDocument({
    size: "A4",
    // A small bottom margin so the footer, placed by hand, never starts a new page.
    margins: { top: PAGE.margin, left: PAGE.margin, right: PAGE.margin, bottom: 16 },
    lang: view.lang,
    font: path.join(FONT_DIR, FONT_FILES.latin),
    info: { Title: `${view.title} ${number}`, Author: view.seller.name, Creator: "GharCare" },
  });
  for (const name of Object.keys(FONT_FILES) as FontName[]) doc.registerFont(name, bytes[name]);

  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const left = PAGE.margin;
  const half = CONTENT / 2 - 12;
  const heading = `${view.title} ${number}`;

  // Header: seller on the left, title + number + date on the right.
  let y = block(doc, view.seller.name, left, PAGE.margin, half, { size: 20, bold: true, color: NAVY }) + 2;
  for (const line of view.seller.lines) y = block(doc, line, left, y, half, { size: 9.5, color: MUTED });
  rightAligned(doc, view.title, RIGHT, PAGE.margin, { size: 20, bold: true });
  let metaY = PAGE.margin + 32;
  for (const [label, value] of view.meta) {
    rightAligned(doc, value, RIGHT, metaY, { size: 10, bold: true });
    rightAligned(doc, label, RIGHT - widthOf(doc, value, { size: 10, bold: true }) - 8, metaY, { size: 10, color: MUTED });
    metaY += 16;
  }
  y = Math.max(y, metaY) + 14;
  rule(doc, y);
  y += 14;

  // Billed to (left) and the booking (right).
  const top = y;
  let leftY = block(doc, view.billedTo.label, left, top, half, { size: 9, color: MUTED });
  leftY = block(doc, view.billedTo.name, left, leftY + 1, half, { size: 11, bold: true });
  for (const line of view.billedTo.lines) leftY = block(doc, line, left, leftY, half, { size: 10 });
  const colX = left + CONTENT / 2 + 12;
  let rightY = top;
  for (const [label, value] of view.booking) {
    rightY = block(doc, label, colX, rightY, half, { size: 9, color: MUTED });
    rightY = block(doc, value, colX, rightY, half, { size: 10.5, bold: true }) + 4;
  }
  y = Math.max(leftY, rightY) + 18;

  // Lines.
  const amountW = 110;
  const textW = CONTENT - amountW - 24;
  doc.rect(left, y, CONTENT, 24).fill(TINT);
  block(doc, view.table.description, left + 10, y + 6, textW, { size: 9.5, bold: true, color: MUTED });
  rightAligned(doc, view.table.amount, RIGHT - 10, y + 6, { size: 9.5, bold: true, color: MUTED });
  y += 24;
  for (const row of view.table.rows) {
    y = room(doc, y, 40, heading);
    const rowTop = y + 8;
    const textBottom = block(doc, row.text, left + 10, rowTop, textW, { size: 10.5 });
    rightAligned(doc, row.amount, RIGHT - 10, rowTop, { size: 10.5 });
    y = textBottom + 8;
    rule(doc, y);
  }
  y = room(doc, y + 10, 110, heading);
  rightAligned(doc, view.total.amount, RIGHT - 10, y, { size: 14, bold: true });
  rightAligned(doc, view.total.label, RIGHT - 10 - widthOf(doc, view.total.amount, { size: 14, bold: true }) - 16, y + 2, { size: 11, bold: true });
  y += 34;

  // Payment and warranty.
  y = block(doc, view.payment.label, left, y, CONTENT, { size: 9, color: MUTED });
  y = block(doc, view.payment.value, left, y + 1, CONTENT, { size: 10.5, bold: true, color: GREEN }) + 12;
  if (view.warranty) y = block(doc, view.warranty, left, y, CONTENT, { size: 10 }) + 12;

  // Footer at the bottom of the page.
  let footY = PAGE.height - PAGE.margin - view.footer.length * 14;
  rule(doc, footY - 10);
  for (const line of view.footer) footY = block(doc, line, left, footY, CONTENT, { size: 9, color: MUTED });

  doc.end();
  return done;
}
