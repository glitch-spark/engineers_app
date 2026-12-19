// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coverLetterPdf, resumeFolder, saveCoverLetter } from './coverLetterFile';

const fsa = vi.hoisted(() => ({
  isFsaSupported: vi.fn(),
  pickDownloadDir: vi.fn(),
  resetDownloadDir: vi.fn(),
  writeToFolder: vi.fn(),
  isStaleHandleError: vi.fn(),
}));
vi.mock('./downloadDir', () => fsa);

const dir = (name: string) => ({ name }) as unknown as FileSystemDirectoryHandle;
const job = { profileName: 'Kyle Smith', companyName: 'Acme' };
const LETTER = 'Dear Acme team,\n\nI’m “excited” to apply — truly.\n\nBest,\nKyle';

/** jsdom's Blob has no text()/arrayBuffer(): read it the old way. */
const read = (blob: Blob, as: 'text' | 'buffer') =>
  new Promise<string | ArrayBuffer>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string | ArrayBuffer);
    r.onerror = () => reject(r.error);
    if (as === 'text') r.readAsText(blob);
    else r.readAsArrayBuffer(blob);
  });

async function pdfText(blob: Blob) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array((await read(blob, 'buffer')) as ArrayBuffer) }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const tc = await (await pdf.getPage(i)).getTextContent();
    pages.push(tc.items.map((it) => ('str' in it ? it.str : '')).join('\n'));
  }
  const first = await pdf.getPage(1);
  return { pages, view: first.view };
}

beforeEach(() => {
  fsa.isFsaSupported.mockReturnValue(true);
  fsa.pickDownloadDir.mockResolvedValue({ dir: dir('Resumes'), error: null });
  fsa.writeToFolder.mockResolvedValue(undefined);
  fsa.isStaleHandleError.mockReturnValue(false);
});
afterEach(() => vi.clearAllMocks());

describe('resumeFolder (same folder the backend puts Resume.pdf in)', () => {
  it.each([
    [{ profileName: 'Kyle Smith', companyName: 'Acme' }, 'Kyle Smith/Acme'],
    [{ profileName: 'Kyle', companyName: 'AC/DC: Live?' }, 'Kyle/AC_DC_ Live_'],
    [{ profileName: 'Kyle', companyName: '  Acme Inc.  ' }, 'Kyle/Acme Inc'],
    [{ profileName: '', companyName: null }, 'profile/company'],
    [{ profileName: '...', companyName: 'Acme' }, 'company/Acme'],
    [{ profileName: 'Kyle', companyName: 'Macy’s 株式会社' }, 'Kyle/Macy’s 株式会社'],
    [{ profileName: 'Kyle', companyName: 'a<>b\tc' }, 'Kyle/a_b_c'],
  ])('%o → %s', (j, want) => {
    expect(resumeFolder(j)).toBe(want);
  });

  it('cuts each name to 120 characters', () => {
    expect(resumeFolder({ profileName: 'K', companyName: 'x'.repeat(200) })).toBe(`K/${'x'.repeat(120)}`);
  });

  it('a cut that ends on a dot or space loses it, as the resume save trims its folder again', () => {
    expect(resumeFolder({ profileName: 'K', companyName: `${'x'.repeat(119)}. Holdings` })).toBe(`K/${'x'.repeat(119)}`);
    expect(resumeFolder({ profileName: 'K', companyName: `${'x'.repeat(119)} Holdings` })).toBe(`K/${'x'.repeat(119)}`);
  });
});

describe('coverLetterPdf', () => {
  it('is a US Letter page whose text is the letter, quotes and dashes intact', async () => {
    const { pages, view } = await pdfText(await coverLetterPdf(LETTER));
    expect(view).toEqual([0, 0, 612, 792]);
    expect(pages).toHaveLength(1);
    expect(pages[0]).toContain('I’m “excited” to apply — truly.');
    expect(pages[0]).toContain('Dear Acme team,');
    expect(pages[0]).toContain('Kyle');
  });

  describe('letters outside the built-in font', () => {
    // The browser fetches the font that ships with pdf.js; here the test reads it from disk.
    beforeEach(() => {
      vi.stubGlobal('fetch', vi.fn(async () => {
        const buf = readFileSync('node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf');
        return new Response(new Uint8Array(buf));
      }));
    });
    afterEach(() => vi.unstubAllGlobals());

    it('Polish, Turkish, Cyrillic and arrows come out as written (a Unicode font is embedded)', async () => {
      const text = 'Dear Zażółć team,\n\nŁukasz Şahin → Привет\n\nBest,\nKyle';
      const { pages } = await pdfText(await coverLetterPdf(text));
      expect(pages[0]).toContain('Dear Zażółć team,');
      expect(pages[0]).toContain('Łukasz Şahin → Привет');
      expect(fetch).toHaveBeenCalledOnce();
    });

    it('a plain English letter keeps the small built-in font (no font fetched)', async () => {
      await coverLetterPdf(LETTER);
      expect(fetch).not.toHaveBeenCalled();
    });

    it('look-alike hyphens and spaces models write become plain ones, so the built-in font still fits', async () => {
      const { pages } = await pdfText(await coverLetterPdf('A\u2011B C\u202FD E\u00A0F'));
      expect(pages[0]).toContain('A-B C D E');
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  it('flows a long letter onto more pages', async () => {
    const long = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1} ${'word '.repeat(40)}`).join('\n\n');
    const { pages } = await pdfText(await coverLetterPdf(long));
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.at(-1)).toContain('Paragraph 40');
  });
});

describe('saveCoverLetter', () => {
  it('writes Cover letter.txt next to Resume.pdf in the picked folder, the letter exactly as copied', async () => {
    const r = await saveCoverLetter(job, LETTER, 'txt');
    expect(r).toEqual({ mode: 'folder', path: 'Resumes/Kyle Smith/Acme/Cover letter.txt' });
    const [, folder, name, blob] = fsa.writeToFolder.mock.calls[0];
    expect([folder, name]).toEqual(['Kyle Smith/Acme', 'Cover letter.txt']);
    expect(await read(blob, 'text')).toBe(LETTER);
  });

  it('writes Cover letter.pdf the same way', async () => {
    const r = await saveCoverLetter(job, LETTER, 'pdf');
    expect(r).toEqual({ mode: 'folder', path: 'Resumes/Kyle Smith/Acme/Cover letter.pdf' });
    const blob = fsa.writeToFolder.mock.calls[0][3] as Blob;
    expect(blob.type).toBe('application/pdf');
    expect((await pdfText(blob)).pages[0]).toContain('Dear Acme team,');
  });

  it('a cancelled folder picker saves nothing', async () => {
    fsa.pickDownloadDir.mockResolvedValue({ dir: null, error: 'cancelled' });
    expect(await saveCoverLetter(job, LETTER, 'txt')).toEqual({ mode: 'cancelled' });
    expect(fsa.writeToFolder).not.toHaveBeenCalled();
  });

  it('a folder Chrome refuses says why', async () => {
    fsa.pickDownloadDir.mockResolvedValue({ dir: null, error: 'blocked' });
    await expect(saveCoverLetter(job, LETTER, 'txt')).rejects.toThrow(/Chrome blocked that folder/);
  });

  it('a folder that went stale is asked for once more, then written', async () => {
    const stale = Object.assign(new Error('state had changed'), { name: 'InvalidStateError' });
    fsa.writeToFolder.mockRejectedValueOnce(stale);
    fsa.isStaleHandleError.mockReturnValue(true);
    fsa.pickDownloadDir
      .mockResolvedValueOnce({ dir: dir('Old'), error: null })
      .mockResolvedValueOnce({ dir: dir('New'), error: null });
    expect(await saveCoverLetter(job, LETTER, 'txt')).toEqual({ mode: 'folder', path: 'New/Kyle Smith/Acme/Cover letter.txt' });
    expect(fsa.resetDownloadDir).toHaveBeenCalledOnce();
    expect(fsa.writeToFolder).toHaveBeenCalledTimes(2);
  });

  it('a stale folder whose picker cannot reopen (the click is used up) asks for another click', async () => {
    fsa.writeToFolder.mockRejectedValueOnce(Object.assign(new Error('state had changed'), { name: 'InvalidStateError' }));
    fsa.isStaleHandleError.mockReturnValue(true);
    fsa.pickDownloadDir
      .mockResolvedValueOnce({ dir: dir('Old'), error: null })
      .mockResolvedValueOnce({ dir: null, error: 'no-gesture' });
    await expect(saveCoverLetter(job, LETTER, 'txt')).rejects.toThrow('Pick a folder to save to and try again.');
    expect(fsa.writeToFolder).toHaveBeenCalledOnce();
  });

  it('other write errors are not swallowed', async () => {
    fsa.writeToFolder.mockRejectedValue(new Error('disk full'));
    await expect(saveCoverLetter(job, LETTER, 'txt')).rejects.toThrow('disk full');
  });

  describe('without folder access (Firefox, Safari)', () => {
    let clicked: { download: string; href: string }[];
    beforeEach(() => {
      fsa.isFsaSupported.mockReturnValue(false);
      clicked = [];
      Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        clicked.push({ download: this.download, href: this.href });
      });
    });

    it('downloads "<Company> - Cover letter.pdf" through the browser', async () => {
      expect(await saveCoverLetter({ profileName: 'Kyle', companyName: 'AC/DC' }, LETTER, 'pdf')).toEqual({
        mode: 'download',
        filename: 'AC DC - Cover letter.pdf',
      });
      expect(clicked).toEqual([{ download: 'AC DC - Cover letter.pdf', href: 'blob:x' }]);
      expect(fsa.pickDownloadDir).not.toHaveBeenCalled();
    });

    it('with no company it is just "Cover letter.txt"', async () => {
      expect(await saveCoverLetter({ profileName: 'Kyle', companyName: '' }, LETTER, 'txt')).toEqual({
        mode: 'download',
        filename: 'Cover letter.txt',
      });
    });
  });
});
