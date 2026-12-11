// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.VITE_API_BASE_URL = 'http://api.test';
});

import {
  cachedDirName, classifyPickError, pickDownloadDir, resetDownloadDir, subscribeDownloadDir,
} from './downloadDir';
import { saveResumeJobs } from '../api/endpoints';

/** An in-memory folder with just the File System Access calls the helpers use; `written` lists the saved paths. */
function fakeFolder(name = 'Resumes') {
  const written: string[] = [];
  const dir = (path: string): Record<string, unknown> => ({
    name: path.split('/').pop() || name,
    getDirectoryHandle: async (seg: string) => dir(path ? `${path}/${seg}` : seg),
    getFileHandle: async (file: string) => ({
      createWritable: async () => ({
        write: async () => {},
        close: async () => {
          written.push(path ? `${path}/${file}` : file);
        },
      }),
    }),
    removeEntry: async () => {},
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
  });
  return { handle: { ...dir(''), name }, written };
}

const domError = (name: string, message = name) => Object.assign(new Error(message), { name });

let picker: ReturnType<typeof vi.fn>;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetDownloadDir();
  picker = vi.fn();
  (window as unknown as { showDirectoryPicker: unknown }).showDirectoryPicker = picker;
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => {
  delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the folder picker', () => {
  it('tells a cancel from a click-less call and from a protected folder', () => {
    expect(classifyPickError(domError('AbortError', 'The user aborted a request.'))).toBe('cancelled');
    expect(classifyPickError(domError('SecurityError', 'Must be handling a user gesture to show a file picker.'))).toBe('no-gesture');
    expect(classifyPickError(domError('AbortError', "Can't open this folder because it contains system files."))).toBe('blocked');
  });

  it('opens one picker for two quick downloads and tells subscribers which folder was picked, and when it is forgotten', async () => {
    const folder = fakeFolder('Resumes');
    let choose!: (h: unknown) => void;
    picker.mockReturnValue(new Promise((r) => { choose = r; }));
    const seen: (string | null)[] = [];
    const off = subscribeDownloadDir(() => seen.push(cachedDirName()));

    const first = pickDownloadDir();
    const second = pickDownloadDir();
    choose(folder.handle);
    const [a, b] = await Promise.all([first, second]);

    expect(picker).toHaveBeenCalledTimes(1);
    expect(a.dir).toBe(b.dir);
    expect(a.error).toBeNull();
    resetDownloadDir();
    expect(seen).toEqual(['Resumes', null]);
    off();
  });
});

describe('saveResumeJobs', () => {
  const jobs = [
    { _id: 'a', profileName: 'Ana', companyName: 'Acme' },
    { _id: 'b', profileName: 'Ana', companyName: 'Beta' },
  ];

  it('downloads nothing when the folder picker is cancelled', async () => {
    picker.mockRejectedValue(domError('AbortError', 'The user aborted a request.'));
    await expect(saveResumeJobs(jobs)).resolves.toEqual({ mode: 'cancelled' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });

  it('writes each PDF into the folder and reports what was saved and what failed', async () => {
    const folder = fakeFolder('Resumes');
    picker.mockResolvedValue(folder.handle);
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('/jobs/b/') ? new Response(JSON.stringify({ detail: 'The PDF is missing.' }), { status: 404 }) : new Response('pdf'),
    );
    const progress: number[] = [];
    const result = await saveResumeJobs(jobs, { onProgress: (done) => progress.push(done) });

    expect(result).toEqual({ mode: 'folder', folder: 'Resumes', saved: 1, failed: 1, paths: ['Ana/Acme/Resume.pdf'], error: 'The PDF is missing.' });
    expect(folder.written).toEqual(['Ana/Acme/Resume.pdf']);
    expect(progress).toEqual([1, 2]);
  });

  it('never opens the picker for an automatic download: no folder picked yet means a zip', async () => {
    fetchMock.mockResolvedValue(new Response('zip', { headers: { 'Content-Disposition': 'attachment; filename="Acme.zip"' } }));
    const result = await saveResumeJobs([jobs[0]], { interactive: false });
    expect(result).toEqual({ mode: 'zip', count: 1 });
    expect(picker).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[0][0]).toBe('http://api.test/resume/jobs/a/download');
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
  });
});
