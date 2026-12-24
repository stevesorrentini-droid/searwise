/**
 * Prep labels (day dots): what it is, when it was made, when to use it by, and who made it, printed
 * on standard Avery 5160 address labels (30 to a letter sheet: 3 across, 10 down, 2⅝" × 1"). Each
 * label carries a stripe in the use-by day's color (the usual day-dot colors), readable across the
 * walk-in. Plain data first so it's unit-tested; the PDF is drawn in the browser.
 */
import { jsPDF } from 'jspdf';
import { pdfText } from './export-files';

export interface LabelRequest {
  name: string;
  copies: number;
  useWithinDays: number;
}

export interface PrepLabel {
  name: string;
  made: string;
  useBy: string;
  /** Use-by weekday, 0 Sunday to 6 Saturday, for the day-dot color. */
  useByDay: number;
  by: string;
}

export const LABELS_PER_SHEET = 30;
export const MAX_COPIES = 90;
export const MAX_DAYS = 30;

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** The usual day-dot colors, Sunday first. */
export const DAY_COLORS: [number, number, number][] = [
  [30, 30, 30], // Sunday black
  [37, 99, 235], // Monday blue
  [234, 179, 8], // Tuesday yellow
  [220, 38, 38], // Wednesday red
  [120, 72, 36], // Thursday brown
  [22, 163, 74], // Friday green
  [234, 88, 12], // Saturday orange
];

const short = (d: Date) => `${DAY_NAMES[d.getDay()].slice(0, 3)} ${d.getMonth() + 1}/${d.getDate()}`;

/** One label per copy, in the order asked. Blank names and zero copies are skipped; counts are kept sane. */
export function prepLabels(requests: LabelRequest[], opts: { made: Date; by?: string }): PrepLabel[] {
  const out: PrepLabel[] = [];
  for (const r of requests) {
    const name = r.name.trim().replace(/\s+/g, ' ').slice(0, 60);
    const copies = Math.min(MAX_COPIES, Math.max(0, Math.floor(r.copies)));
    if (!name || !copies) continue;
    const days = Math.min(MAX_DAYS, Math.max(0, Math.floor(r.useWithinDays) || 0));
    const useBy = new Date(opts.made.getFullYear(), opts.made.getMonth(), opts.made.getDate() + days);
    const label = { name, made: short(opts.made), useBy: short(useBy), useByDay: useBy.getDay(), by: (opts.by ?? '').trim().slice(0, 12) };
    for (let i = 0; i < copies; i++) out.push({ ...label });
  }
  return out;
}

export function labelsFileName(on: Date = new Date()): string {
  return `prep-labels-${on.getFullYear()}-${String(on.getMonth() + 1).padStart(2, '0')}-${String(on.getDate()).padStart(2, '0')}`;
}

/** Avery 5160 geometry, in points. */
const IN = 72;
const COLS = 3;
const W = 2.625 * IN;
const H = 1 * IN;
const LEFT = 0.1875 * IN;
const TOP = 0.5 * IN;
const PITCH_X = 2.75 * IN;

/** The sheet(s). `startAt` (1-30) skips labels already used on the first sheet. */
export function labelsPdfBytes(labels: PrepLabel[], startAt = 1): ArrayBuffer {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter' });
  let slot = Math.min(LABELS_PER_SHEET, Math.max(1, Math.floor(startAt))) - 1;
  labels.forEach((l) => {
    if (slot === LABELS_PER_SHEET) {
      doc.addPage();
      slot = 0;
    }
    const x = LEFT + (slot % COLS) * PITCH_X;
    const y = TOP + Math.floor(slot / COLS) * H;
    slot++;

    // The use-by day's stripe, with its day name on it.
    const color = DAY_COLORS[l.useByDay];
    doc.setFillColor(...color);
    doc.rect(x + 6, y + 6, 22, H - 12, 'F');
    doc.setTextColor(l.useByDay === 2 ? 30 : 255, l.useByDay === 2 ? 30 : 255, l.useByDay === 2 ? 30 : 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    // Turned to read upward: the glyphs sit left of the anchor and run up from it, so centre by hand.
    const day = DAY_NAMES[l.useByDay].slice(0, 3).toUpperCase();
    doc.text(day, x + 17 + 3.2, y + H / 2 + doc.getTextWidth(day) / 2, { angle: 90 });

    const tx = x + 34;
    const width = W - 40;
    doc.setTextColor(20, 20, 20);
    doc.setFontSize(11);
    const name = doc.splitTextToSize(pdfText(l.name), width) as string[];
    doc.text(name.slice(0, 2), tx, y + 18);
    const after = y + 18 + Math.min(2, name.length) * 12;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(pdfText(`Made ${l.made}${l.by ? `  By ${l.by}` : ''}`), tx, Math.max(after, y + 44));
    doc.setFont('helvetica', 'bold');
    doc.text(pdfText(`Use by ${l.useBy}`), tx, Math.max(after, y + 44) + 11);
  });
  if (labels.length === 0) doc.text('No labels', LEFT, TOP + 20);
  return doc.output('arraybuffer');
}
