import { describe, expect, it, vi } from 'vitest';

const apiFetch = vi.fn();
vi.mock('./client', async (orig) => ({ ...(await orig<object>()), apiFetch: (...a: unknown[]) => apiFetch(...a), getToken: () => null }));
const written: string[] = [];
vi.mock('../lib/downloadDir', () => ({
  isFsaSupported: () => true,
  getDownloadDir: async () => ({}),
  lastPickError: () => null,
  resetDownloadDir: () => {},
  isStaleHandleError: () => false,
  writeToFolder: async (_dir: unknown, folder: string, name: string) => { written.push(`${folder}/${name}`); },
}));

const file = (id: string, folder: string) => ({ kind: 'tailored', tailoredJobId: id, folder, filename: 'Resume.pdf' });

describe('downloadJobApplyResumesAcross', () => {
  it('asks each run for its files and writes them into one folder, renaming a <Profile>/<Company> another run used', async () => {
    apiFetch.mockImplementation(async (path: string) => (path.includes('/r1/')
      ? { files: [file('a', 'Ana/Acme'), file('b', 'Ana/Beta')], skipped: 1 }
      : { files: [file('c', 'Ana/Acme')], skipped: 2 }));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('pdf')));
    const { downloadJobApplyResumesAcross } = await import('./endpoints');
    const out = await downloadJobApplyResumesAcross([{ runId: 'r1', body: { rowIds: ['x'] } }, { runId: 'r2', body: { rowIds: ['y'] } }]);
    expect(apiFetch.mock.calls.map((c) => c[0])).toEqual(['/job-applies/runs/r1/download-files', '/job-applies/runs/r2/download-files']);
    expect(out).toEqual({ downloaded: 3, skipped: 3 });
    expect(written.sort()).toEqual(['Ana/Acme (2)/Resume.pdf', 'Ana/Acme/Resume.pdf', 'Ana/Beta/Resume.pdf']);
    vi.unstubAllGlobals();
  });
});
