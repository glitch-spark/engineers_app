/**
 * Cover letter as a file (.txt or .pdf), saved next to its resume: `<picked folder>/<Profile>/<Company>/Cover letter.*`
 * beside `Resume.pdf`. Browsers without folder access get a normal download named `<Company> - Cover letter.*`.
 */

type Named = { profileName?: string | null; companyName?: string | null };

const FOLDER_BAD = /[\\/\x00-\x1f<>:"|?*]+/g;

/** The backend's `_safe_folder` (app/routers/resume.py), character for character, then the trim the resume save
 *  applies again on this side (`_sanitizeFolderPath` in api/endpoints.ts): the letter must land in the very folder the
 *  resume was written to. The backend's fallback is "company" whatever the name was for. */
function safeFolder(name: string): string {
  const s = name.trim().replace(FOLDER_BAD, '_').replace(/^[. ]+|[. ]+$/g, '') || 'company';
  const cut = Array.from(s).slice(0, 120).join(''); // Python slices code points, not UTF-16 units
  return cut.trim().replace(/[. ]+$/, ''); // a cut that ends on "." or " " loses it, as the resume's folder did
}

/** `<Profile>/<Company>`, as the backend's `_job_archive_path` names the resume's folder. */
export function resumeFolder(job: Named): string {
  return `${safeFolder(job.profileName || 'profile')}/${safeFolder(job.companyName || 'company')}`;
}

/** Look-alikes models write (non-breaking hyphen, narrow and thin spaces, zero-width marks) as the plain characters
 *  a reader sees, so most letters still fit the built-in font. Only the PDF: the .txt keeps the letter as copied. */
function plainLookalikes(text: string): string {
  return text
    .replace(/[\u2010-\u2012\u2212]/g, '-')
    .replace(/[\u00A0\u2007\u2009\u200A\u202F\u205F]/g, ' ')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '');
}

/** Windows-1252, the only characters the PDF's built-in Helvetica can draw: jsPDF garbles a line with any other. */
const CP1252_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');
const fitsBuiltInFont = (text: string) =>
  Array.from(text).every((c) => c.charCodeAt(0) < 0x80 || (c.charCodeAt(0) >= 0xa0 && c.charCodeAt(0) <= 0xff) || CP1252_EXTRA.has(c));

/** Liberation Sans (Helvetica's metrics, Latin/Greek/Cyrillic), the copy that ships with pdf.js, as base64. */
async function unicodeFont(): Promise<string> {
  const { default: url } = await import('pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf?url');
  const res = await fetch(url);
  if (!res.ok) throw new Error("Couldn't load the font for this PDF. Try again.");
  const bytes = new Uint8Array(await res.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** The letter on US Letter pages: 11 pt sans as real text (applicant tracking systems read it), 1-inch margins, the
 *  letter's own line breaks, wrapping onto more pages when long. Built-in Helvetica when the letter fits it (a small
 *  file); otherwise Liberation Sans is embedded so names like Łukasz or Şahin come out as written. jsPDF and the font
 *  load on demand, outside the main bundle. */
export async function coverLetterPdf(letter: string): Promise<Blob> {
  const text = plainLookalikes(letter);
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const margin = 72;
  const size = 11;
  const lineHeight = size * 1.45;
  const width = doc.internal.pageSize.getWidth() - margin * 2;
  const bottom = doc.internal.pageSize.getHeight() - margin;
  if (fitsBuiltInFont(text)) {
    doc.setFont('helvetica', 'normal');
  } else {
    doc.addFileToVFS('LiberationSans-Regular.ttf', await unicodeFont());
    doc.addFont('LiberationSans-Regular.ttf', 'LiberationSans', 'normal');
    doc.setFont('LiberationSans', 'normal');
  }
  doc.setFontSize(size);
  doc.setTextColor(0);
  const top = margin + size;
  let y = top;
  for (const line of text.replace(/\s+$/, '').split(/\r?\n/)) {
    const wrapped: string[] = line.trim() ? doc.splitTextToSize(line, width) : [''];
    for (const part of wrapped) {
      if (y > bottom) {
        doc.addPage();
        y = top;
        if (!part) continue; // no blank line at the top of a page
      }
      if (part) doc.text(part, margin, y);
      y += lineHeight;
    }
  }
  return doc.output('blob');
}

export type CoverLetterSave =
  | { mode: 'folder'; path: string }
  | { mode: 'download'; filename: string }
  | { mode: 'cancelled' };

const FILE = { txt: 'Cover letter.txt', pdf: 'Cover letter.pdf' } as const;

function build(text: string, format: 'txt' | 'pdf'): Promise<Blob> {
  return format === 'pdf' ? coverLetterPdf(text) : Promise.resolve(new Blob([text], { type: 'text/plain;charset=utf-8' }));
}

function browserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Save the letter. With folder access: the folder picked for resume downloads this session (the picker opens when
 * none is picked, so call it from a click), else a browser download. A folder that went stale is asked for once more.
 */
export async function saveCoverLetter(job: Named, text: string, format: 'txt' | 'pdf'): Promise<CoverLetterSave> {
  const fsa = await import('./downloadDir');
  if (fsa.isFsaSupported()) {
    // Pick before building the PDF: the picker needs the click's user activation, which runs out.
    const picked = await fsa.pickDownloadDir();
    if (picked.error === 'cancelled') return { mode: 'cancelled' };
    if (picked.error === 'blocked') {
      throw new Error('Chrome blocked that folder (system files protected). Pick a normal folder — e.g. Documents/Resumes — and try again.');
    }
    if (picked.error === 'dead') throw new Error('That folder no longer exists on disk. Pick a different folder and try again.');
    if (picked.dir) {
      const folder = resumeFolder(job);
      const blob = await build(text, format);
      let dir = picked.dir;
      try {
        await fsa.writeToFolder(dir, folder, FILE[format], blob);
      } catch (err) {
        if (!fsa.isStaleHandleError(err)) throw err;
        fsa.resetDownloadDir();
        const again = await fsa.pickDownloadDir();
        if (!again.dir) throw new Error('Pick a folder to save to and try again.');
        dir = again.dir;
        await fsa.writeToFolder(dir, folder, FILE[format], blob);
      }
      return { mode: 'folder', path: `${dir.name}/${folder}/${FILE[format]}` };
    }
  }
  const company = (job.companyName || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim();
  const filename = company ? `${company} - ${FILE[format]}` : FILE[format];
  browserDownload(await build(text, format), filename);
  return { mode: 'download', filename };
}
