import type { jsPDF } from 'jspdf';
import type { CallerPayout } from '../api/endpoints';
import { stageLabel } from './stageBadge';

/** One caller's interview report: who, which period and the results, then every interview with its feedback in a table
 * right below. Left out on purpose: the candidate's profile name and
 * the resume link. */
const RESULT_LABEL: Record<CallerPayout['rounds'][number]['result'], string> = {
  passed: 'Passed', rejected: 'Rejected', awaiting: 'Awaiting result',
};

const PDF_EXTRA = new Set([0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2026, 0x2022, 0x20ac]);

/** The built-in PDF font draws Latin-1 plus a few punctuation marks; anything else (emoji, arrows, Cyrillic...) would
 * turn the whole string into garbage, so each such character becomes "?". Applied to every string the PDF draws. */
export function pdfText(text: string): string {
  return Array.from(text.normalize('NFC').replace(/\t/g, ' ').replace(/\r/g, ''), (ch) => {
    const c = ch.codePointAt(0)!;
    return c === 10 || (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || PDF_EXTRA.has(c) ? ch : '?';
  }).join('');
}

/** `Interviews - Omar - 2026-10-01 to 2026-10-31.pdf`, safe on every OS. */
export function callerPayoutFilename(p: CallerPayout, start: string, end: string): string {
  const name = p.name.replace(/[\\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return `Interviews - ${name} - ${start} to ${end}.pdf`;
}

/** The caller's results for the period. */
export function payoutStatementRows(p: CallerPayout): [string, string][] {
  return [
    ['Interviews done', String(p.done)],
    ['Passed', String(p.passed)],
    ['Rejected', String(p.rejected)],
    ['Awaiting result', String(p.awaiting)],
    ['Pass rate', p.passRate == null ? '—' : `${+(p.passRate * 100).toFixed(1)}%`],
  ];
}

/** Date, company, stage, result, feedback (reason - note; "No feedback recorded" when neither). */
export function payoutReferenceRows(p: CallerPayout): string[][] {
  return p.rounds.map((r) => [
    r.day, pdfText(r.company) || '—', stageLabel(r.stage), RESULT_LABEL[r.result],
    pdfText([r.reason, r.feedback].filter(Boolean).join(' - ')) || NO_FEEDBACK,
  ]);
}

const longDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

type RGB = [number, number, number];
const INK: RGB = [24, 24, 27];
const MUTED: RGB = [113, 113, 122];
const LINE: RGB = [228, 228, 231];
const TINT: RGB = [244, 244, 245];
const ACCENT: RGB = [3, 105, 161];
const RESULT_INK: Record<string, RGB> = { Passed: [21, 128, 61], Rejected: [185, 28, 28], 'Awaiting result': [180, 83, 9] };
const NO_FEEDBACK = 'No feedback recorded';

/** Builds the report in the browser: the caller's name and the period, the results, then the table of
 * interviews with their feedback right below (it runs onto more pages when long). jsPDF is loaded on demand, so it
 * stays out of the main bundle. */
export async function buildCallerPayoutPdf(p: CallerPayout, period: { start: string; end: string }): Promise<jsPDF> {
  const [{ jsPDF: PDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new PDF({ unit: 'pt', format: 'a4' });
  const margin = 40;
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const width = pageW - margin * 2;
  const range = `${longDay(period.start)} – ${longDay(period.end)}`;
  const ink = (c: RGB) => doc.setTextColor(c[0], c[1], c[2]);
  const font = (style: 'normal' | 'bold' | 'italic', size: number) => { doc.setFont('helvetica', style); doc.setFontSize(size); };

  // Header: accent band, title, name, period.
  doc.setFillColor(...ACCENT);
  doc.rect(0, 0, pageW, 6, 'F');
  font('bold', 8);
  ink(ACCENT);
  doc.text('CALLER INTERVIEW REPORT', margin, 38);
  font('bold', 20);
  ink(INK);
  const nameLines = (doc.splitTextToSize(pdfText(p.name), width) as string[]).slice(0, 2);
  doc.text(nameLines, margin, 64);
  const periodY = 64 + nameLines.length * 22;
  font('normal', 10);
  ink(MUTED);
  doc.text('Period', margin, periodY);
  font('bold', 10);
  ink(INK);
  doc.text(range, margin + 38, periodY);

  // Results: five small tiles.
  const tiles = payoutStatementRows(p);
  const gap = 8;
  const tileW = (width - gap * (tiles.length - 1)) / tiles.length;
  const tileY = Math.max(periodY + 16, 98);
  tiles.forEach(([label, value], i) => {
    const x = margin + i * (tileW + gap);
    doc.setFillColor(...TINT);
    doc.roundedRect(x, tileY, tileW, 42, 5, 5, 'F');
    font('bold', 7);
    ink(MUTED);
    doc.text(label.toUpperCase(), x + 10, tileY + 15);
    font('bold', 14);
    ink(INK);
    doc.text(value, x + 10, tileY + 33);
  });

  // The interviews, right below.
  let y = tileY + 66;
  font('bold', 12);
  ink(INK);
  doc.text('Interviews and feedback', margin, y);
  font('normal', 9);
  ink(MUTED);
  doc.text(`${p.rounds.length} ${p.rounds.length === 1 ? 'interview' : 'interviews'} held in this period`, pageW - margin, y, { align: 'right' });
  y += 10;
  if (p.rounds.length === 0) {
    font('italic', 10);
    ink(MUTED);
    doc.text('No interviews in this period.', margin, y + 18);
  } else {
    const fixed = 62 + 90 + 78 + 88;
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin, top: 40, bottom: 48 },
      head: [['Date', 'Company', 'Stage', 'Result', 'Feedback']],
      body: payoutReferenceRows(p),
      theme: 'plain',
      styles: { font: 'helvetica', fontSize: 9, textColor: INK, cellPadding: { top: 7, bottom: 7, left: 8, right: 8 }, overflow: 'linebreak', valign: 'top', lineColor: LINE },
      headStyles: { fillColor: ACCENT, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
      alternateRowStyles: { fillColor: [250, 250, 250] },
      bodyStyles: { lineWidth: { bottom: 0.5 } },
      columnStyles: {
        0: { cellWidth: 62, textColor: MUTED }, 1: { cellWidth: 90, fontStyle: 'bold' }, 2: { cellWidth: 78 },
        3: { cellWidth: 88, fontStyle: 'bold' }, 4: { cellWidth: Math.max(120, width - fixed) },
      },
      didParseCell: (h) => {
        if (h.section !== 'body') return;
        const text = String(h.cell.raw ?? '');
        if (h.column.index === 3 && RESULT_INK[text]) h.cell.styles.textColor = RESULT_INK[text];
        if (h.column.index === 4 && text === NO_FEEDBACK) { h.cell.styles.textColor = MUTED; h.cell.styles.fontStyle = 'italic'; }
      },
    });
  }

  // Footer on every page.
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.5);
    doc.line(margin, pageH - 32, pageW - margin, pageH - 32);
    font('normal', 8);
    ink(MUTED);
    doc.text(`${pdfText(p.name)} · ${range}`, margin, pageH - 20);
    doc.text(`Page ${i} of ${pages}`, pageW - margin, pageH - 20, { align: 'right' });
  }
  return doc;
}

export async function downloadCallerPayout(p: CallerPayout, period: { start: string; end: string }): Promise<void> {
  const doc = await buildCallerPayoutPdf(p, period);
  doc.save(callerPayoutFilename(p, period.start, period.end));
}
