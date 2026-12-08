// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import OlderResumesDialog from './OlderResumesDialog';

const api = vi.hoisted(() => ({ listResumeJobs: vi.fn(), downloadResumeJob: vi.fn(), askResumeJobScreening: vi.fn(), regenerateCoverLetter: vi.fn(), listResumeModels: vi.fn() }));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

const resume = (id: string, company: string, status = 'completed') => ({
  _id: id, companyName: company, profileName: 'Steven', status, createdAt: '2026-10-27T10:00:00Z', screeningPairs: [], coverLetterText: '',
});
const onClose = vi.fn();
const renderDialog = () => render(
  <MemoryRouter>
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><OlderResumesDialog onClose={onClose} /></SWRConfig>
  </MemoryRouter>,
);

beforeEach(() => {
  api.listResumeJobs.mockResolvedValue({
    jobs: [resume('j1', 'Openly'), resume('j2', 'Bugcrowd', 'failed')],
    pagination: { page: 1, limit: 20, total: 2, totalPages: 1, hasNext: false, hasPrev: false },
  });
  api.downloadResumeJob.mockResolvedValue(undefined);
  api.listResumeModels.mockResolvedValue({ task: 'screening', defaultId: 'm', providers: [], models: [] });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('OlderResumesDialog', () => {
  it('lists the resumes not tied to a Jobs-page run, with a PDF download and a link to the full list', async () => {
    renderDialog();
    expect(await screen.findByRole('dialog', { name: 'Older resumes' })).toBeTruthy();
    expect(api.listResumeJobs).toHaveBeenCalledWith({ older: true, page: 1, limit: 20 });
    expect((await screen.findAllByText('Oct 27')).length).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'PDF of Openly' }));
    await waitFor(() => expect(api.downloadResumeJob).toHaveBeenCalledWith(expect.objectContaining({ _id: 'j1' })));
    expect(screen.queryByRole('button', { name: 'PDF of Bugcrowd' })).toBeNull(); // failed: no PDF
    expect(screen.getByRole('link', { name: /Open the full list/ }).getAttribute('href')).toBe('/resume/generated');
  });

  it('a company opens its cover letter and application questions without generating anything; Back returns', async () => {
    renderDialog();
    fireEvent.click(await screen.findByRole('button', { name: 'Openly' }));
    expect(await screen.findByRole('button', { name: 'Write cover letter' })).toBeTruthy();
    expect(screen.getByLabelText('Paste the questions')).toBeTruthy();
    expect(api.askResumeJobScreening).not.toHaveBeenCalled();
    expect(api.regenerateCoverLetter).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '← Back to the list' }));
    expect(await screen.findByRole('button', { name: 'Bugcrowd' })).toBeTruthy();
  });
});
