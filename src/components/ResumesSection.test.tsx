// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.hoisted(() => {
  process.env.VITE_API_BASE_URL = 'http://api.test';
});

const api = vi.hoisted(() => ({ updateAccount: vi.fn(), uploadAccountResume: vi.fn(), getAccountResumeFileUrl: vi.fn() }));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() }));
vi.mock('../lib/notify', async (orig) => {
  const real = await orig<typeof import('../lib/notify')>();
  return { ...real, notify: { ...real.notify, ...toast } };
});

import ResumesSection from './ResumesSection';

const resume = (id: string) => ({ id, filename: `${id}.md`, markdown: 'word '.repeat(60), uploadedAt: '2026-12-11T09:00:00' });

/** The profile page's part: it keeps the profile and hands the saved copy back in. */
function Page() {
  const [resumes, setResumes] = useState<unknown[]>([resume('first'), resume('second')]);
  return <ResumesSection accountId="a1" initial={resumes} onSaved={(doc) => setResumes(doc.resumes as unknown[])} />;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('Fixed resumes', () => {
  it('deletes through the in-app dialog and moves the focus to the next resume', async () => {
    api.updateAccount.mockResolvedValue({ resumes: [resume('second')] });
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete first.md' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete resume?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete resume' }));

    await waitFor(() => expect(screen.queryByText('first.md')).toBeNull());
    expect(api.updateAccount).toHaveBeenCalledWith('a1', { resumes: [{ id: 'second', filename: 'second.md', markdown: resume('second').markdown }] });
    expect(toast.success).toHaveBeenCalledWith('Resume deleted');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete second.md' })));
  });

  it('says so when the browser blocks the tab for the extracted text', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: 'View text of first.md' }));
    expect(toast.error).toHaveBeenCalledWith(expect.any(Error), "Couldn't open the resume");
  });
});
