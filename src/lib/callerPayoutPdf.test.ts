import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CallerPayout } from '../api/endpoints';
import {
  buildCallerPayoutPdf, callerPayoutFilename, downloadCallerPayout, payoutReferenceRows, payoutStatementRows, pdfText,
} from './callerPayoutPdf';

// jsPDF defines `save` on each instance (it would start a browser download), so the constructor is wrapped to swap it.
const saveSpy = vi.hoisted(() => vi.fn());
vi.mock('jspdf', async (original) => {
  const mod = await original<typeof import('jspdf')>();
  const jsPDF = function (this: unknown, ...args: ConstructorParameters<typeof mod.jsPDF>) {
    const doc = new mod.jsPDF(...args);
    doc.save = saveSpy;
    return doc;
  } as unknown as typeof mod.jsPDF;
  return { ...mod, jsPDF };
});

const round = (over: Partial<CallerPayout['rounds'][number]> = {}): CallerPayout['rounds'][number] => ({
  roundDate: '2026-10-06T15:00:00Z', day: '2026-10-06', company: 'Beta', stage: 'tech_round_1', result: 'rejected',
  reason: '', feedback: '', ...over,
});
const payout = (over: Partial<CallerPayout> = {}): CallerPayout => ({
  callerId: 'c1', name: 'Omar', done: 3, passed: 1, rejected: 1, awaiting: 1, passRate: 0.5, rounds: [], ...over,
});
const period = { start: '2026-10-01', end: '2026-10-31' };

afterEach(() => saveSpy.mockClear());

describe('callerPayoutFilename', () => {
  it('replaces characters that are not safe in a file name', () => {
    expect(callerPayoutFilename(payout({ name: 'A/B: "C"' }), '2026-10-01', '2026-10-31'))
      .toBe('Interviews - A B C - 2026-10-01 to 2026-10-31.pdf');
  });
});

describe('callerPayoutFilename backslash', () => {
  it('strips a backslash too', () => {
    expect(callerPayoutFilename(payout({ name: 'A\\B' }), '2026-10-01', '2026-10-31')).toBe('Interviews - A B - 2026-10-01 to 2026-10-31.pdf');
  });
});

describe('pdfText', () => {
  it('keeps what the built-in PDF font can draw and swaps the rest for "?"', () => {
    expect(pdfText('café – “quoted” … ñ Ü')).toBe('café – “quoted” … ñ Ü');
    expect(pdfText('Great 👍 call, next → step')).toBe('Great ? call, next ? step');
    expect(pdfText('Пётр')).toBe('????');
  });
  it('is applied to the feedback rows', () => {
    const rows = payoutReferenceRows(payout({ rounds: [round({ company: 'Café ✓', feedback: 'ok 👍' })] }));
    expect([rows[0][1], rows[0][4]]).toEqual(['Café ?', 'ok ?']);
  });
});

describe('payoutStatementRows', () => {
  it('lists the results (no payment)', () => {
    expect(payoutStatementRows(payout())).toEqual([
      ['Interviews done', '3'], ['Passed', '1'], ['Rejected', '1'], ['Awaiting result', '1'], ['Pass rate', '50%'],
    ]);
  });
  it('shows a dash for no pass rate', () => {
    expect(payoutStatementRows(payout({ passRate: null })).find((r) => r[0] === 'Pass rate')?.[1]).toBe('—');
  });
});

describe('payoutReferenceRows', () => {
  it('joins the reason and the note, and says so when there is no feedback', () => {
    const rows = payoutReferenceRows(payout({
      rounds: [
        round({ reason: 'Weak technical answers', feedback: 'Slow on SQL' }),
        round({ reason: 'Weak technical answers' }),
        round({ result: 'passed', feedback: 'Great call' }),
        round({ result: 'awaiting' }),
      ],
    }));
    expect(rows.map((r) => r[4])).toEqual([
      'Weak technical answers - Slow on SQL', 'Weak technical answers', 'Great call', 'No feedback recorded',
    ]);
    expect(rows[0].slice(0, 4)).toEqual(['2026-10-06', 'Beta', 'Tech round 1', 'Rejected']);
    expect(rows[3][3]).toBe('Awaiting result');
  });
});

describe('the PDF', () => {
  /** The text jsPDF wrote on each page, in order (content streams are not compressed by default). */
  const pageTexts = (doc: Awaited<ReturnType<typeof buildCallerPayoutPdf>>) =>
    Array.from({ length: doc.getNumberOfPages() }, (_, i) => {
      doc.setPage(i + 1);
      return (doc.internal as unknown as { pages: string[][] }).pages[i + 1].join('\n');
    });

  it('puts the interviews table on page 1, right under the name and the period', async () => {
    const rounds = [round({ company: 'Acme', result: 'passed' }), round({ company: 'Beta' })];
    const doc = await buildCallerPayoutPdf(payout({ rounds }), period);
    expect(doc.getNumberOfPages()).toBe(1);
    const [page] = pageTexts(doc);
    const at = (text: string) => page.indexOf(`(${text})`);
    expect(at('Omar')).toBeGreaterThan(-1);
    expect(at('Period')).toBeGreaterThan(at('Omar'));
    expect(at('Company')).toBeGreaterThan(at('Period'));
    expect(at('Acme')).toBeGreaterThan(at('Company'));
    expect(page).not.toMatch(/PAYMENT|USD/);
  });

  it('runs a long table onto more pages, numbering every page', async () => {
    const long = 'Feedback sentence that goes on. '.repeat(60);
    const rounds = Array.from({ length: 300 }, (_, i) => round({ company: `Co ${i}`, feedback: long }));
    const doc = await buildCallerPayoutPdf(payout({ rounds, done: 300 }), period);
    const pages = pageTexts(doc);
    expect(pages.length).toBeGreaterThan(2);
    expect(pages[pages.length - 1]).toContain(`(Page ${pages.length} of ${pages.length})`);
  });

  it('is one page for a caller with no interviews and says so', async () => {
    const doc = await buildCallerPayoutPdf(payout({ rounds: [], done: 0, passRate: null }), period);
    expect(doc.getNumberOfPages()).toBe(1);
    expect(pageTexts(doc)[0]).toContain('(No interviews in this period.)');
  });

  it('saves under the safe file name', async () => {
    await downloadCallerPayout(payout({ name: 'Omar' }), period);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(saveSpy).toHaveBeenCalledWith('Interviews - Omar - 2026-10-01 to 2026-10-31.pdf');
  });
});
